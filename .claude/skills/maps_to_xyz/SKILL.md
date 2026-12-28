---
name: maps_to_xyz
description: Merge several orienteering maps (.ocd from OCAD 9 and newer, .omap and .xmap from OpenOrienteering Mapper) that lie side by side or overlap into one XYZ tile layer (z/x/y.png, EPSG:3857), with the newest map on top. Use when the user says maps_to_xyz, or asks to make one tile layer / XYZ layer from several map files.
---

# maps_to_xyz

Reads the map files directly; neither OCAD, Mapper nor QGIS is needed. It uses the reader and renderer of `ocad_to_svg`.
Python with `numpy scipy pyproj fonttools resvg-py pillow`. Paths are relative to the repo root.

## Steps

1. **Plan:** `python .claude/skills/maps_to_xyz/maps_to_xyz.py plan "<layer.json>" "<map or folder>" ...`
   Lists the maps from the bottom to the top with date, coordinate system and overlaps. Show the order to the user.
   - The date is the full date in the file name (`2026_12_04`, `2026-12-04`, `20261204`, `261204`), else when the file was changed. A file that was only copied or opened and saved gets the wrong date, so point out the maps with `file changed`.
2. **Edit `layer.json`** when needed. The order of the list is the drawing order, the last one on top (the dates aren't read again). Per map:
   - `use`: false leaves the map out.
   - `crs`: e.g. `"EPSG:3006"`, for a map without a coordinate system or with the wrong one. Without one in the file, SWEREF 99 TM or RT90 is guessed from the reference point (`crs_note`).
   - `min_part_km2`: leaves out separate parts smaller than this: legend, title, logotype beside the map. Islands go too, so look at the list of parts that build prints.
   - `clip_to_extent`: true cuts the map to its `extent_3857` (edit that to a smaller rectangle).
3. **Test** with `--minzoom 11 --maxzoom 15` into the scratchpad (under two minutes for five maps of 440 km2) and look at it.
4. **Build** in the background: `... build "<layer.json>" --out "<new folder>" [--minzoom 10] [--maxzoom 17]`. It only writes to an empty folder.
   It also writes `index.html` there (from `viewer.html`): the layer in Leaflet, over OpenStreetMap when it comes from a web server. `... viewer "<folder>"` writes only that page, for a layer that is already built.
5. Look at the joins at the highest zoom. `compress_tiles` makes the tiles smaller.

## How it works

- **What a map covers** (`coverage`): its ink, with white gaps up to `--gap` ground metres (default 60) closed and holes filled. White forest is part of the map, so the older map doesn't show through it. The white paper ends two mask cells (about 10 Mercator metres) inside the edge, so there is no white rim at the joins; the ink is drawn all the way out.
- **Symbol sizes** are in proportion to the map as on paper. `ocad_to_svg` instead keeps the paper size in Mercator metres for maps in other systems (`TrueSizeRenderer` is the difference).
- **`omap_reader.py`** gives Mapper files the same model as `ocd_reader.OcdFile`. Not exact: dash groups of more than two, and pointed ends on dashed lines. Objects without a symbol (Mapper's "undefined") are skipped. Background templates are never drawn.
- Not read: OCAD 8 and older, and the old binary .omap. Open them in Mapper and save as .xmap.
