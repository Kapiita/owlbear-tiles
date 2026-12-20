# Interior Placer (Owlbear Rodeo extension)

Places building interiors quickly: the map image (hosted on GitHub like the tiles), the Smoke & Spectres walls/doors
on it, and props. Separate from the Tile Placer (own manifest, own icon).

Install: Owlbear > Profile > Extensions > Add custom extension > `https://kapiita.github.io/owlbear-tiles/interiors/manifest.json`
(Pages on `main` `/docs`, same as the Tile Placer).

## 1. Add a map to GitHub (like prep_tiles.py)
```
pip install pillow
cd prep
python prep_interior.py "D:/maps/Samurai building.png" --name "Samurai building"
```
Shrinks to at most 4000 px, writes `docs/interiors/buildings/<slug>/map.png` + a starter `building.json` and updates `buildings/index.json`.
`--dpi` (pixels per grid square, default 150) is only a first guess; fix the scale in Owlbear. Commit and push.
Samurai building is already added.

## 2. Edit a map in Owlbear (scale + Smoke & Spectres walls)
**Edit** tab > pick the hosted map > **Open for editing**. It appears in your scene, locked on the map layer.
1. Type how many squares wide it is > **Apply scale** (do this before drawing walls; walls do not follow later scale changes).
2. Draw the walls/doors with Smoke & Spectres, add props.
3. **Save** tab: the open map is saved automatically (name filled in). **Download file** gives `building.json`: replace the one in
   `docs/interiors/buildings/<slug>/` with it and commit. (**Save in this browser** keeps a private copy; use it for quick tests.)

## 3. Place a building
**Place** tab > pick the building > **Place with mouse**. A dimmed preview follows the mouse (snapped to the grid);
click to place; **Q / E** turn 5 degrees (hold Shift: 1 degree); **Esc** cancels. **Remove building** deletes the selected (or last placed) one.
The mouse-wheel is not available to extensions, hence Q/E.

Extra: **Import file** loads a downloaded `building.json` into this browser. Maps not hosted on GitHub still work: select the map image on the
Save tab and save it in the browser (file format 1).

## Smoke & Spectres, and risks
S&S has no public API or file format. Its walls are ordinary Owlbear `CURVE` items with `com.battle-system.smoke/...` metadata.
Walls are copied exactly (metadata untouched), with new ids and positions. If S&S changes its storage, old buildings may stop
blocking vision; re-save them. Save and edit as GM. Tiles/maps are public on GitHub: check the licence.
Not tested inside real Owlbear: the tool preview, `background_url` in the manifest and the S&S behaviour.

## Rebuild after editing `src/`
`cd interior-extension && npm install && npm run build` (writes `docs/interiors/app.js` and `bg.js`).
