# Owlbear Tile Placer

> This repo also holds a second, separate extension, **Interior Placer**, for saving and re-placing building interiors with Smoke & Spectres walls. See [interior-extension/README.md](interior-extension/README.md).

Places map tiles (like Shono's 2x2 set) in an Owlbear Rodeo 2.0 scene at the right scale: each tile becomes
`tileMetres x tileMetres` grid squares (165x165 for Shono), assuming 1 square = 1 metre.

How it works: the tiles are hosted on GitHub Pages together with the extension. The extension adds them to the scene
as image items that point at those URLs, scaled by a per-tile dpi (pixels / metres), so odd pixel-per-square values
(2500 px / 165 m = 15.15) need no resizing. Tiles are placed on the MAP layer and locked. X = column, Y = row (1,1 = top-left).

## 1. Prepare tiles (one command per city)
```
pip install pillow
cd prep
python prep_tiles.py "D:/path/d01 Shono Color 165m" --out ../docs/maps
```
- Metres come from the folder name ("165m"); override with `--metres 100`. Different cities can have different sizes and different pixel sizes per tile.
- `--max-px 2000` shrinks big tiles (saves space and loading time); the scale stays correct.
- `--swap-xy` if a set names rows first.
- This updates `docs/maps/index.json`, so several maps can live side by side.
- Shono is already prepared in `docs/maps/shono-color-165m`.

## 2. Host on GitHub Pages
This repo is already set up for it: Settings > Pages > Deploy from a branch > `main` > folder **/docs** > Save. Wait about 1 minute, then open
`https://kapiita.github.io/owlbear-tiles/manifest.json` to check. Adding a city: run the prep script, then commit and push the new `docs/maps` files
(upload via the GitHub web page handles up to 100 files at a time; use git for more). Keep the repo under about 1 GB.

## 3. Install in Owlbear Rodeo
Profile menu > **Extensions** > **Add custom extension** > paste `https://kapiita.github.io/owlbear-tiles/manifest.json`. A Tile Placer icon appears in the toolbar. Open a scene, pick the map, choose a column/row range (or all), **Place tiles**. **Remove tiles** deletes the ones it placed.

## Known risks
- The tiles become publicly reachable on the internet. Check the map's licence before hosting; do not host paid or restricted maps this way.
- `manifest.json` uses full https URLs for the icon and popover (needs the Pages address above).
- I could not test inside Owlbear from here. First run on the 4-tile Shono set and check that the tiles touch with no gaps.
- Hundreds of tiles: all tiles in the scene are loaded by every player. Place only the area you need.
- Rebuilding the extension (only if you edit `extension/src/main.js`): copy `extension` out of the shared folder, `npm install && npm run build`, copy `app.js` into `docs`.
