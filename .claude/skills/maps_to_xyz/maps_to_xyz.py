"""One XYZ tile layer (<z>/<x>/<y>.png, EPSG:3857) from several orienteering maps (.ocd, .omap, .xmap). Where maps overlap,
the newest is on top.

  python maps_to_xyz.py plan  LAYER.json MAP_OR_FOLDER [...]   # find dates, coordinate systems and overlaps
  python maps_to_xyz.py build LAYER.json --out DIR [--minzoom 10] [--maxzoom 17]
  python maps_to_xyz.py viewer DIR                             # (again) the Leaflet page of a built layer

The plan is a JSON file with the maps from the bottom to the top; edit it to change the order, the coordinate system or the
part of a map that is used, then build.
"""
import argparse
import copy
import datetime
import glob
import io
import json
import math
import os
import re
import shutil
import sys
import tempfile
import time
import zlib
from collections import defaultdict
from concurrent.futures import ProcessPoolExecutor, as_completed

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.path.insert(0, os.path.join(os.path.dirname(HERE), "ocad_to_svg"))

from ocd_reader import OcdFile  # noqa: E402
from omap_reader import OmapFile  # noqa: E402
from render import Canvas, Renderer  # noqa: E402

Image.MAX_IMAGE_PIXELS = None
WORLD = 20037508.342789244
TILE = 256
META = 3                # a render block is 2^META x 2^META tiles
EXTENSIONS = (".ocd", ".omap", ".xmap")


# --- reading ------------------------------------------------------------------
def guess_crs(x, y):
    """The Swedish grid a map without a coordinate system most likely has, from its reference point."""
    if 6.1e6 < y < 7.7e6:
        if 2.5e5 < x < 9.5e5:
            return "EPSG:3006"
        if 1.2e6 < x < 1.95e6:
            return "EPSG:3847"
    return None


def read_map(path, crs=None):
    """-> (map, note about the coordinate system)."""
    m = OcdFile(path) if path.lower().endswith(".ocd") else OmapFile(path)
    g = m.georef
    note = ""
    if crs:
        g["crs"], g["r"] = crs, 1
    else:
        guess = guess_crs(g["x"], g["y"])
        known = g.get("crs") or (g.get("r") and g.get("i") not in (0, 1000))
        if not known:
            if not guess:
                raise ValueError("no coordinate system in the file; set \"crs\" in the plan or georeference the map")
            g["crs"], g["r"], note = guess, 1, "guessed from the reference point"
        elif guess == "EPSG:3847" and g.get("i") not in (13000, 13001) and not g.get("crs"):
            g["crs"], note = guess, "the file has another system, but its coordinates are RT90"
    return m, note


class TrueSizeRenderer(Renderer):
    """Draws the symbols in proportion to the map. Mercator stretches the map by 1/cos(latitude) (2.1 at Sundsvall), and
    ocad_to_svg leaves the symbols of maps in other systems at their paper size, so lines and dots would be too thin."""

    def to_mercator_paper(self):
        self.geo.scale *= self.geo.k / (self.geo.scale / 100000.0)
        super().to_mercator_paper()


class BoxCanvas(Canvas):
    """Remembers the extent of every path, to cut the map into blocks."""

    def __init__(self, *args):
        super().__init__(*args)
        self.boxes = []

    def path_d(self, subpaths, pad=0.0):
        lo, hi = self.lo, self.hi
        self.lo, self.hi = np.array([np.inf, np.inf]), np.array([-np.inf, -np.inf])
        path = super().path_d(subpaths, pad)
        if path is not None:
            self.boxes.append((*(self.lo - self.origin), *(self.hi - self.origin)))
        self.lo, self.hi = np.minimum(lo, self.lo), np.maximum(hi, self.hi)
        return path


def draw(path, crs=None):
    m, _ = read_map(path, crs)
    r = TrueSizeRenderer(m, 2, 0)
    r.cv = BoxCanvas(r.geo, r.colors, 2, 0)
    for o in r.objects:
        try:
            r.draw_object(o)
        except Exception as e:  # keep going, report
            r.cv.warn("object of symbol %s failed: %r" % (r.sym[o.sym].name if o.sym in r.sym else o.sym, e))
    cv = r.cv
    boxes = {color: [cv.boxes[it[2].index] if hasattr(it[2], "index") and not isinstance(it[2], tuple) else None
                     for it in items] for color, items in cv.items.items()}
    cv.finish(workers=1)
    return m, r, cv, boxes


# --- plan ---------------------------------------------------------------------
def map_date(path):
    """The full date in the name (2020-06-03, 2020_06_03, 20200603, 200603), else when the file was changed."""
    changed = datetime.date.fromtimestamp(os.path.getmtime(path))
    for y, mo, d in re.findall(r"(?<!\d)((?:19|20)\d\d)[-_. ]?(\d\d)[-_. ]?(\d\d)(?!\d)", os.path.basename(path)):
        try:
            return datetime.date(int(y), int(mo), int(d)), "name", changed
        except ValueError:
            pass
    # 261208: only when it is a date that can be right (not after the file was changed)
    for y, mo, d in re.findall(r"(?<!\d)(\d\d)(\d\d)(\d\d)(?!\d)", os.path.basename(path)):
        try:
            date = datetime.date(2000 + int(y), int(mo), int(d))
        except ValueError:
            continue
        if date <= changed + datetime.timedelta(days=1):
            return date, "name", changed
    return changed, "file changed", changed


def lonlat(x, y):
    return x / WORLD * 180.0, math.degrees(2 * math.atan(math.exp(y / WORLD * math.pi)) - math.pi / 2)


def inspect(path):
    """The plan entry of a map (without drawing it)."""
    date, source, changed = map_date(path)
    e = {"file": path, "date": date.isoformat(), "date_from": source}
    if abs((changed - date).days) > 60:
        e["file_changed"] = changed.isoformat()
    try:
        m, note = read_map(path)
        r = TrueSizeRenderer(m, 2, 0)
        xy = np.array([[p.x, p.y] for o in r.objects for p in o.coords])
        xy = r.geo.xy(xy)
        # without the outermost points: a stray object far away would make the extent useless
        lo, hi = np.percentile(xy, 0.2, axis=0), np.percentile(xy, 99.8, axis=0)
        e["extent_3857"] = [round(float(v)) for v in (lo[0], -hi[1], hi[0], -lo[1])]
        w, s = lonlat(e["extent_3857"][0], e["extent_3857"][1])
        ea, n = lonlat(e["extent_3857"][2], e["extent_3857"][3])
        e["extent_lonlat"] = [round(v, 4) for v in (w, s, ea, n)]
        e["scale"], e["objects"] = round(m.georef["m"]), len(r.objects)
        e["crs"] = m.georef.get("crs") if note else None
        e["crs_used"] = str(r.source_epsg)
        if note:
            e["crs_note"] = note
        e["use"] = True
    except Exception as x:
        e["use"], e["error"] = False, str(x)
    return e


def overlap(a, b):
    """The share of the smaller extent that both maps have."""
    w = min(a[2], b[2]) - max(a[0], b[0])
    h = min(a[3], b[3]) - max(a[1], b[1])
    if w <= 0 or h <= 0:
        return 0.0
    return w * h / max(1, min((a[2] - a[0]) * (a[3] - a[1]), (b[2] - b[0]) * (b[3] - b[1])))


def find_maps(names):
    out = []
    for n in names:
        if os.path.isdir(n):
            out += [os.path.join(n, f) for f in sorted(os.listdir(n)) if f.lower().endswith(EXTENSIONS)]
        else:
            hits = [n] if os.path.exists(n) else sorted(glob.glob(n))
            if not hits:
                sys.exit(f"map not found: {n}")
            out += hits
    return list(dict.fromkeys(os.path.abspath(p) for p in out))


def plan(a):
    if os.path.exists(a.layer) and not a.force:
        sys.exit(f"{a.layer} exists (it may have been edited). Use --force to replace it.")
    paths = find_maps(a.maps)
    with ProcessPoolExecutor(min(a.workers, max(1, len(paths)))) as ex:
        maps = list(ex.map(inspect, paths))
    maps.sort(key=lambda e: e["date"])
    with open(a.layer, "w", encoding="utf-8") as f:
        json.dump({"maps": maps}, f, ensure_ascii=False, indent=1)
    print("From the bottom to the top (the newest):")
    for i, e in enumerate(maps, 1):
        name = os.path.basename(e["file"])
        if not e["use"]:
            print(f"{i:3} {e['date']}  {name}: NOT USED, {e['error']}")
            continue
        print(f"{i:3} {e['date']} ({e['date_from']})  {name}  1:{e['scale']}, CRS {e['crs_used']}"
              + (f" ({e['crs_note']})" if "crs_note" in e else "")
              + (f", but the file was changed {e['file_changed']}" if "file_changed" in e else ""))
        for u in maps[:i - 1]:
            if u["use"] and overlap(e["extent_3857"], u["extent_3857"]) > 0.005:
                print(f"       over {os.path.basename(u['file'])}: "
                      f"{100 * overlap(e['extent_3857'], u['extent_3857']):.0f} % of the smaller one's extent")
    print(f"wrote {a.layer}")


# --- build --------------------------------------------------------------------
def block_size(maxzoom):
    return 2 * WORLD / 2 ** (maxzoom - META)


def coarse_size(maxzoom):
    """Pixels across a block in the coverage mask: cells of about 5 Mercator metres (2 m on the ground)."""
    return min(TILE << META, 2 ** max(5, round(math.log2(block_size(maxzoom) / 5))))


def split_map(task):
    """Draw a map and write it as one SVG per block. -> (number, blocks, notes)."""
    k, entry, maxzoom, work = task
    m, r, cv, boxes = draw(entry["file"], entry.get("crs"))
    size = block_size(maxzoom)
    ox, oy = cv.origin
    limits = entry.get("extent_3857") if entry.get("clip_to_extent") else None
    blocks = defaultdict(lambda: defaultdict(list))
    for color, items in cv.items.items():
        for item, box in zip(items, boxes[color]):
            if box is None:                             # a circle
                x, y, rad = (float(v) for v in item[2])
                rad += float(item[1] or 0)
                box = (x - rad, y - rad, x + rad, y + rad)
            bx0, bx1 = (math.floor((v + ox + WORLD) / size) for v in (box[0], box[2]))
            by0, by1 = (math.floor((v + oy + WORLD) / size) for v in (box[1], box[3]))
            for bx in range(bx0, bx1 + 1):
                for by in range(by0, by1 + 1):
                    blocks[bx, by][color].append(item)
    folder = os.path.join(work, str(k))
    os.makedirs(folder)
    written = []
    for (bx, by), items in blocks.items():
        if limits:
            x0, y1 = bx * size - WORLD, WORLD - by * size
            if x0 > limits[2] or x0 + size < limits[0] or y1 < limits[1] or y1 - size > limits[3]:
                continue
        part = copy.copy(cv)
        part.items = items
        used = {it[1] for its in items.values() for it in its if it[0] == "p"}
        svg = ('<svg xmlns="http://www.w3.org/2000/svg" width="%d" height="%d" viewBox="%.3f %.3f %.3f %.3f" '
               'fill-rule="evenodd"><defs>%s</defs>%s</svg>'
               % (TILE << META, TILE << META, bx * size - WORLD - ox, by * size - WORLD - oy, size, size,
                  "".join(cv.patterns[p] for p in used), part.svg_body()))
        with open(os.path.join(folder, f"{bx}_{by}.svgz"), "wb") as f:
            f.write(zlib.compress(svg.encode("utf-8"), 1))
        written.append((bx, by))
    notes = {**{f"skipped: {s}": n for s, n in r.skipped.items()}, **cv.warnings, **getattr(m, "notes", {})}
    return k, written, notes


def render_svg(work, k, bx, by, pixels):
    """Premultiplied float RGBA of a map in a block."""
    import resvg_py
    with open(os.path.join(work, str(k), f"{bx}_{by}.svgz"), "rb") as f:
        svg = zlib.decompress(f.read()).decode("utf-8")
    if pixels != TILE << META:
        svg = svg.replace('width="%d" height="%d"' % (TILE << META, TILE << META),
                          'width="%d" height="%d"' % (pixels, pixels), 1)
    png = bytes(resvg_py.svg_to_bytes(svg_string=svg, skip_system_fonts=True))
    im = np.asarray(Image.open(io.BytesIO(png)).convert("RGBA"), dtype=np.float32) / 255.0
    im = im.copy()
    im[..., :3] *= im[..., 3:]
    return im


def coarse_ink(task):
    work, k, bx, by, coarse = task
    return k, bx, by, render_svg(work, k, bx, by, coarse)[..., 3] > 0.06


def coverage(task):
    """Where a map covers the ones below: its ink, with gaps up to `gap` ground metres closed and holes filled. White
    paper inside the map (runnable forest) is map too; without this the older map would show through it."""
    from scipy import ndimage
    entry, inks, size, gap = task
    bxs, bys = [b[0] for b in inks], [b[1] for b in inks]
    coarse = next(iter(inks.values())).shape[0]
    cell = size / coarse
    lat = math.radians(lonlat(0, WORLD - (min(bys) + max(bys) + 1) / 2 * size)[1])
    r = max(1, int(round(gap / 2 / math.cos(lat) / cell)))
    x0, y0, pad = min(bxs), min(bys), r + 4
    mask = np.zeros(((max(bys) - y0 + 1) * coarse + 2 * pad, (max(bxs) - x0 + 1) * coarse + 2 * pad), bool)
    for (bx, by), ink in inks.items():
        i, j = (by - y0) * coarse + pad, (bx - x0) * coarse + pad
        mask[i:i + coarse, j:j + coarse] = ink
    # closing with a disk, by distances (fast for a big disk), in cells of twice the size: four times faster
    mask = np.pad(mask, ((0, mask.shape[0] % 2), (0, mask.shape[1] % 2)))
    half = mask[::2, ::2] | mask[1::2, ::2] | mask[::2, 1::2] | mask[1::2, 1::2]
    half = ndimage.distance_transform_edt(~half) <= r / 2
    half = ndimage.distance_transform_edt(half) > r / 2 - 0.5
    # fill the holes: all background that isn't joined to the outside (binary_fill_holes takes minutes on a big map)
    outside, _ = ndimage.label(~half)
    mask = (outside != outside[0, 0]).repeat(2, axis=0).repeat(2, axis=1)
    del half, outside
    if entry.get("clip_to_extent"):
        w, s, e, n = entry["extent_3857"]
        xs = (np.arange(mask.shape[1]) - pad + 0.5) * cell + x0 * size - WORLD
        ys = WORLD - ((np.arange(mask.shape[0]) - pad + 0.5) * cell + y0 * size)
        mask &= ((xs >= w) & (xs <= e))[None, :] & ((ys >= s) & (ys <= n))[:, None]
    # parts that aren't joined to the rest: islands, but also the legend, the title and the logotype beside the map
    labels, n = ndimage.label(mask)
    areas = np.bincount(labels.ravel(), minlength=n + 1) * (cell * math.cos(lat)) ** 2 / 1e6
    areas[0] = 0
    keep = areas >= entry.get("min_part_km2", 0)
    parts = []
    for part, where in enumerate(ndimage.find_objects(labels), 1):
        y, x = ((s.start + s.stop) / 2 - pad for s in where)
        lon, la = lonlat(x * cell + x0 * size - WORLD, WORLD - (y * cell + y0 * size))
        parts.append((round(float(areas[part]), 3), round(la, 4), round(lon, 4), bool(keep[part])))
    # the ink that may be drawn (the parts that are kept), and the white paper: two cells inside the edge, so that no white
    # rim shows against the map below
    allowed = keep[labels] & mask
    paper = ndimage.binary_erosion(allowed, iterations=2)
    allowed = ndimage.binary_dilation(allowed, iterations=2) & ~(mask & ~allowed)
    mask = allowed.astype(np.uint8) + paper
    out = {}
    H, W = mask.shape
    full = np.zeros((H + 2, W + 2), np.uint8)
    full[1:-1, 1:-1] = mask
    for by in range(y0, max(bys) + 1):
        for bx in range(x0, max(bxs) + 1):
            i, j = (by - y0) * coarse + pad, (bx - x0) * coarse + pad
            part = full[i:i + coarse + 2, j:j + coarse + 2]         # one cell of margin on every side
            if part[1:-1, 1:-1].any():
                out[bx, by] = part.copy()
    return out, sorted(parts, reverse=True)


def fine_mask(part):
    """-> (where the ink is drawn, where the paper is white), 0-1 at full size with smooth edges; None = everywhere."""
    n = TILE << META
    size = part.shape[0]
    f = n // (size - 2)

    def fine(a):
        if a.all():
            return None
        im = Image.fromarray(a.astype(np.uint8) * 255).resize((size * f, size * f), Image.BILINEAR)
        a = np.asarray(im, dtype=np.float32)[f:-f, f:-f] / 255.0
        return np.clip((a - 0.5) * max(1, f / 2) + 0.5, 0, 1)[..., None]

    return fine(part >= 1), fine(part == 2)


def save_tile(out, z, x, y, rgba):
    """rgba: premultiplied float."""
    a = rgba[..., 3:]
    if a.max() < 1 / 255:
        return 0
    rgb = np.where(a > 0, rgba[..., :3] / np.maximum(a, 1e-6), 0)
    data = (np.clip(np.concatenate([rgb, a], axis=2), 0, 1) * 255 + 0.5).astype(np.uint8)
    folder = os.path.join(out, str(z), str(x))
    os.makedirs(folder, exist_ok=True)
    im = Image.fromarray(data)
    if data[..., 3].min() == 255:
        im = im.convert("RGB")
    im.save(os.path.join(folder, f"{y}.png"), optimize=True)
    return 1


def halve(im):
    return (im[0::2, 0::2] + im[1::2, 0::2] + im[0::2, 1::2] + im[1::2, 1::2]) / 4


def build_block(task):
    """Lay the maps of a block on each other, newest last, and write its tiles. -> (block, tiles, its overview)."""
    work, out, maxzoom, minzoom, bx, by, layers = task
    n = TILE << META
    base = np.zeros((n, n, 4), np.float32)
    first = 0
    masks = [fine_mask(part) for _, part, _ in layers]
    for i, (_, paper) in enumerate(masks):
        if paper is None:
            first = i                   # it hides everything below it
    for (k, _, has_ink), (allowed, paper) in list(zip(layers, masks))[first:]:
        base = base * (1 - (1 if paper is None else paper)) + (1 if paper is None else paper)
        if has_ink:
            ink = render_svg(work, k, bx, by, n)
            if allowed is not None:
                ink *= allowed
            base = ink + base * (1 - ink[..., 3:])
    count = 0
    im, z = base, maxzoom
    while True:
        tiles = im.shape[0] // TILE
        x0, y0 = bx * tiles, by * tiles
        for i in range(tiles):
            for j in range(tiles):
                count += save_tile(out, z, x0 + j, y0 + i, im[i * TILE:(i + 1) * TILE, j * TILE:(j + 1) * TILE])
        if tiles == 1 or z == minzoom:
            break
        im, z = halve(im), z - 1
    if z > minzoom:
        np.save(os.path.join(work, f"o_{z}_{bx}_{by}.npy"), halve(im).astype(np.float16))
    return bx, by, z, count


def overview(task):
    work, out, z, x, y, children = task
    im = np.zeros((TILE, TILE, 4), np.float32)
    h = TILE // 2
    for cx, cy in children:
        im[(cy % 2) * h:(cy % 2 + 1) * h, (cx % 2) * h:(cx % 2 + 1) * h] = np.load(
            os.path.join(work, f"o_{z + 1}_{cx}_{cy}.npy"))
    n = save_tile(out, z, x, y, im)
    np.save(os.path.join(work, f"o_{z}_{x}_{y}.npy"), halve(im).astype(np.float16))
    return x, y, n


def write_viewer(out):
    """index.html beside the zoom levels: the layer in Leaflet."""
    zooms = sorted(int(d) for d in os.listdir(out) if d.isdigit())
    if not zooms:
        sys.exit(f"no tiles in {out}")
    z = min(zooms[-1], zooms[0] + 4)                    # fine enough for the extent, and few files to list
    xs = sorted(int(d) for d in os.listdir(os.path.join(out, str(z))))
    ys = sorted(int(f[:-4]) for x in xs for f in os.listdir(os.path.join(out, str(z), str(x))) if f.endswith(".png"))
    size = 2 * WORLD / 2 ** z
    w, n = lonlat(xs[0] * size - WORLD, WORLD - ys[0] * size)
    e, s = lonlat((xs[-1] + 1) * size - WORLD, WORLD - (ys[-1] + 1) * size)
    layer = {"minZoom": zooms[0], "maxZoom": zooms[-1],
             "bounds": [[round(s, 5), round(w, 5)], [round(n, 5), round(e, 5)]]}
    with open(os.path.join(HERE, "viewer.html"), encoding="utf-8") as f:
        page = f.read().replace("/*LAYER*/", json.dumps(layer))
    path = os.path.join(out, "index.html")
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(page)
    print(f"wrote {path}")


def build(a):
    t0 = time.time()
    with open(a.layer, encoding="utf-8") as f:
        maps = [e for e in json.load(f)["maps"] if e.get("use")]
    if not maps:
        sys.exit("no maps to use in the plan")
    if a.maxzoom - META < a.minzoom:
        sys.exit(f"--minzoom must be at most {a.maxzoom - META}")
    if os.path.isdir(a.out) and os.listdir(a.out):
        sys.exit(f"{a.out} isn't empty. Give a new or empty folder (nothing is deleted).")
    os.makedirs(a.out, exist_ok=True)
    size = block_size(a.maxzoom)
    work = tempfile.mkdtemp(prefix="maps_to_xyz_")
    failed = False
    try:
        with ProcessPoolExecutor(a.workers) as ex:
            blocks = {}
            for fut in as_completed([ex.submit(split_map, (k, e, a.maxzoom, work)) for k, e in enumerate(maps)]):
                k, written, notes = fut.result()
                blocks[k] = written
                print(f"{os.path.basename(maps[k]['file'])}: drawn, {len(written)} blocks ({time.time() - t0:.0f} s)")
                for note, n in sorted(notes.items()):
                    print(f"    {note} ({n})")
            inks = defaultdict(dict)
            for k, bx, by, ink in ex.map(coarse_ink, [(work, k, *b, coarse_size(a.maxzoom)) for k in blocks for b in blocks[k]], chunksize=4):
                if ink.any():
                    inks[k][bx, by] = ink
            stacks = defaultdict(list)
            with ProcessPoolExecutor(min(3, a.workers)) as few:      # a big map takes 1-2 GB of memory
                covers = {k: few.submit(coverage, (maps[k], inks[k], size, a.gap)) for k in list(inks)}
            for k, e in enumerate(maps):                # the order of the plan: the last one on top
                if not inks[k]:
                    print(f"{os.path.basename(e['file'])}: nothing to draw")
                    continue
                cover, parts = covers[k].result()
                print(f"{os.path.basename(e['file'])}: covers {sum(p[0] for p in parts if p[3]):.2f} km2, "
                      f"{len(parts)} separate parts (km2, latitude, longitude):")
                for area, la, lon, kept in parts[:12]:
                    print(f"    {area:8.3f}  {la}, {lon}" + ("" if kept else "  left out (min_part_km2)"))
                for b, part in cover.items():
                    stacks[b].append((k, part, b in inks[k]))
            tasks = [(work, a.out, a.maxzoom, a.minzoom, bx, by, layers) for (bx, by), layers in sorted(stacks.items())]
            print(f"{len(tasks)} blocks to render ({time.time() - t0:.0f} s)", flush=True)
            total, level, z = 0, [], a.maxzoom
            for i, (bx, by, z, n) in enumerate(ex.map(build_block, tasks), 1):
                total += n
                level.append((bx, by))
                if i % 50 == 0:
                    print(f"  {i}/{len(tasks)} blocks ({time.time() - t0:.0f} s)", flush=True)
            while z > a.minzoom:
                z -= 1
                parents = defaultdict(list)
                for x, y in level:
                    parents[x // 2, y // 2].append((x, y))
                level = []
                for x, y, n in ex.map(overview, [(work, a.out, z, *p, c) for p, c in parents.items()]):
                    total += n
                    level.append((x, y))
    except BaseException:
        failed = True
        raise
    finally:
        shutil.rmtree(work, ignore_errors=True)
        if failed:
            print(f"stopped, {a.out} is not complete", file=sys.stderr)
    print(f"{total} tiles, zoom {a.minzoom}-{a.maxzoom}, in {a.out} ({time.time() - t0:.0f} s)")
    write_viewer(a.out)


def main():
    sys.stdout.reconfigure(encoding="utf-8")
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="command", required=True)
    p = sub.add_parser("plan")
    p.add_argument("layer")
    p.add_argument("maps", nargs="+")
    p.add_argument("--force", action="store_true", help="replace an existing plan")
    p.set_defaults(run=plan)
    b = sub.add_parser("build")
    b.add_argument("layer")
    b.add_argument("--out", required=True)
    b.add_argument("--minzoom", type=int, default=10)
    b.add_argument("--maxzoom", type=int, default=17)
    b.add_argument("--gap", type=float, default=60, help="ground metres of white paper that still count as map (default 60)")
    b.set_defaults(run=build)
    v = sub.add_parser("viewer", help="write index.html for a layer that is already built")
    v.add_argument("out")
    v.set_defaults(run=lambda a: write_viewer(a.out))
    for q in (p, b):
        q.add_argument("--workers", type=int, default=min(8, os.cpu_count() or 1))
    a = ap.parse_args()
    a.run(a)


if __name__ == "__main__":
    main()
