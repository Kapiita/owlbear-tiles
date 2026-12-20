# Interior Placer (Owlbear Rodeo extension)

Saves a building interior and places it again in one click, aligned. A saved building holds:
- the interior map image,
- the Smoke & Spectres obstruction lines, doors and windows lying on it,
- any other items on it (props, drawings, labels, notes; tokens if you tick the box).

Separate from the Tile Placer: it has its own manifest and its own toolbar icon.

## Install
Pages must be on (Settings > Pages > Deploy from a branch > `main` > `/docs`, same as the Tile Placer).
Owlbear: Profile > **Extensions** > **Add custom extension** > `https://kapiita.github.io/owlbear-tiles/interiors/manifest.json`

## Save a building
1. Put the interior map in a scene, draw its walls with Smoke & Spectres, add props.
2. Open Interior Placer > **Save**. Select the map image (click it; unlock it first if it is locked).
3. Type a name, then **Save in this browser** (quick, private to this browser) or **Download file** (to host on GitHub).

Everything whose position lies on the map image (half a square of slack around the edge) is saved. Items you
select are always saved, even outside the map. Tile Placer tiles, fog, rulers and the grid are never saved.

## Place a building
**Place** tab > pick the building > Place at (centre of view / on a selected item / 0,0) > optional rotation > **Place building**.
The map image is placed where you chose, and every wall and prop keeps its position relative to it.
**Remove building** removes the building you have selected, or the last one placed.

## Host a building on GitHub (so it works in any browser)
1. **Download file** gives `building.json`.
2. Make a folder `docs/interiors/buildings/<slug>/` (e.g. `tavern-ground`), put `building.json` in it, and the
   map image as `map.png` (the same picture you used in Owlbear; a different resolution is fine, it is rescaled).
3. Add it to `docs/interiors/buildings/index.json`:
   `{ "buildings": [ { "slug": "tavern-ground", "name": "Tavern ground floor" } ] }`
4. Commit and push. It shows under "Hosted on GitHub".

Props in a hosted building still point at the image addresses Owlbear gave them (only the map is swapped for `map.png`).

## How the Smoke & Spectres part works, and its risks
Smoke & Spectres has no public API and no published file format. From what other extension authors have read off
its items, a wall is an ordinary Owlbear `CURVE` item (invisible, locked, on the pointer layer) carrying metadata keys
starting with `com.battle-system.smoke/` (for example `isVisionLine`, `blocking`, `doubleSided`, `isWindow`, door flags).
Interior Placer does not interpret those keys: it copies each wall exactly, metadata included, with a new id and a new position.
- If Smoke & Spectres changes how it stores walls, buildings saved before the change may stop blocking vision. Re-save them after redrawing.
- Smoke & Spectres may need a moment, or the scene reloaded, to notice walls added by another extension.
- Walls are hidden from players, so save as GM.
- Rotation turns wall points with the map; scaling only happens if the scene's grid dpi differs from the saved one.

## Rebuild (only after editing `src/main.js`)
`npm install && npm run build` (writes `../docs/interiors/app.js`).
