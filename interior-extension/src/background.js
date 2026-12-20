import OBR, { buildShape } from "@owlbear-rodeo/sdk";
import { TOOL, MODE, KEY, getBuilding, buildItems, mapGeometry, rot, addInBatches, getLast, errText } from "./core.js";

// Runs all the time (background page). Provides the toolbar tool that shows a dimmed preview of the
// chosen building on the mouse and places it on click. Keys: Q/E turn 5 degrees (Shift: 1), Esc cancels.
const MOVE_TOOL = "rodeo.owlbear.tool/move";
const base = new URL("./", location.href);
let st = null; // active preview state
let busy = false;

const url = new URL("tool.svg", base).href;
const toolIcon = { icon: url, label: "Place interior", filter: { roles: ["GM"] } };
// a mode only belongs to (and is only shown for) the tool named in its filter
const modeIcon = { icon: url, label: "Place interior", filter: { activeTools: [TOOL], roles: ["GM"] } };

async function leave() { try { await OBR.tool.activateTool(MOVE_TOOL); } catch {} }

async function start(ctx) {
  let meta = ctx.metadata || {};
  if (!meta.building) { try { meta = (await OBR.tool.getMetadata(TOOL)) || {}; } catch {} }
  if (!meta.building) meta = getLast();
  const value = meta.building;
  if (!value) {
    await OBR.notification.show("Pick a building in the Interior Placer panel and press 'Place with mouse'.", "WARNING");
    return leave();
  }
  try {
    const { data, folder } = await getBuilding(value);
    const dpi = await OBR.scene.grid.getDpi();
    const instance = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    const { items, anchorId } = await buildItems(data, folder, { x: 0, y: 0 }, 0, dpi, instance, null, OBR.player.id);
    const anchor = items.find((i) => i.id === anchorId);
    if (!anchor) throw new Error("This building has no map image.");
    const geo = mapGeometry(anchor, dpi);
    // preview = the map image plus a grey veil with an outline on top of it
    const img = { ...anchor, id: crypto.randomUUID(), layer: "POPOVER", locked: false, disableHit: true, name: "preview", metadata: {} };
    const veil = buildShape().width(geo.w).height(geo.h).shapeType("RECTANGLE")
      .fillColor("#6b6f80").fillOpacity(0.5).strokeColor("#ffffff").strokeOpacity(0.9).strokeWidth(4)
      .layer("POPOVER").disableHit(true).name("preview").build();
    st = { data, folder, dpi, geo, instance, deg: 0, snap: meta.snap !== false, pointer: null, img, veilId: veil.id, ids: [img.id, veil.id] };
    await OBR.scene.local.addItems([img, veil]);
    OBR.notification.show("Move the mouse and click to place. Q/E turns, Esc cancels.", "DEFAULT");
  } catch (e) {
    st = null;
    await OBR.notification.show("Interior Placer: " + errText(e), "ERROR");
    leave();
  }
}

async function stop() {
  const ids = st?.ids; st = null;
  if (ids) try { await OBR.scene.local.deleteItems(ids); } catch {}
}

async function topLeft() {
  const c = st.geo.centre;
  const off = rot(c, st.deg);
  let T = { x: st.pointer.x - off.x, y: st.pointer.y - off.y };
  if (st.snap) T = await OBR.scene.grid.snapPosition(T, 1, true, false);
  return T;
}

async function refresh() {
  if (!st || !st.pointer) return;
  const s = st, T = await topLeft();
  const off = rot(s.geo.tl, s.deg);
  await OBR.scene.local.updateItems(s.ids, (drafts) => {
    for (const d of drafts) {
      d.rotation = s.deg;
      d.position = d.id === s.veilId ? { x: T.x + off.x, y: T.y + off.y } : T;
    }
  });
  s.T = T;
}

async function placeNow() {
  if (!st || !st.T || busy) return;
  busy = true;
  const s = st;
  try {
    const { items, anchorId, skipped } = await buildItems(s.data, s.folder, s.T, s.deg, s.dpi, s.instance, null, OBR.player.id);
    await addInBatches(OBR, items);
    OBR.notification.show(`Placed "${s.data.name}" (${items.length} items).` + (skipped.length ? ` Skipped ${skipped.length} that Owlbear does not allow extensions to create (${[...new Set(skipped)].join(", ")}).` : ""), skipped.length ? "WARNING" : "SUCCESS");
    try { await OBR.player.select([anchorId]); } catch {}
    await leave();
  } catch (e) { OBR.notification.show("Interior Placer (placing): " + errText(e), "ERROR"); }
  busy = false;
}

OBR.onReady(async () => {
  console.log("Interior Placer background started");
  await OBR.tool.create({ id: TOOL, icons: [toolIcon], defaultMode: MODE });
  await OBR.tool.createMode({
    id: MODE,
    icons: [modeIcon],
    cursors: [{ cursor: "crosshair" }],
    onActivate: (ctx) => start(ctx),
    onDeactivate: () => stop(),
    onToolMove: (ctx, e) => { if (st) { st.pointer = e.pointerPosition; refresh(); } },
    onToolClick: async (ctx, e) => { if (st) { st.pointer = e.pointerPosition; await refresh(); await placeNow(); } return false; },
    onKeyDown: (ctx, e) => {
      if (!st) return;
      if (e.code === "Escape" || e.key === "Escape") return leave();
      const k = (e.key || "").toLowerCase();
      const left = e.code === "KeyQ" || k === "q" || k === "[" || k === "," || e.code === "ArrowLeft";
      const right = e.code === "KeyE" || k === "e" || k === "]" || k === "." || e.code === "ArrowRight";
      if (!left && !right) return;
      const step = e.shiftKey ? 1 : 5;
      st.deg = (st.deg + (right ? step : -step) + 360) % 360;
      refresh();
    },
  });
});
