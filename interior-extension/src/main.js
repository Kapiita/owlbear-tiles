import OBR, { isImage } from "@owlbear-rodeo/sdk";

// Interior Placer: saves a building interior (map image + Smoke & Spectres walls + props)
// and places it again in one click. Items are copied as-is, including all their metadata,
// so the Smoke & Spectres flags (com.battle-system.smoke/...) travel with the walls.

const KEY = "com.interiorplacer/placed"; // our marker on placed items: { building, instance }
const SMOKE = "com.battle-system.smoke"; // prefix of Smoke & Spectres metadata keys
const TILE_KEY = "com.tileplacer/tile"; // Tile Placer tiles are never part of a building
const LOCAL = "interiorPlacer.buildings"; // localStorage key for the browser library
const FORMAT = "interior-placer/1";
const SKIP_LAYERS = new Set(["GRID", "RULER", "FOG", "CONTROL", "POPOVER", "POST_PROCESS"]);
const STRIP = ["id", "lastModified", "lastModifiedUserId", "createdUserId"];
const BATCH = 50;

const $ = (id) => document.getElementById(id);
const base = new URL("./", location.href);
const setStatus = (s) => ($("status").textContent = s);
let hosted = []; // [{slug, name}]
let lastExport = null;

// ---------- library ----------
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || {}; } catch { return {}; } };
const writeLocal = (lib) => localStorage.setItem(LOCAL, JSON.stringify(lib));

async function loadHosted() {
  try { hosted = (await (await fetch(new URL("buildings/index.json", base), { cache: "no-cache" })).json()).buildings || []; }
  catch { hosted = []; }
}

function fillList() {
  const sel = $("building"), keep = sel.value;
  sel.innerHTML = "";
  const local = readLocal();
  const g1 = document.createElement("optgroup"); g1.label = "Saved in this browser";
  for (const name of Object.keys(local).sort()) g1.appendChild(new Option(name, "local:" + name));
  const g2 = document.createElement("optgroup"); g2.label = "Hosted on GitHub";
  for (const b of hosted) g2.appendChild(new Option(b.name, "hosted:" + b.slug));
  if (g1.children.length) sel.appendChild(g1);
  if (g2.children.length) sel.appendChild(g2);
  if (!sel.options.length) sel.appendChild(new Option("(no buildings saved yet)", ""));
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  $("delLocal").disabled = !sel.value.startsWith("local:");
}

async function getBuilding(value) {
  if (value.startsWith("local:")) return { data: readLocal()[value.slice(6)], folder: null };
  const slug = value.slice(7);
  const folder = new URL(`buildings/${slug}/`, base);
  const data = await (await fetch(new URL("building.json", folder), { cache: "no-cache" })).json();
  return { data, folder };
}

// ---------- geometry ----------
const rot = (p, deg) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  return { x: r6(p.x * c - p.y * s), y: r6(p.x * s + p.y * c) };
};
const tf = (p, deg, k) => rot({ x: p.x * k, y: p.y * k }, deg);
const inBox = (p, b, pad) => p.x >= b.min.x - pad && p.x <= b.max.x + pad && p.y >= b.min.y - pad && p.y <= b.max.y + pad;
const isSmoke = (item) => Object.keys(item.metadata || {}).some((k) => k.startsWith(SMOKE));

function worldPoints(item) {
  const p = item.position;
  if (Array.isArray(item.points)) return item.points.map((q) => ({ x: p.x + q.x * item.scale.x, y: p.y + q.y * item.scale.y }));
  if (item.startPosition) return [item.startPosition, item.endPosition].map((q) => ({ x: p.x + q.x, y: p.y + q.y }));
  return [p];
}
function inside(item, box, pad) {
  const pts = worldPoints(item);
  return pts.filter((q) => inBox(q, box, pad)).length * 2 >= pts.length;
}

// ---------- save ----------
async function collect() {
  const selIds = (await OBR.player.getSelection()) || [];
  if (!selIds.length) throw new Error("Select the interior's map image first.");
  const selected = await OBR.scene.items.getItems(selIds);
  const images = selected.filter(isImage);
  if (!images.length) throw new Error("The selection has no image. Select the interior's map image.");
  const size = (i) => (i.image.width / i.grid.dpi) * (i.image.height / i.grid.dpi) * Math.abs(i.scale.x * i.scale.y);
  const anchor = images.filter((i) => i.layer === "MAP").sort((a, b) => size(b) - size(a))[0]
    || images.sort((a, b) => size(b) - size(a))[0];

  const dpi = await OBR.scene.grid.getDpi();
  const box = await OBR.scene.items.getItemBounds([anchor.id]);
  const pad = dpi / 2;
  const want = { walls: $("optWalls").checked, props: $("optProps").checked, tokens: $("optTokens").checked };
  const selSet = new Set(selIds);
  const all = await OBR.scene.items.getItems();
  const counts = { walls: 0, props: 0, tokens: 0 };
  const picked = all.filter((i) => {
    if (i.id === anchor.id) return true;
    if (i.metadata?.[TILE_KEY] || SKIP_LAYERS.has(i.layer)) return false;
    if (selSet.has(i.id)) return true;
    if (!inside(i, box, pad)) return false;
    const kind = isSmoke(i) ? "walls" : i.layer === "CHARACTER" ? "tokens" : "props";
    if (kind !== "walls" && i.layer === "POINTER") return false; // pointers, cursors and other temporary things
    if (!want[kind]) return false;
    counts[kind]++;
    return true;
  });
  return { anchor, picked, counts, dpi };
}

function serialize(name, { anchor, picked, dpi }) {
  const ids = new Set(picked.map((i) => i.id));
  const ordered = [...picked].sort((a, b) => (a.layer === b.layer ? a.zIndex - b.zIndex : 0));
  const items = ordered.map((i) => {
    const o = JSON.parse(JSON.stringify(i));
    for (const k of STRIP) delete o[k];
    o.ref = i.id;
    if (o.attachedTo && !ids.has(o.attachedTo)) delete o.attachedTo;
    if (o.metadata) delete o.metadata[KEY];
    o.position = { x: i.position.x - anchor.position.x, y: i.position.y - anchor.position.y };
    if (i.id === anchor.id) o.file = "map.png"; // used only when the building is hosted on GitHub
    delete o.zIndex;
    return o;
  });
  return { format: FORMAT, name, savedAt: new Date().toISOString(), sourceDpi: dpi, anchorRef: anchor.id, items };
}

async function buildExport() {
  const name = $("name").value.trim();
  if (!name) throw new Error("Give the building a name.");
  const c = await collect();
  lastExport = serialize(name, c);
  const others = c.picked.length - 1;
  return `"${name}": map image, ${c.counts.walls} Smoke & Spectres walls, ${c.counts.props} props/other, ${c.counts.tokens} tokens` +
    (others > c.counts.walls + c.counts.props + c.counts.tokens ? ` (+${others - c.counts.walls - c.counts.props - c.counts.tokens} selected)` : "") + ".";
}

async function saveLocal() {
  try {
    const summary = await buildExport();
    const lib = readLocal();
    if (lib[lastExport.name] && !confirm(`Replace the saved "${lastExport.name}"?`)) return;
    lib[lastExport.name] = lastExport;
    writeLocal(lib);
    fillList();
    setStatus("Saved in this browser: " + summary);
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
}

async function download() {
  try {
    const summary = await buildExport();
    const text = JSON.stringify(lastExport, null, 1);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([text], { type: "application/json" }));
    a.download = "building.json";
    document.body.appendChild(a); a.click(); a.remove();
    $("json").value = text;
    setStatus("Downloaded building.json for " + summary + " If nothing downloaded, copy the text box below.");
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
}

async function importFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (data.format !== FORMAT || !Array.isArray(data.items)) throw new Error("Not an Interior Placer building file.");
    const lib = readLocal(); lib[data.name] = data; writeLocal(lib);
    fillList(); $("building").value = "local:" + data.name;
    setStatus(`Imported "${data.name}" into this browser.`);
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
}

// ---------- place ----------
const naturalSize = (url) => new Promise((res) => {
  const img = new Image();
  img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight });
  img.onerror = () => res(null);
  img.src = url;
});

async function target() {
  const dpi = await OBR.scene.grid.getDpi();
  let p = { x: 0, y: 0 };
  if ($("where").value === "view") {
    const vp = await OBR.viewport.getPosition(), sc = await OBR.viewport.getScale();
    const w = await OBR.viewport.getWidth(), h = await OBR.viewport.getHeight();
    p = { x: (w / 2 - vp.x) / sc, y: (h / 2 - vp.y) / sc };
  } else if ($("where").value === "selection") {
    const sel = (await OBR.player.getSelection()) || [];
    if (!sel.length) throw new Error("Select an item to place the building on, or pick another 'Place at'.");
    p = (await OBR.scene.items.getItems(sel))[0].position;
  }
  if ($("snap").checked) p = await OBR.scene.grid.snapPosition(p, 1, true, false);
  return { p, dpi };
}

async function place() {
  const value = $("building").value;
  if (!value) return setStatus("No building selected.");
  $("place").disabled = true;
  try {
    const { data, folder } = await getBuilding(value);
    const deg = +$("rotate").value;
    const { p: T, dpi } = await target();
    const k = dpi / (data.sourceDpi || dpi);
    const instance = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const newId = new Map(data.items.map((i) => [i.ref, crypto.randomUUID()]));
    const z = Date.now();
    const out = [];
    for (const [n, src] of data.items.entries()) {
      const o = JSON.parse(JSON.stringify(src));
      const { ref, file } = o; delete o.ref; delete o.file;
      o.id = newId.get(ref);
      o.zIndex = z + n;
      if (o.attachedTo) o.attachedTo = newId.get(o.attachedTo);
      if (!o.attachedTo) delete o.attachedTo;
      const off = tf(o.position, deg, k);
      o.position = { x: T.x + off.x, y: T.y + off.y };
      if (Array.isArray(o.points)) o.points = o.points.map((q) => tf(q, deg, k));
      else if (o.startPosition) { o.startPosition = tf(o.startPosition, deg, k); o.endPosition = tf(o.endPosition, deg, k); }
      else {
        o.rotation = ((o.rotation || 0) + deg) % 360;
        if (o.type === "SHAPE") { o.width *= k; o.height *= k; }
        else if (o.type !== "IMAGE" && k !== 1) o.scale = { x: o.scale.x * k, y: o.scale.y * k };
      }
      if (folder && file && o.type === "IMAGE") {
        const url = new URL(file, folder).href;
        const nat = await naturalSize(url);
        if (!nat) throw new Error(`Could not load ${url}. Did you upload ${file} next to building.json?`);
        const f = nat.w / o.image.width; // hosted PNG may be a different resolution: keep the same size on the grid
        o.grid = { ...o.grid, dpi: o.grid.dpi * f, offset: { x: o.grid.offset.x * f, y: o.grid.offset.y * f } };
        o.image = { ...o.image, url, width: nat.w, height: nat.h, mime: file.endsWith(".png") ? "image/png" : o.image.mime };
      }
      o.metadata = { ...(o.metadata || {}), [KEY]: { building: data.name, instance } };
      out.push(o);
    }
    // parents first so attachments find them
    out.sort((a, b) => (a.attachedTo ? 1 : 0) - (b.attachedTo ? 1 : 0));
    for (let i = 0; i < out.length; i += BATCH) {
      await OBR.scene.items.addItems(out.slice(i, i + BATCH));
      setStatus(`Placed ${Math.min(i + BATCH, out.length)} / ${out.length}`);
    }
    setStatus(`Placed "${data.name}" (${out.length} items).`);
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
  $("place").disabled = false;
}

async function removeInstance() {
  try {
    const placed = await OBR.scene.items.getItems((i) => i.metadata?.[KEY]);
    if (!placed.length) return setStatus("No placed buildings in this scene.");
    const sel = new Set((await OBR.player.getSelection()) || []);
    const hit = placed.find((i) => sel.has(i.id));
    const inst = hit ? hit.metadata[KEY].instance : placed.map((i) => i.metadata[KEY].instance).sort().at(-1);
    const ids = placed.filter((i) => i.metadata[KEY].instance === inst).map((i) => i.id);
    if (!confirm(`Remove "${placed.find((i) => i.metadata[KEY].instance === inst).metadata[KEY].building}" (${ids.length} items)?`)) return;
    for (let i = 0; i < ids.length; i += 100) await OBR.scene.items.deleteItems(ids.slice(i, i + 100));
    setStatus(`Removed ${ids.length} items.`);
  } catch (e) { setStatus("Error: " + (e?.message || e)); }
}

function deleteLocal() {
  const v = $("building").value;
  if (!v.startsWith("local:")) return;
  const name = v.slice(6);
  if (!confirm(`Delete "${name}" from this browser's library?`)) return;
  const lib = readLocal(); delete lib[name]; writeLocal(lib); fillList();
  setStatus(`Deleted "${name}".`);
}

function tabs() {
  for (const b of document.querySelectorAll(".tab")) b.onclick = () => {
    for (const x of document.querySelectorAll(".tab")) x.classList.toggle("on", x === b);
    for (const x of document.querySelectorAll(".pane")) x.hidden = x.id !== b.dataset.pane;
  };
}

OBR.onReady(async () => {
  tabs();
  $("place").onclick = place;
  $("remove").onclick = removeInstance;
  $("delLocal").onclick = deleteLocal;
  $("building").onchange = fillList;
  $("saveLocal").onclick = saveLocal;
  $("download").onclick = download;
  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = (e) => e.target.files[0] && importFile(e.target.files[0]);
  $("copy").onclick = async () => {
    $("json").select();
    try { await navigator.clipboard.writeText($("json").value); setStatus("Copied."); }
    catch { document.execCommand("copy"); setStatus("Copied (if your browser allowed it)."); }
  };
  if (!(await OBR.player.getRole() === "GM")) setStatus("Note: only the GM can see Smoke & Spectres walls; saving works best as GM.");
  await loadHosted();
  fillList();
});
