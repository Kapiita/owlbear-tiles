import OBR, { buildImage } from "@owlbear-rodeo/sdk";

const KEY = "com.tileplacer/tile"; // metadata marker on every placed tile
const BATCH = 20;
const $ = (id) => document.getElementById(id);
let index = [], map = null;

const base = new URL("./", location.href);
const fetchJson = async (p) => (await fetch(new URL(p, base))).json();

function range(minId, maxId) {
  const a = +$(minId).value, b = +$(maxId).value;
  return [Math.min(a, b), Math.max(a, b)];
}
function selected() {
  if (!map) return [];
  const [x0, x1] = range("cmin", "cmax"), [y0, y1] = range("rmin", "rmax");
  return map.tiles.filter((t) => t.x >= x0 && t.x <= x1 && t.y >= y0 && t.y <= y1);
}
function refresh() {
  const t = selected();
  const mb = t.reduce((s, k) => s + k.bytes, 0) / 1e6;
  const [x0, x1] = range("cmin", "cmax"), [y0, y1] = range("rmin", "rmax");
  const m = map.tileMetres;
  $("info").textContent = `${t.length} tiles, about ${mb.toFixed(1)} MB. Covers ${((x1 - x0 + 1) * m).toLocaleString()} x ${((y1 - y0 + 1) * m).toLocaleString()} squares.`;
}
function setStatus(s) { $("status").textContent = s; }

async function loadMap(slug) {
  map = await fetchJson(`maps/${slug}/map.json`);
  for (const [id, max] of [["cmin", map.cols], ["cmax", map.cols], ["rmin", map.rows], ["rmax", map.rows]]) {
    const el = $(id); el.min = 1; el.max = max;
  }
  $("cmin").value = 1; $("cmax").value = map.cols; $("rmin").value = 1; $("rmax").value = map.rows;
  refresh();
}

async function place() {
  const tiles = selected();
  if (!tiles.length) return setStatus("No tiles in that range.");
  $("place").disabled = true;
  try {
    const dpi = await OBR.scene.grid.getDpi();
    const existing = new Set((await OBR.scene.items.getItems((i) => i.metadata[KEY])).map((i) => i.metadata[KEY].id));
    let ox = 0, oy = 0;
    if ($("where").value === "view") {
      const vp = await OBR.viewport.getPosition(), w = await OBR.viewport.getWidth(), h = await OBR.viewport.getHeight();
      const sc = await OBR.viewport.getScale();
      ox = (w / 2 - vp.x) / sc; oy = (h / 2 - vp.y) / sc;
    }
    const [c0, , r0] = [range("cmin", "cmax")[0], 0, range("rmin", "rmax")[0]];
    const m = map.tileMetres, todo = [];
    for (const t of tiles) {
      const id = `${map.slug}/${t.x}_${t.y}`;
      if (existing.has(id)) continue;
      const url = new URL(`maps/${map.slug}/${t.file}`, base).href;
      const item = buildImage({ url, width: t.w, height: t.h, mime: t.mime }, { dpi: t.dpi, offset: { x: 0, y: 0 } })
        .name(`${map.name} ${t.x}_${t.y}`)
        .position({ x: ox + (t.x - c0) * m * dpi, y: oy + (t.y - r0) * m * dpi })
        .layer("MAP").locked(true)
        .metadata({ [KEY]: { id, map: map.slug } })
        .build();
      todo.push(item);
    }
    for (let i = 0; i < todo.length; i += BATCH) {
      await OBR.scene.items.addItems(todo.slice(i, i + BATCH));
      setStatus(`Placed ${Math.min(i + BATCH, todo.length)} / ${todo.length}`);
    }
    setStatus(`Done: ${todo.length} placed, ${tiles.length - todo.length} already there.`);
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
  $("place").disabled = false;
}

async function removeAll() {
  const ids = (await OBR.scene.items.getItems((i) => i.metadata[KEY] && (!map || i.metadata[KEY].map === map.slug))).map((i) => i.id);
  for (let i = 0; i < ids.length; i += 100) await OBR.scene.items.deleteItems(ids.slice(i, i + 100));
  setStatus(`Removed ${ids.length} tiles.`);
}

OBR.onReady(async () => {
  index = (await fetchJson("maps/index.json")).maps;
  const sel = $("map");
  for (const m of index) sel.add(new Option(`${m.name} (${m.tileCount} tiles, ${m.cols}x${m.rows})`, m.slug));
  sel.onchange = () => loadMap(sel.value);
  for (const id of ["cmin", "cmax", "rmin", "rmax"]) $(id).oninput = refresh;
  $("place").onclick = place;
  $("remove").onclick = removeAll;
  if (index.length) await loadMap(index[0].slug); else setStatus("No maps found in maps/index.json");
});
