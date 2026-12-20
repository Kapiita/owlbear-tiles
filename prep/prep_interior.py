"""Adds one interior map PNG to the Interior Placer (docs/interiors/buildings).

  pip install pillow
  python prep_interior.py "D:/maps/Samurai building.png" --name "Samurai building"

Shrinks the picture to at most --max-px (default 4000) on the long side, writes map.png and a starter building.json
(map only, no walls) and registers the building in buildings/index.json. The scale (--dpi = pixels per grid square,
default 150) is only a starting guess: fix it in Owlbear on the extension's Edit tab, where you also draw the walls.
Then commit and push.
"""
import argparse, json, re
from pathlib import Path
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("png")
ap.add_argument("--name", help="display name (default: file name)")
ap.add_argument("--slug", help="folder name (default: from the name)")
ap.add_argument("--dpi", type=float, default=150, help="pixels per grid square in the ORIGINAL picture")
ap.add_argument("--max-px", type=int, default=4000)
ap.add_argument("--out", default=str(Path(__file__).resolve().parent.parent / "docs" / "interiors" / "buildings"))
ap.add_argument("--force", action="store_true", help="overwrite an existing building (its walls are lost)")
a = ap.parse_args()

src = Path(a.png)
name = a.name or src.stem
slug = a.slug or re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
out = Path(a.out)
folder = out / slug
if (folder / "building.json").exists() and not a.force:
    raise SystemExit(f"{folder} already exists. Use --force to replace it (saved walls would be lost).")

im = Image.open(src)
im.load()
w, h = im.size
dpi = a.dpi
if max(w, h) > a.max_px:
    f = a.max_px / max(w, h)
    nw, nh = round(w * f), round(h * f)
    im = im.resize((nw, nh), Image.LANCZOS)
    dpi = dpi * nw / w
    w, h = nw, nh
folder.mkdir(parents=True, exist_ok=True)
im.save(folder / "map.png", optimize=True)
building = {
    "format": "interior-placer/2", "name": name, "slug": slug, "sourceDpi": 150,
    "map": {"file": "map.png", "width": w, "height": h, "mime": "image/png", "dpi": round(dpi, 4)},
    "items": [],
}
(folder / "building.json").write_text(json.dumps(building, indent=1), encoding="utf-8")

idx_path = out / "index.json"
idx = json.loads(idx_path.read_text(encoding="utf-8")) if idx_path.exists() else {"buildings": []}
idx["buildings"] = [b for b in idx["buildings"] if b["slug"] != slug] + [{"slug": slug, "name": name}]
idx_path.write_text(json.dumps(idx, indent=1), encoding="utf-8")
print(f"{name}: {w}x{h}px, {w/dpi:.1f} x {h/dpi:.1f} squares at dpi {dpi:.1f} -> {folder}")
print("Next: commit and push, then fix the scale on the Edit tab in Owlbear.")
