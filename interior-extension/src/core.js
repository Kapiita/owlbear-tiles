import { buildImage } from "@owlbear-rodeo/sdk";

export const KEY = "com.interiorplacer/placed"; // on every placed item: { building, instance }
export const EDIT_KEY = "com.interiorplacer/edit"; // on the map being edited: { slug }
export const TOOL = "com.interiorplacer/tool";
export const MODE = "com.interiorplacer/place";
export const FORMAT_1 = "interior-placer/1";
export const FORMAT = "interior-placer/2";
const LOCAL = "interiorPlacer.buildings"; // localStorage key for the browser library

// the building and snap setting chosen in the popover; shared with the background page (same origin)
const LAST = "interiorPlacer.last";
export const setLast = (building, snap) => localStorage.setItem(LAST, JSON.stringify({ building, snap }));
export const getLast = () => { try { return JSON.parse(localStorage.getItem(LAST)) || {}; } catch { return {}; } };

export const base = new URL("./", location.href);

export const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL)) || {}; } catch { return {}; } };
export const writeLocal = (lib) => localStorage.setItem(LOCAL, JSON.stringify(lib));

export async function loadHosted() {
  try { return (await (await fetch(new URL("buildings/index.json", base), { cache: "no-cache" })).json()).buildings || []; }
  catch { return []; }
}

// value is "local:<name>" or "hosted:<slug>"
export async function getBuilding(value) {
  let data, slug;
  if (value.startsWith("local:")) { data = readLocal()[value.slice(6)]; slug = data?.slug; }
  else {
    slug = value.slice(7);
    const res = await fetch(new URL(`buildings/${slug}/building.json`, base), { cache: "no-cache" });
    if (!res.ok) throw new Error(`buildings/${slug}/building.json not found (HTTP ${res.status}).`);
    data = await res.json();
  }
  if (!data) throw new Error("Building not found.");
  return { data, folder: slug ? new URL(`buildings/${slug}/`, base) : null, slug };
}

export const rot = (p, deg) => {
  const r = (deg * Math.PI) / 180, c = Math.cos(r), s = Math.sin(r);
  const r6 = (v) => Math.round(v * 1e6) / 1e6;
  return { x: r6(p.x * c - p.y * s), y: r6(p.x * s + p.y * c) };
};
const tf = (p, deg, k) => rot({ x: p.x * k, y: p.y * k }, deg);

const naturalSize = (url) => new Promise((res) => {
  const img = new Image();
  img.onload = () => res({ w: img.naturalWidth, h: img.naturalHeight });
  img.onerror = () => res(null);
  img.src = url;
});

// Builds the items of a building, ready for addItems, with the map's anchor point at T and everything turned by deg.
// Returns { items, anchorId }.
const UNSUPPORTED = new Set(["WALL", "LIGHT"]); // Owlbear does not let extensions create these
export async function buildItems(data, folder, T, deg, sceneDpi, instance, edit, userId) {
  const k = sceneDpi / (data.sourceDpi || sceneDpi);
  const mark = (o) => ({ ...(o.metadata || {}), [KEY]: { building: data.name, instance } });
  const newId = new Map((data.items || []).map((i) => [i.ref, crypto.randomUUID()]));
  const z = Date.now();
  const out = [];
  let anchorId = null;

  if (data.map) {
    if (!folder) throw new Error("This building has no hosted folder for its map image.");
    const m = data.map;
    const md = mark({});
    if (edit) md[EDIT_KEY] = { slug: edit };
    const a = buildImage({ url: new URL(m.file, folder).href, width: m.width, height: m.height, mime: m.mime || "image/png" },
      { dpi: m.dpi, offset: { x: 0, y: 0 } })
      .name(data.name).position(T).rotation(deg).layer("MAP").locked(true).metadata(md).build();
    anchorId = a.id;
    out.push(a);
  }

  const skipped = [];
  for (const [n, src] of (data.items || []).entries()) {
    if (UNSUPPORTED.has(src.type)) { skipped.push(src.type); continue; }
    const o = JSON.parse(JSON.stringify(src));
    // the save strips these, but Owlbear requires them on every item it is given
    o.createdUserId = userId; o.lastModifiedUserId = userId; o.lastModified = new Date().toISOString();
    const { ref, file } = o; delete o.ref; delete o.file;
    o.id = newId.get(ref);
    if (ref === data.anchorRef) anchorId = o.id;
    o.zIndex = z + n + 1;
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
    if (folder && file && o.type === "IMAGE") { // version 1 files: hosted map next to building.json
      const url = new URL(file, folder).href;
      const nat = await naturalSize(url);
      if (!nat) throw new Error(`Could not load ${url}.`);
      const f = nat.w / o.image.width;
      o.grid = { ...o.grid, dpi: o.grid.dpi * f, offset: { x: o.grid.offset.x * f, y: o.grid.offset.y * f } };
      o.image = { ...o.image, url, width: nat.w, height: nat.h, mime: file.endsWith(".png") ? "image/png" : o.image.mime };
    }
    o.metadata = mark(o);
    out.push(o);
  }
  out.sort((a, b) => (a.attachedTo ? 1 : 0) - (b.attachedTo ? 1 : 0)); // parents first
  return { items: out, anchorId, skipped };
}

// Size and position of the map image relative to its anchor point, in scene pixels (before turning).
export function mapGeometry(anchor, sceneDpi) {
  const w = (anchor.image.width / anchor.grid.dpi) * sceneDpi * anchor.scale.x;
  const h = (anchor.image.height / anchor.grid.dpi) * sceneDpi * anchor.scale.y;
  const s = w / anchor.image.width;
  const tl = { x: -anchor.grid.offset.x * s, y: -anchor.grid.offset.y * s };
  return { w, h, tl, centre: { x: tl.x + w / 2, y: tl.y + h / 2 } };
}

export async function addInBatches(OBR, items, onProgress, size = 50) {
  for (let i = 0; i < items.length; i += size) {
    await OBR.scene.items.addItems(items.slice(i, i + size));
    onProgress?.(Math.min(i + size, items.length), items.length);
  }
}

// Owlbear rejects with plain objects ({ error: { name, message } }), so show something readable.
export function errText(e) {
  if (!e) return "unknown error";
  if (typeof e === "string") return e;
  if (e.message) return e.message;
  if (e.error) return [e.error.name, e.error.message].filter(Boolean).join(": ") || JSON.stringify(e.error);
  try { return JSON.stringify(e); } catch { return String(e); }
}
