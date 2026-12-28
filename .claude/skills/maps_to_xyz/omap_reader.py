"""Reader for OpenOrienteering Mapper files (.omap, .xmap; the XML format).

It gives the same model as ocd_reader.OcdFile (symbols, colours, objects, georef), so the renderer of ocad_to_svg draws
both kinds of maps. Mapper: 1/1000 mm, y down. The model: 1/100 mm, y up.
"""
import copy
import math
import xml.etree.ElementTree as ET
from collections import defaultdict

from ocd_reader import (OT_AREA, OT_FTEXT, OT_LINE, OT_POINT, OT_UTEXT, SE_AREA, SE_CIRCLE, SE_DOT, SE_LINE, ST_AREA,
                        ST_LINE, ST_POINT, ST_TEXT, X_AREA, X_CTL1, X_CTL2, Y_CORNER, Y_DASH, Y_HOLE, Color, Element,
                        Obj, Pt, Symbol)

F_CURVE, F_CLOSE, F_GAP, F_HOLE, F_DASH = 1, 2, 4, 16, 32
T_POINT, T_LINE, T_AREA, T_TEXT, T_COMBINED = "1", "2", "4", "8", "16"
NO_COLOR = -1


def num(e, key, default=0.0):
    v = e.get(key)
    return float(v) if v not in (None, "") else default


def yes(e, key):
    return e.get(key) in ("true", "1")


def color_of(e, key="color"):
    return int(num(e, key, NO_COLOR))


def length(e, key):
    return num(e, key) / 10.0


class OmapColor(Color):
    """Mapper stores the RGB it shows, which needn't be the plain conversion of the CMYK."""

    def __init__(self, number, name, cmyk, opacity, rgb):
        super().__init__(number, name, cmyk, opacity, False, number)
        self._rgb = rgb

    @property
    def rgb(self):
        return self._rgb or super().rgb


def raw_coords(coords):
    """[(x, y, flags)] in 1/100 mm, y up. Two notations: <coord x y flags/> and "x y flags;x y;..."."""
    out = []
    if coords is None:
        return out
    children = coords.findall("coord")
    if children:
        for c in children:
            out.append((num(c, "x") / 10.0, -num(c, "y") / 10.0, int(num(c, "flags"))))
    elif coords.text:
        for item in coords.text.split(";"):
            f = item.split()
            if len(f) >= 2:
                out.append((int(f[0]) / 10.0, -int(f[1]) / 10.0, int(f[2]) if len(f) > 2 else 0))
    return out


def to_points(raw, dash_flag=Y_DASH):
    """Mapper coordinates -> points with OCAD flags. A hole flag is on the last point of a part in Mapper, on the
    first point of the next in OCAD."""
    out = []
    ctl = 0
    new_part = False
    gap = False
    for x, y, f in raw:
        p = Pt(x, y)
        if ctl:
            p.fx = X_CTL1 if ctl == 2 else X_CTL2
            ctl -= 1
        else:
            if new_part:
                p.fy |= Y_HOLE
                new_part = gap = False
            if f & F_DASH:
                p.fy |= dash_flag
            if f & F_GAP:                   # a gap goes from one gap point to the next
                gap = not gap
            if gap:
                p.fx |= X_AREA
            if f & F_CURVE:
                ctl = 2
        if f & F_HOLE:
            new_part = True
        out.append(p)
    return out


class OmapFile:
    subversion = subsubversion = 0

    def __init__(self, path):
        with open(path, "rb") as f:
            if f.read(4) == b"OMAP":
                raise ValueError("an old binary .omap: open it in OpenOrienteering Mapper and save it as .xmap or .omap")
        self.root = self._parse(path)
        self.version = int(num(self.root, "version"))
        self.notes = defaultdict(int)       # what couldn't be read exactly
        self.symbols, self.leaves = {}, {}  # leaves: Mapper's symbol id -> [our symbol number]
        self.objects = []
        self.georef, self.origin = self._read_georef()
        self.colors = self._read_colors()
        self._read_symbols()
        self._read_objects()
        self.root = None

    @staticmethod
    def _parse(path):
        """The tree without namespaces, the undo history and the background templates (they can be most of the file)."""
        root = None
        stack = []
        for event, e in ET.iterparse(path, events=("start", "end")):
            if event == "start":
                if root is None:
                    root = e
                e.tag = e.tag.rpartition("}")[2]
                stack.append(e)
            else:
                stack.pop()
                if e.tag in ("undo", "redo", "templates", "view", "print") and stack:
                    e.clear()
        return root

    def _find(self, tag):
        """The first element with this tag (newer files wrap parts of the map in <barrier>)."""
        return next(self.root.iter(tag), None)

    def _read_georef(self):
        g = {"m": 15000.0, "x": 0.0, "y": 0.0, "a": 0.0, "i": 0, "r": 0}
        e = self._find("georeferencing")
        if e is None:
            return g, (0.0, 0.0)
        # grid_scale_factor holds the whole factor between paper and grid (left out when it is 1)
        g["m"] = num(e, "scale", 15000.0) * num(e, "grid_scale_factor", 1.0)
        g["a"] = num(e, "grivation")
        origin = (0.0, 0.0)
        ref = e.find("ref_point")
        if ref is not None:
            origin = (num(ref, "x") * (100.0 if "." in ref.get("x", "") else 0.1),
                      -num(ref, "y") * (100.0 if "." in ref.get("y", "") else 0.1))
        crs = e.find("projected_crs")
        if crs is not None:
            ref = crs.find("ref_point")
            if ref is not None:
                g["x"], g["y"] = num(ref, "x"), num(ref, "y")
            spec = crs.find("spec")
            text = (spec.text or "").strip() if spec is not None else ""
            if text and crs.get("id") != "Local":
                if text.startswith("+init="):
                    text = text.split()[0][6:].upper()
                elif "+datum" not in text and "+ellps" not in text and "+towgs84" not in text:
                    text += " +datum=WGS84"
                g["crs"], g["r"] = text, 1
        return g, origin

    def _read_colors(self):
        out = {}
        colors = self._find("colors")
        for e in colors.findall("color") if colors is not None else []:
            n = int(num(e, "priority"))
            cmyk = tuple(100.0 * num(e, k) for k in "cmyk")
            rgb = e.find("rgb")
            rgb = tuple(int(round(255 * num(rgb, k))) for k in "rgb") if rgb is not None and rgb.get("r") else None
            out[n] = OmapColor(n, e.get("name", ""), cmyk, num(e, "opacity", 1.0), rgb)
        return out

    # --- symbols ---------------------------------------------------------------
    def _add(self, s, status):
        s.number = 1000 * (len(self.symbols) + 1)
        s.status = status
        self.symbols[s.number] = s
        return s.number

    def _read_symbols(self):
        box = self._find("symbols")
        elements = {e.get("id"): e for e in (box.findall("symbol") if box is not None else [])}

        def leaves(e, seen=()):
            """Our symbols for one of Mapper's: a combined symbol and an area with patterns give several."""
            status = 2 if yes(e, "is_hidden") or yes(e, "is_helper_symbol") else 0
            if e.get("type") == T_COMBINED:
                out = []
                c = e.find("combined_symbol")
                for part in c.findall("part") if c is not None else []:
                    ref = part.get("symbol")
                    child = part.find("symbol") if ref is None or part.find("symbol") is not None else elements.get(ref)
                    if child is None or child in seen or status:
                        continue
                    out += leaves(child, seen + (e,))
                return out
            return [self._add(s, status) for s in self._simple(e)]

        for key, e in elements.items():
            self.leaves[key] = leaves(e)

    def _new(self, e, kind):
        s = Symbol()
        s.type, s.name, s.rotatable = kind, e.get("name", ""), True
        s.colors = []
        return s

    def _simple(self, e):
        t = e.get("type")
        if t == T_POINT:
            s = self._new(e, ST_POINT)
            p = e.find("point_symbol")
            s.elements, s.rotatable = self._point_elements(p), yes(p, "rotatable")
            return [s]
        if t == T_LINE:
            return [self._line(e)]
        if t == T_AREA:
            return self._area(e)
        if t == T_TEXT:
            return [self._text(e)]
        self.notes[f"symbol type {t} skipped"] += 1
        return []

    def _point_elements(self, p, dx=0.0, dy=0.0, angle=0.0):
        """The parts of a <point_symbol> as OCAD elements, moved and rotated."""
        if p is None:
            return []
        ca, sa = math.cos(angle), math.sin(angle)

        def move(pts):
            return [Pt(dx + q.x * ca - q.y * sa, dy + q.x * sa + q.y * ca, q.fx, q.fy) for q in pts]

        out = []
        r, w = length(p, "inner_radius"), length(p, "outer_width")
        here = [Pt(dx, dy)]
        if color_of(p, "inner_color") >= 0 and r > 0:
            out.append(Element(SE_DOT, 0, color_of(p, "inner_color"), 0, 2 * r, here))
        if color_of(p, "outer_color") >= 0 and w > 0:
            out.append(Element(SE_CIRCLE, 0, color_of(p, "outer_color"), w, 2 * r + w, here))
        for el in p.findall("element"):
            sym, obj = el.find("symbol"), el.find("object")
            if sym is None or obj is None:
                continue
            pts = move(to_points(raw_coords(obj.find("coords"))))
            if not pts:
                continue
            t = sym.get("type")
            if t == T_POINT:
                out += self._point_elements(sym.find("point_symbol"), pts[0].x, pts[0].y, angle + num(obj, "rotation"))
            elif t == T_LINE:
                ls = sym.find("line_symbol")
                cap, join = int(num(ls, "cap_style")), int(num(ls, "join_style"))
                flags = 1 if cap == 1 or join == 2 else 4 if join == 1 else 0
                if color_of(ls) >= 0:
                    out.append(Element(SE_LINE, flags, color_of(ls), length(ls, "line_width"), 0, pts))
            elif t == T_AREA:
                a = sym.find("area_symbol")
                if color_of(a, "inner_color") >= 0:
                    out.append(Element(SE_AREA, 0, color_of(a, "inner_color"), 0, 0, pts))
        return out

    def _line(self, e):
        s = self._new(e, ST_LINE)
        ls = e.find("line_symbol")

        def symbol(tag):
            box = ls.find(tag)
            sub = box.find("symbol") if box is not None else None
            return self._point_elements(sub.find("point_symbol")) if sub is not None else []

        cap, join = int(num(ls, "cap_style")), int(num(ls, "join_style"))
        s.line_color, s.line_width = color_of(ls), length(ls, "line_width")
        if s.line_color < 0:
            s.line_width = 0
        s.line_style = {1: 1, 3: 2}.get(cap, {1: 4, 2: 6}.get(join, 0))
        s.dist_from_start, s.dist_to_end = length(ls, "start_offset"), length(ls, "end_offset")
        if cap == 3 and not (s.dist_from_start or s.dist_to_end):
            s.dist_from_start = s.dist_to_end = length(ls, "pointed_cap_length")
        s.start, s.end = symbol("start_symbol"), symbol("end_symbol")
        s.corner, mid = symbol("dash_symbol"), symbol("mid_symbol")
        s.prim, s.sec = [], []
        s.n_prim_sym = int(num(ls, "mid_symbols_per_spot", 1))
        s.prim_sym_dist = length(ls, "mid_symbol_distance")
        s.min_sym = 0
        s.main_gap = s.sec_gap = s.end_gap = 0.0
        if yes(ls, "dashed"):
            dash, gap = length(ls, "dash_length"), length(ls, "break_length")
            group, inner = max(1, int(num(ls, "dashes_in_group", 1))), length(ls, "in_group_break_length")
            if group > 2:
                self.notes["dash groups of more than two dashes drawn with two"] += 1
                group = 2
            s.main_length = group * dash + (group - 1) * inner
            s.main_gap = gap
            s.sec_gap = inner if group == 2 else 0.0
            half = yes(ls, "half_outer_dashes")
            s.end_length = s.main_length / 2 if half else s.main_length
            s.end_gap = 0.0 if half else s.sec_gap
            if int(num(ls, "mid_symbol_placement")) == 2:      # in the gaps, else on the dashes
                s.prim = mid
            else:
                s.sec = mid
        else:
            s.main_length, s.end_length = length(ls, "segment_length"), length(ls, "end_length")
            s.prim = mid
        s.dbl_mode = s.dbl_flags = 0
        s.dbl_fill_color = s.dbl_bg_color = s.dbl_left_color = s.dbl_right_color = NO_COLOR
        s.dbl_width = s.dbl_left_width = s.dbl_right_width = s.dbl_length = s.dbl_gap = 0.0
        borders = [b for b in ls.iter("border") if color_of(b) >= 0 and num(b, "width") > 0]
        if borders:
            left, right = borders[0], borders[1] if len(borders) > 1 else borders[0]
            s.dbl_left_width, s.dbl_right_width = length(left, "width"), length(right, "width")
            s.dbl_left_color, s.dbl_right_color = color_of(left), color_of(right)
            # Mapper: the middle of the border is `shift` outside the edge of the line
            s.dbl_width = length(ls, "line_width") + 2 * length(left, "shift") - s.dbl_left_width
            s.dbl_mode = 1
            if yes(left, "dashed"):
                s.dbl_mode, s.dbl_length, s.dbl_gap = 3, length(left, "dash_length"), length(left, "break_length")
        s.fr_color, s.fr_width, s.fr_style, s.dec_mode = NO_COLOR, 0, 0, 0
        return s

    def _area(self, e):
        a = e.find("area_symbol")

        def blank():
            s = self._new(e, ST_AREA)
            s.fill_on = s.border_on = s.border_sym = s.hatch_mode = s.struct_mode = s.struct_draw = 0
            s.hatch_color = s.fill_color = NO_COLOR
            s.hatch_width = s.hatch_dist = s.hatch_angle1 = s.hatch_angle2 = 0
            s.struct_width = s.struct_height = s.struct_angle = s.var_x = s.var_y = s.min_dist = 0
            return s

        out = []
        if color_of(a, "inner_color") >= 0:
            s = blank()
            s.fill_on, s.fill_color = 1, color_of(a, "inner_color")
            out.append(s)
        for p in a.findall("pattern"):
            s = blank()
            s.rotatable = yes(p, "rotatable")
            angle = math.degrees(num(p, "angle")) * 10.0
            if p.get("type") == "1":
                s.hatch_mode, s.hatch_color, s.hatch_angle1 = 1, color_of(p), angle
                s.hatch_width, s.hatch_dist = length(p, "line_width"), length(p, "line_spacing")
                if num(p, "line_offset"):
                    self.notes["line patterns with an offset drawn without it"] += 1
            else:
                s.struct_mode, s.struct_angle = 1, angle
                s.struct_width, s.struct_height = length(p, "point_distance"), length(p, "line_spacing")
                sub = p.find("symbol")
                if sub is None or s.struct_width <= 0 or s.struct_height <= 0:
                    continue
                s.elements = self._point_elements(sub.find("point_symbol"),
                                                  length(p, "offset_along_line") % s.struct_width,
                                                  length(p, "line_offset") % s.struct_height)
            out.append(s)
        return out

    def _text(self, e):
        s = self._new(e, ST_TEXT)
        t = e.find("text_symbol")
        font, text = t.find("font"), t.find("text")
        s.font = font.get("family", "Arial")
        s.font_size = num(font, "size", 2000) / 1000.0 * 72 / 25.4 * 10     # 1/10 pt
        s.weight, s.italic = 700 if yes(font, "bold") else 400, yes(font, "italic")
        s.font_color = color_of(text)
        s.char_space, s.word_space = 100.0 * num(text, "character_spacing"), 100
        s.line_height = num(text, "line_spacing", 1.0)
        s.line_space, s.para_space = 115 * s.line_height, 0      # Mapper: of the font's own line height
        s.indent_first = s.indent_other = s.n_tabs = s.lb_on = 0
        s.tabs = ()
        s.alignment = 0
        s.fr_mode, s.fr_color, s.fr_width, s.fr_dx, s.fr_dy = 0, NO_COLOR, 0, 0, 0
        f = t.find("framing")
        if f is not None and color_of(f) >= 0:
            mode = int(num(f, "mode"))
            s.fr_mode, s.fr_color = {1: 2, 2: 1}.get(mode, 0), color_of(f)
            s.fr_width = length(f, "line_half_width")
            s.fr_dx, s.fr_dy = length(f, "shadow_x_offset"), -length(f, "shadow_y_offset")
        return s

    # --- objects ---------------------------------------------------------------
    def _aligned(self, number, h, v):
        """In Mapper the alignment belongs to the text object, in OCAD to the symbol."""
        key = number + 1 + h * 4 + v
        if key not in self.symbols:
            s = copy.copy(self.symbols[number])
            s.number = key
            s.alignment = h | {1: 8, 2: 4}.get(v, 0)
            self.symbols[key] = s
        return key

    def _read_objects(self):
        parts = self._find("parts")
        ox, oy = self.origin
        for box in parts.iter("objects") if parts is not None else []:
            for e in box.findall("object"):
                symbols = self.leaves.get(e.get("symbol"))
                if symbols is None:
                    self.notes["objects without a symbol skipped"] += 1
                    continue
                raw = [(x - ox, y - oy, f) for x, y, f in raw_coords(e.find("coords"))]
                if raw:
                    self._object(e, symbols, raw)

    def _object(self, e, symbols, raw):
        kind = e.get("type")
        pattern = e.find("pattern")
        rotation = num(e, "rotation") or (num(pattern, "rotation") if pattern is not None else 0.0)
        for number in symbols:
            s = self.symbols[number]
            o = Obj()
            o.status, o.view_type, o.idx = 1, 0, len(self.objects)
            o.color, o.line_width, o.diam_flags, o.text = 0, 0, 0, ""
            o.sym = number
            o.angle = math.degrees(rotation) * 10.0 if s.rotatable else 0.0
            if s.type == ST_POINT and kind == "0":
                o.type, o.coords = OT_POINT, to_points(raw[:1])
            elif s.type == ST_LINE and kind == "1":
                o.type, o.coords = OT_LINE, to_points(raw, Y_CORNER)
            elif s.type == ST_AREA and kind == "1":
                o.type, o.coords = OT_AREA, to_points(raw)
            elif s.type == ST_TEXT and kind == "4":
                self._text_object(e, o, raw)
            else:
                self.notes["objects of another kind than their symbol skipped"] += 1
                continue
            self.objects.append(o)

    def _text_object(self, e, o, raw):
        h, v = int(num(e, "h_align")), int(num(e, "v_align"))
        o.sym = self._aligned(o.sym, h, v)
        text = e.find("text")
        o.text = (text.text or "") if text is not None else ""
        o.type, o.coords = OT_UTEXT, to_points([(raw[0][0], raw[0][1], 0)])
        size = e.find("size")
        box = None
        if size is not None:
            box = (length(size, "width"), length(size, "height"))
        elif len(raw) > 1:                  # older files: the second "coordinate" is the size of the box
            box = (abs(raw[1][0] + self.origin[0]), abs(raw[1][1] + self.origin[1]))
        if box and box[0] > 0:              # the coordinate is the middle of the box
            a = math.radians(o.angle / 10.0)
            ca, sa = math.cos(a), math.sin(a)
            x, y = raw[0][0], raw[0][1]
            w, d = box[0] / 2, box[1] / 2
            o.type = OT_FTEXT
            o.coords = [Pt(x + p * ca - q * sa, y + p * sa + q * ca) for p, q in ((-w, -d), (w, -d), (w, d), (-w, d))]
