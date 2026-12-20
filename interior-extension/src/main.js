import OBR, { isImage } from "@owlbear-rodeo/sdk";
import { KEY, EDIT_KEY, TOOL, MODE, setLast, FORMAT, FORMAT_1, base, errText, readLocal, writeLocal, loadHosted, getBuilding, buildItems, addInBatches } from "./core.js";

// Interior Placer popover: Place (pick a building, then place it with the mouse tool),
// Edit (open a hosted map, set its scale, draw Smoke & Spectres walls) and Save.
// Items are copied as-is, including all metadata, so the Smoke & Spectres flags
// (com.battle-system.smoke/...) travel with the walls.

const SMOKE = "com.battle-system.smoke";
const TILE_KEY = "com.tileplacer/tile";
const SKIP_LAYERS = new Set(["GRID", "RULER", "FOG", "CONTROL", "POPOVER", "POST_PROCESS"]);
const STRIP = ["id", "lastModified", "lastModifiedUserId", "createdUserId"];

const $ = (id) => document.getElementById(id);
const setStatus = (s) => ($("status").textContent = s);
let hosted = [];
let lastExport = null;

// ---------- library ----------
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
  if (!sel.options.length) sel.appendChild(new Option("(no buildings yet)", ""));
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  $("delLocal").disabled = !sel.value.startsWith("local:");
  const ed = $("editBuilding");
  ed.innerHTML = "";
  for (const b of hosted) ed.appendChild(new Option(b.name, b.slug));
  if (!hosted.length) ed.appendChild(new Option("(no hosted maps yet, run prep_interior.py)", ""));
}

// ---------- geometry ----------
const isSmoke = (item) => Object.keys(item.metadata || {}).some((k) => k.startsWith(SMOKE));
function worldPoints(item) {
  const p = item.position;
  if (Array.isArray(item.points)) return item.points.map((q) => ({ x: p.x + q.x * item.scale.x, y: p.y + q.y * item.scale.y }));
  if (item.startPosition) return [item.startPosition, item.endPosition].map((q) => ({ x: p.x + q.x, y: p.y + q.y }));
  return [p];
}
const inBox = (p, b, pad) => p.x >= b.min.x - pad && p.x <= b.max.x + pad && p.y >= b.min.y - pad && p.y <= b.max.y + pad;
function inside(item, box, pad) {
  const pts = worldPoints(item);
  return pts.filter((q) => inBox(q, box, pad)).length * 2 >= pts.length;
}

// ---------- save ----------
async function collect() {
  const selIds = (await OBR.player.getSelection()) || [];
  const selected = selIds.length ? await OBR.scene.items.getItems(selIds) : [];
  const size = (i) => (i.image.width / i.grid.dpi) * (i.image.height / i.grid.dpi) * Math.abs(i.scale.x * i.scale.y);
  const images = selected.filter(isImage);
  let anchor = images.filter((i) => i.layer === "MAP").sort((a, b) => size(b) - size(a))[0] || images.sort((a, b) => size(b) - size(a))[0];
  const edit = !anchor ? (await OBR.scene.items.getItems((i) => i.metadata?.[EDIT_KEY]))[0] : anchor.metadata?.[EDIT_KEY] ? anchor : null;
  if (!anchor && edit) anchor = edit;
  if (!anchor) throw new Error("Select the interior's map image first (or open a map on the Edit tab).");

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
    if (kind !== "walls" && i.layer === "POINTER") return false;
    if (!want[kind]) return false;
    counts[kind]++;
    return true;
  });
  return { anchor, hostedEdit: anchor.metadata?.[EDIT_KEY], picked, counts, dpi };
}

function serialize(name, { anchor, hostedEdit, picked, dpi }) {
  const ids = new Set(picked.map((i) => i.id));
  const ordered = [...picked].sort((a, b) => (a.layer === b.layer ? a.zIndex - b.zIndex : 0));
  const items = ordered.filter((i) => !(hostedEdit && i.id === anchor.id)).map((i) => {
    const o = JSON.parse(JSON.stringify(i));
    for (const k of STRIP) delete o[k];
    o.ref = i.id;
    if (o.attachedTo && !ids.has(o.attachedTo)) delete o.attachedTo;
    if (o.metadata) delete o.metadata[KEY];
    o.position = { x: i.position.x - anchor.position.x, y: i.position.y - anchor.position.y };
    delete o.zIndex;
    return o;
  });
  if (hostedEdit) {
    if (anchor.rotation % 360) throw new Error("The map is rotated. Set its rotation back to 0 before saving.");
    const file = decodeURIComponent(new URL(anchor.image.url).pathname.split("/").pop());
    return {
      format: FORMAT, name, slug: hostedEdit.slug, savedAt: new Date().toISOString(), sourceDpi: dpi,
      map: { file, width: anchor.image.width, height: anchor.image.height, mime: anchor.image.mime, dpi: anchor.grid.dpi / anchor.scale.x },
      items,
    };
  }
  const first = items.find((o) => o.ref === anchor.id);
  if (first) first.file = "map.png"; // version 1: used only when hosted next to building.json
  return { format: FORMAT_1, name, savedAt: new Date().toISOString(), sourceDpi: dpi, anchorRef: anchor.id, items };
}

async function buildExport() {
  const name = $("name").value.trim();
  if (!name) throw new Error("Give the building a name.");
  const c = await collect();
  lastExport = serialize(name, c);
  const { walls, props, tokens } = c.counts;
  const wallTypes = [...new Set(c.picked.filter(isSmoke).map((i) => i.type))].join(", ");
  return `"${name}": map image, ${walls} Smoke & Spectres items${wallTypes ? " (" + wallTypes + ")" : ""}, ${props} props/other, ${tokens} tokens.`;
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
  } catch (e) { setStatus("Error: " + errText(e)); }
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
    const where = lastExport.slug ? `docs/interiors/buildings/${lastExport.slug}/` : "its folder";
    setStatus(`Downloaded building.json for ${summary} Put it in ${where} and commit. If nothing downloaded, copy the text box below.`);
  } catch (e) { setStatus("Error: " + errText(e)); }
}

async function importFile(file) {
  try {
    const data = JSON.parse(await file.text());
    if (![FORMAT, FORMAT_1].includes(data.format) || !Array.isArray(data.items)) throw new Error("Not an Interior Placer building file.");
    const lib = readLocal(); lib[data.name] = data; writeLocal(lib);
    fillList(); $("building").value = "local:" + data.name;
    setStatus(`Imported "${data.name}" into this browser.`);
  } catch (e) { setStatus("Error: " + errText(e)); }
}

// ---------- place with the mouse tool ----------
async function placeWithMouse() {
  const value = $("building").value;
  if (!value) return setStatus("No building selected.");
  try {
    setLast(value, $("snap").checked);
    await OBR.tool.setMetadata(TOOL, { building: value, snap: $("snap").checked });
    await OBR.tool.activateTool(TOOL);
    await OBR.tool.activateMode(TOOL, MODE);
    await OBR.action.close();
  } catch (e) { setStatus("Error: " + errText(e)); }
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
  } catch (e) { setStatus("Error: " + errText(e)); }
}

function deleteLocal() {
  const v = $("building").value;
  if (!v.startsWith("local:")) return;
  const name = v.slice(6);
  if (!confirm(`Delete "${name}" from this browser's library?`)) return;
  const lib = readLocal(); delete lib[name]; writeLocal(lib); fillList();
  setStatus(`Deleted "${name}".`);
}

// ---------- edit ----------
const editAnchor = async () => (await OBR.scene.items.getItems((i) => i.metadata?.[EDIT_KEY]))[0];

async function showEdit() {
  const a = await editAnchor();
  if (!a) { $("editInfo").textContent = "No map open for editing in this scene."; return; }
  const sq = (a.image.width / a.grid.dpi) * a.scale.x;
  $("squares").value = +sq.toFixed(2);
  $("editInfo").textContent = `Editing "${a.name}": ${sq.toFixed(1)} x ${(a.image.height / a.grid.dpi * a.scale.y).toFixed(1)} squares.`;
}

async function openForEdit() {
  const slug = $("editBuilding").value;
  if (!slug) return setStatus("No hosted map selected.");
  try {
    if (await editAnchor()) return setStatus("A map is already open for editing. Remove it first (Place tab > Remove building).");
    const { data, folder } = await getBuilding("hosted:" + slug);
    const dpi = await OBR.scene.grid.getDpi();
    const vp = await OBR.viewport.getPosition(), sc = await OBR.viewport.getScale();
    const w = await OBR.viewport.getWidth(), h = await OBR.viewport.getHeight();
    let T = { x: (w / 2 - vp.x) / sc, y: (h / 2 - vp.y) / sc };
    T = await OBR.scene.grid.snapPosition(T, 1, true, false);
    const instance = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { items, skipped } = await buildItems(data, folder, T, 0, dpi, instance, slug, OBR.player.id);
    await addInBatches(OBR, items);
    $("name").value = data.name;
    await showEdit();
    setStatus(`Opened "${data.name}" (${items.length} items${skipped.length ? `, skipped ${skipped.length} of type ${[...new Set(skipped)].join("/")}` : ""}). Set the scale first, then draw walls with Smoke & Spectres, then use the Save tab.`);
  } catch (e) { setStatus("Error: " + errText(e)); }
}

async function applyScale() {
  try {
    const a = await editAnchor();
    if (!a) return setStatus("Open a map for editing first.");
    const sq = +$("squares").value;
    if (!(sq > 0)) return setStatus("Type how many squares wide the map is.");
    await OBR.scene.items.updateItems([a.id], (d) => { d[0].grid.dpi = (a.image.width * a.scale.x) / sq; });
    await showEdit();
    setStatus("Scale updated. Walls and props you already placed do not move with it, so set the scale before drawing them.");
  } catch (e) { setStatus("Error: " + errText(e)); }
}

function tabs() {
  for (const b of document.querySelectorAll(".tab")) b.onclick = () => {
    for (const x of document.querySelectorAll(".tab")) x.classList.toggle("on", x === b);
    for (const x of document.querySelectorAll(".pane")) x.hidden = x.id !== b.dataset.pane;
    if (b.dataset.pane === "editPane") showEdit();
  };
}

OBR.onReady(async () => {
  tabs();
  $("place").onclick = placeWithMouse;
  $("remove").onclick = removeInstance;
  $("delLocal").onclick = deleteLocal;
  $("building").onchange = () => { fillList(); setLast($("building").value, $("snap").checked); };
  $("snap").onchange = () => setLast($("building").value, $("snap").checked);
  $("saveLocal").onclick = saveLocal;
  $("download").onclick = download;
  $("openEdit").onclick = openForEdit;
  $("applyScale").onclick = applyScale;
  $("importBtn").onclick = () => $("importFile").click();
  $("importFile").onchange = (e) => e.target.files[0] && importFile(e.target.files[0]);
  $("copy").onclick = async () => {
    $("json").select();
    try { await navigator.clipboard.writeText($("json").value); setStatus("Copied."); }
    catch { document.execCommand("copy"); setStatus("Copied (if your browser allowed it)."); }
  };
  if ((await OBR.player.getRole()) !== "GM") setStatus("Note: only the GM can see Smoke & Spectres walls; use this as GM.");
  hosted = await loadHosted();
  fillList();
});
