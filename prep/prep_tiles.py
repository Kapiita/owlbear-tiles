#!/usr/bin/env python3
"""Turn a folder of map tiles (name_..._X_Y.jpg) into a hostable tile set for the
Owlbear tile placer extension. Read-only on the source folder.

Example:
  python prep_tiles.py "D:/maps/d01 Shono Color 165m" --out ../docs/maps
  python prep_tiles.py "D:/maps/Other City 100m" --metres 100 --name "Other City" --max-px 2000

X = column (1 = left), Y = row (1 = top): verified on the Shono tiles by seam matching.
Tiles may have any pixel size; each one gets its own dpi so it lands exactly
`metres` grid squares wide, whatever its pixels. Needs: pip install pillow
"""
import argparse, json, re, sys
from pathlib import Path
from PIL import Image

TILE_RE = re.compile(r"_(\d+)_(\d+)\.(jpe?g|png|webp)$", re.I)

def slugify(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "map"

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", type=Path, help="folder with the tiles")
    ap.add_argument("--out", type=Path, default=Path("../docs/maps"), help="maps folder inside docs/")
    ap.add_argument("--metres", type=float, help="tile width in metres (default: taken from folder name, e.g. '165m')")
    ap.add_argument("--name", help="display name (default: folder name)")
    ap.add_argument("--swap-xy", action="store_true", help="use if x is the ROW and y the COLUMN in your filenames")
    ap.add_argument("--max-px", type=int, help="downscale tiles larger than this (px) to save space; dpi is adjusted so the scale stays correct")
    ap.add_argument("--quality", type=int, default=85, help="JPEG quality when re-encoding (default 85)")
    a = ap.parse_args()

    metres = a.metres
    if metres is None:
        m = re.search(r"(\d+(?:\.\d+)?)\s*m\b", a.src.name)
        if not m:
            sys.exit("Cannot read metres from the folder name; pass --metres")
        metres = float(m.group(1))
    name = a.name or re.sub(r"^[a-z]\d+\s+", "", a.src.name)
    slug = slugify(name)
    dest = a.out / slug
    dest.mkdir(parents=True, exist_ok=True)

    tiles, seen = [], {}
    for f in sorted(a.src.iterdir()):
        m = TILE_RE.search(f.name)
        if not m:
            print("skip (no _x_y suffix):", f.name)
            continue
        x, y = int(m[1]), int(m[2])
        if a.swap_xy:
            x, y = y, x
        if (x, y) in seen:
            sys.exit(f"Duplicate tile {x}_{y}: {f.name} and {seen[(x, y)]}")
        seen[(x, y)] = f.name
        with Image.open(f) as im:
            im.load()
            w, h = im.size
            fmt = (im.format or "").upper()
            if a.max_px and max(w, h) > a.max_px:
                k = a.max_px / max(w, h)
                im = im.resize((round(w * k), round(h * k)), Image.LANCZOS)
                w, h = im.size
                reencode = True
            else:
                reencode = False
            if reencode:
                ext, mime = ("png", "image/png") if fmt == "PNG" else ("jpg", "image/jpeg")
                out = dest / f"{x}_{y}.{ext}"
                if ext == "jpg":
                    im.convert("RGB").save(out, "JPEG", quality=a.quality, optimize=True)
                else:
                    im.save(out, "PNG", optimize=True)
            else:
                ext = {"JPEG": "jpg", "PNG": "png", "WEBP": "webp"}.get(fmt, f.suffix.lstrip(".").lower())
                mime = {"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[ext]
                out = dest / f"{x}_{y}.{ext}"
                out.write_bytes(f.read_bytes())
        tiles.append({"x": x, "y": y, "file": out.name, "w": w, "h": h, "mime": mime,
                      "dpi": round(w / metres, 6), "bytes": out.stat().st_size})
    if not tiles:
        sys.exit("No tiles found")
    tiles.sort(key=lambda t: (t["y"], t["x"]))
    info = {"name": name, "slug": slug, "tileMetres": metres,
            "cols": max(t["x"] for t in tiles), "rows": max(t["y"] for t in tiles), "tiles": tiles}
    (dest / "map.json").write_text(json.dumps(info, indent=1))

    idx_path = a.out / "index.json"
    idx = json.loads(idx_path.read_text()) if idx_path.exists() else {"maps": []}
    idx["maps"] = [m for m in idx["maps"] if m["slug"] != slug]
    idx["maps"].append({"slug": slug, "name": name, "tileMetres": metres,
                        "cols": info["cols"], "rows": info["rows"], "tileCount": len(tiles)})
    idx_path.write_text(json.dumps(idx, indent=1))
    mb = sum(t["bytes"] for t in tiles) / 1e6
    print(f"{name}: {len(tiles)} tiles, grid {info['cols']}x{info['rows']}, {metres:g} m per tile, {mb:.1f} MB -> {dest}")
    sizes = {(t['w'], t['h']) for t in tiles}
    print("tile pixel sizes:", sorted(sizes))

if __name__ == "__main__":
    main()
