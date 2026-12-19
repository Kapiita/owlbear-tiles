# Manual fallback (no extension)
1. Drag the tile images (e.g. `docs/maps/shono-color-165m/*.jpg`) into the Owlbear Assets library once.
2. Drag tile `1_1` onto the map. In its settings set **Grid dpi / size** so the image is 165 squares wide: dpi = pixel width / 165 (2500 / 165 = 15.15).
3. Drop the other tiles and snap their edges to the first. Tile `x_y` sits at column x, row y: tile 2_1 is right of 1_1, tile 1_2 below it.
4. Lock the tiles and keep them on the Map layer.
5. For other maps use dpi = tile px width / tile metres. Tip: enter the item scale/position numerically in the item settings if available, because dragging hundreds of tiles by hand is slow.
Note: the SDK also has an upload-to-library call (it shows a confirmation dialog), but this version of the extension does not use it.
