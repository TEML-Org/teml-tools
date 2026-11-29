// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Event Modeling board renderer for the model from teml-core.mjs (see the README).
// layout(M) places every sticky and has no DOM access, so it can be tested in Node.
// mountBoard(root, M, opts) draws into `root`, which must contain .scroller > .board,
// .detail, and optionally .zoom controls. <teml-board> (teml-board.js) wraps it.
// opts.changes, a diff() result from diff.mjs, marks the slices added or changed since a base
// version; the SVG export leaves the marks out. With opts.baseAfter the base is the later version,
// the diff runs from this one to it, and the slices it changes or removes are marked.
// Wireframes (spec §10.2, §12.5, §12.6, C.4): a screen sticky shows its wireframe as a thumbnail,
// unless opts.thumbs is false; the details show it large, and it opens full size (.wfv dialog, or v).
// opts.asset(key) turns a relative path into a URL to load (a string, a promise of one, or null when
// it can't be loaded); key is the path relative to the root file's folder (assetKey). URLs load as they are.
const NOTE_W = 140, NOTE_H = 54, GAP = 12, PAD = 16, LABEL_W = 136, SUB_GAP = 40, HEAD_H = 64, THUMB_H = 84;
const COL_W = NOTE_W * 2 + SUB_GAP + 44;
// Slice metadata (§12.7) sits under each heading, one row per entry; the headings grow to the longest.
const META_ROW = 16;
const headHeight = M => { const rows = Math.max(0, ...M.slices.map(s => s.meta?.length ?? 0)); return HEAD_H + (rows ? rows * META_ROW + 8 : 0); };
const isLink = v => /^https?:\/\//.test(v);
// A link shows without its scheme, to fit the column.
const shortLink = v => (isLink(v) ? v.replace(/^https?:\/\//, "").replace(/\/$/, "") : v);
const metaValue = v => (isLink(v) ? `<a href="${esc(v)}" target="_blank" rel="noopener">${esc(shortLink(v))}</a>` : esc(v));
const TYPE_NAMES = { g: "unique identifier", s: "text", int: "whole number", dec: "decimal", bool: "true / false",
  date: "calendar date", dt: "date and time", any: "unspecified" };
const GEAR = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M9.4 1l.4 1.9c.4.1.8.3 1.1.5l1.7-1 1.4 1.4-1 1.7c.2.3.4.7.5 1.1l1.9.4v2l-1.9.4c-.1.4-.3.8-.5 1.1l1 1.7-1.4 1.4-1.7-1c-.3.2-.7.4-1.1.5L9.4 15h-2l-.4-1.9c-.4-.1-.8-.3-1.1-.5l-1.7 1-1.4-1.4 1-1.7c-.2-.3-.4-.7-.5-1.1L1.6 9V7l1.9-.4c.1-.4.3-.8.5-1.1l-1-1.7 1.4-1.4 1.7 1c.3-.2.7-.4 1.1-.5L7.6 1h1.8zM8.5 5.5a2.5 2.5 0 100 5 2.5 2.5 0 000-5z"/></svg>';
const PLUG = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M5 1h1.5v3.5h3V1H11v3.5h1.5V8a4.5 4.5 0 01-3.75 4.44V15h-1.5v-2.56A4.5 4.5 0 013.5 8V4.5H5V1z"/></svg>';
// A checklist: a read model that an automation works from (its to-do list).
const CHECKS = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.3 3.2l1-1 1.2 1.2L5.9 1l1 1-3.4 3.4zM8 2.5h7v1.6H8zM1.3 8.7l1-1 1.2 1.2 2.4-2.4 1 1-3.4 3.4zM8 8h7v1.6H8zM1.5 12.5h4v3h-4zM8 13.4h7V15H8z"/></svg>';
const KIND = { screen: "Screen", automation: "Automation", system: "API call", cmd: "Command", view: "Read model", todo: "To-do list", evt: "Event" };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const spaced = n => String(n).replace(/([a-z])([A-Z])/g, "$1 $2");
const kindName = k => KIND[k] ?? spaced(k);
// A picture of a mockup, a camera-less frame: the mark for a screen with a wireframe.
const PICTURE = '<svg width="11" height="11" viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M1.5 2.5h13v11h-13zM3 4v6.6l3-3 2.5 2.5L10 8.6l3 3V4zm8 1.2a1.3 1.3 0 110 2.6 1.3 1.3 0 010-2.6z"/></svg>';
let uid = 0;

// ---- wireframes ----
// The wireframe a screen shows in a slice: the slice's own (§12.5, §12.6), else the screen's (§10.2),
// as { path, file }, file being the part it is written in (null for the root file), or null.
export function wireframeOf(M, s, ref) {
  if (ref?.kind !== "screen") return null;
  if (ref.wireframe) return { path: ref.wireframe, file: s.file ?? null, own: true };
  const d = M.screens.find(x => x.name === ref.name);
  return d?.wireframe ? { path: d.wireframe, file: d.file ?? null, own: false } : null;
}
const hasScheme = p => /^[a-z][a-z0-9+.-]*:/i.test(p);
// Shown as a picture: an image file, by its extension, or a data: image. Anything else is a link.
export const isImage = p => /^data:image\//i.test(p) || /\.(png|jpe?g|gif|svg|webp|avif)$/i.test(p.split(/[?#]/)[0]);
// A relative path as a path from the root file's folder, so a page can find the file; null for a URL.
// It starts with ../ when it leads out of that folder.
export function assetKey(path, file) {
  if (hasScheme(path) || path.startsWith("/")) return null;
  const root = "https://x/0/1/2/3/4/5/6/7/8/9/", at = new URL(path, new URL(file ?? "", root)).pathname.split("/").slice(1);
  const dirs = root.split("/").slice(3, -1);
  let same = 0;
  while (same < dirs.length && same < at.length - 1 && at[same] === dirs[same]) same++;
  return decodeURIComponent("../".repeat(dirs.length - same) + at.slice(same).join("/"));
}

export function facts(M) {
  const changes = M.slices.filter(s => s.kind === "change");
  const n = [
    [changes.length, "change slices"], [M.slices.length - changes.length, "view slices"],
    [changes.reduce((a, s) => a + s.events.length, 0), "events"], [M.actors.length, "actors"], [M.systems.length, "external systems"],
    [M.aggs.length, "aggregates"], [M.views.length, "read models"], [M.automations.length, "automations"],
    [M.slices.reduce((a, s) => a + s.specs.length, 0), "specs"]];
  return n.filter(([c]) => c > 0).map(([c, l]) => `<span><b>${c}</b> ${l}</span>`).join("");
}

// Read models an automation works from: its to-do lists (§12.6). They get their own sticky.
export const todoViews = M => new Set(M.slices.filter(s => s.kind === "view" && s.readBy.some(r => r.kind === "automation")).map(s => s.view));
const noteKind = n => (n.todo ? "todo" : n.kind);

// Slices matching a search, best first: names that start with it, then names that contain it,
// then slices with a command, event, read model, screen or automation that does, or a meta value
// (an epic, a story number). Case and spaces are ignored, so "book room" finds BookRoom. Each match:
// { index, name, via } (via: the element's kind and name, or the meta key and value, it matched through).
// The user story from the word where the match starts, cut at a word to about 48 characters.
function storyExcerpt(text, q, norm) {
  if (!text || !norm(text).includes(q)) return null;
  const words = text.trim().split(/\s+/);
  let i = words.length - 1;
  while (i > 0 && !norm(words.slice(i).join("")).includes(q)) i--;
  let out = words[i], j = i + 1;
  while (j < words.length && out.length + words[j].length < 48) out += " " + words[j++];
  return `“${i ? "…" : ""}${out}${j < words.length ? "…" : ""}”`;
}

export function findSlices(M, query, limit = 8) {
  const norm = s => String(s).toLowerCase().replace(/[\s_-]+/g, "");
  const q = norm(query);
  if (!q) return [];
  const parts = s => [...(s.kind === "view"
    ? [["Read model", s.view], ...s.readBy.map(r => [kindName(r.kind), r.name])]
    : [["Command", s.command.name], ...s.events.map(e => ["Event", e.name]), ...s.views.map(v => ["Read model", v.name]),
      ...s.triggers.map(t => [kindName(t.kind), t.name])]).map(([k, n]) => [k, n, spaced(n)]),
    ...(s.meta ?? []).map(m => [m.key, m.value, m.value])];
  const scored = M.slices.map((s, index) => {
    const n = norm(s.name);
    if (n.startsWith(q)) return { index, name: s.name, rank: 0 };
    if (n.includes(q)) return { index, name: s.name, rank: 1 };
    const hit = parts(s).find(([, name]) => norm(name).includes(q));
    if (hit) return { index, name: s.name, rank: 2, via: `${hit[0]} ${hit[2]}` };
    const story = storyExcerpt(s.userStory, q, norm);
    return story && { index, name: s.name, rank: 3, via: `User story ${story}` };
  }).filter(Boolean);
  return scored.sort((a, b) => a.rank - b.rank || a.index - b.index).slice(0, limit).map(({ rank, ...m }) => m);
}

// Marks a page puts on the board (<teml-board>'s marks): each { slice, name?, element?, count?, label?, tone?, say? }
// goes on a slice's heading, or on one of its stickies, chosen by element ("cmd", "evt:0", …) or by the
// sticky's name. Returns { id, count, label, tone, say } by board id ("slice:2", "2:evt:0"), for the slices
// drawn; a mark whose slice or sticky isn't on the board is left out.
export function markTargets(M, marks) {
  const notes = layout(M).notes, out = [];
  for (const m of marks ?? []) {
    const i = M.slices.findIndex(s => s.name === m.slice);
    if (i < 0) continue;
    const el = m.element ?? (m.name == null ? "slice" : notes.find(n => n.slice === i && n.name === m.name)?.id.slice(String(i).length + 1));
    if (!el) continue;
    const id = el === "slice" ? `slice:${i}` : `${i}:${el}`;
    if (el !== "slice" && !notes.some(n => n.id === id)) continue;
    out.push({ id, count: m.count ?? 0, label: el === "slice" ? m.label ?? "" : "", tone: m.tone ?? "", say: m.say ?? "" });
  }
  return out;
}

// Notes and slices are identified by slice index, so names repeated across slices stay distinct.
// opts.thumbs: screens with an image wireframe grow to show it, and so does their lane's row.
export function layout(M, { thumbs = false } = {}) {
  const screenActor = new Map(M.screens.map(s => [s.name, s.actor]));
  const actorLane = name => (screenActor.get(name) ? "actor:" + screenActor.get(name) : "screens");
  const triggerLane = t => (t.kind === "automation" ? "automation" : t.kind === "system" ? "sys:" + t.name : actorLane(t.name));
  const todos = todoViews(M);

  // ---- placement: every note gets a lane and a sub-column, then stacks ----
  const notes = [], edges = [];
  const cols = M.slices.map(() => new Map());
  const put = (n, lane, sub) => {
    const key = lane + "|" + sub, c = cols[n.slice];
    n.lane = lane; n.sub = sub; n.row = c.get(key) ?? 0; c.set(key, n.row + 1);
    if (n.kind === "screen") { n.wf = wireframeOf(M, M.slices[n.slice], n.ref); n.thumb = thumbs && !!n.wf && isImage(n.wf.path); }
    notes.push(n); return n;
  };
  M.slices.forEach((s, i) => {
    if (s.kind === "view") {
      const v = put({ id: `${i}:view`, kind: "view", name: s.view, slice: i, ref: { name: s.view, touched: [] }, todo: todos.has(s.view) }, "mid", 0);
      // Readers sit to the right of the read model: on the timeline the read model
      // must exist before a screen can show it, so information flows left to right.
      s.readBy.forEach((r, k) => edges.push({ a: v, b: put({ id: `${i}:read:${k}`, kind: r.kind, name: r.name, slice: i, ref: r }, triggerLane(r), 1), t: "read" }));
      return;
    }
    // Each trigger sits in its own lane above the command, all in the slice's column (§12.5).
    const trigs = s.triggers.map((t, k) => put({ id: k ? `${i}:trig:${k}` : `${i}:trig`, kind: t.kind, name: t.name, slice: i, ref: t }, triggerLane(t), 0));
    const cmd = put({ id: `${i}:cmd`, kind: "cmd", name: s.command.name, slice: i, inferred: s.command.inferred }, "mid", 0);
    trigs.forEach(t => edges.push({ a: t, b: cmd, t: "down" }));
    const evs = s.events.map((e, k) => put({ id: `${i}:evt:${k}`, kind: "evt", name: e.name, slice: i, ev: e }, s.agg ? "agg:" + s.agg : "noagg", 0));
    evs.forEach(e => edges.push({ a: cmd, b: e, t: "down" }));
    const vs = s.views.map((v, k) => put({ id: `${i}:view:${k}`, kind: "view", name: v.name, slice: i, ref: v, todo: todos.has(v.name) }, "mid", 1));
    evs.forEach(e => vs.forEach(v => edges.push({ a: e, b: v, t: "up" })));
  });

  // ---- lanes: declared ones in document order, then any a slice refers to without declaring ----
  const laneIds = new Set(notes.map(n => n.lane)); laneIds.add("mid");
  const lanes = [];
  const rowsOf = lid => Math.max(1, ...cols.flatMap(c => [...c].filter(([k]) => k.startsWith(lid + "|")).map(([, v]) => v)));
  // A lane's rows are as tall as its tallest sticky: a screen showing its wireframe is taller.
  const rowH = new Map();
  notes.forEach(n => { n.h = NOTE_H + (n.thumb ? THUMB_H : 0); rowH.set(n.lane, Math.max(rowH.get(n.lane) ?? NOTE_H, n.h)); });
  const addLane = (lid, label, sub, undeclared) => laneIds.has(lid) && lanes.push({ id: lid, label, sub, rows: rowsOf(lid), rowH: rowH.get(lid) ?? NOTE_H, undeclared });
  const group = (prefix, declared, sub, name = n => n) => {
    const known = new Set(declared.map(d => d.name));
    declared.forEach(d => addLane(prefix + d.name, name(d.name), sub));
    [...laneIds].filter(l => l.startsWith(prefix) && !known.has(l.slice(prefix.length)))
      .forEach(l => addLane(l, name(l.slice(prefix.length)), sub + " · not declared", true));
  };
  group("actor:", M.actors, "Actor", spaced);
  group("sys:", M.systems, "External system", spaced);
  addLane("screens", "Screens", M.actors.length ? "No actor" : "User interface");
  addLane("automation", "Automations", "No person involved");
  addLane("mid", "Commands & read models", "");
  group("agg:", M.aggs, "Events");
  addLane("noagg", "No aggregate", "Events");
  const headH = headHeight(M);
  let y = headH;
  for (const l of lanes) { l.y = y; l.h = l.rows * (l.rowH + GAP) - GAP + PAD * 2; y += l.h; }
  const W = LABEL_W + M.slices.length * COL_W + 16, H = y;
  const laneOf = new Map(lanes.map(l => [l.id, l]));
  notes.forEach(n => {
    const x0 = LABEL_W + n.slice * COL_W + 22, l = laneOf.get(n.lane);
    n.x = n.sub ? x0 + NOTE_W + SUB_GAP : x0;
    n.y = l.y + PAD + n.row * (l.rowH + GAP);
  });
  // Several triggers (§12.5): the lowest keeps the straight arrow down; each one above it goes
  // down the gap beside the column instead, so the triggers don't read as a chain.
  M.slices.forEach((s, i) => {
    const es = edges.filter(e => e.t === "down" && e.b.id === `${i}:cmd` && e.a.id.startsWith(`${i}:trig`)).sort((p, q) => q.a.y - p.a.y);
    es.slice(1).forEach((e, j) => { e.t = "side"; e.j = Math.min(j, 3); });
  });
  return { notes, edges, lanes, W, H, headH };
}

function path(e) {
  const a = e.a, b = e.b;
  if (e.t === "down") {
    const x1 = a.x + NOTE_W / 2, y1 = a.y + a.h, x2 = b.x + NOTE_W / 2, y2 = b.y - 3, d = Math.max(16, (y2 - y1) / 2);
    return `M${x1},${y1} C${x1},${y1 + d} ${x2},${y2 - d} ${x2},${y2}`;
  }
  if (e.t === "side") {
    // Out of the trigger's right side, down the gap, and into the command right of centre.
    const x1 = a.x + NOTE_W, y1 = a.y + a.h / 2, gx = a.x + NOTE_W + 10 + 8 * e.j, ex = Math.min(b.x + NOTE_W / 2 + 26 + 18 * e.j, b.x + NOTE_W - 12), y2 = b.y - 3;
    return `M${x1},${y1} H${gx - 6} Q${gx},${y1} ${gx},${y1 + 6} V${y2 - 24} C${gx},${y2 - 10} ${ex},${y2 - 16} ${ex},${y2}`;
  }
  // event -> read model, and read model -> reader: rightwards, then up into the target
  const x1 = a.x + NOTE_W, y1 = a.y + a.h / 2, x2 = b.x + NOTE_W / 2, y2 = b.y + b.h + 3;
  return `M${x1},${y1} C${x2},${y1} ${x2},${y1 + (y2 - y1) * 0.35} ${x2},${y2}`;
}

// A declined slice stays on the board, faded and grey, so the decision not to build it is
// visible. Grey keeps it apart from the stickies the board dims around a selection.
const FADE = 0.35;
const isDeclined = (M, n) => M.slices[n.slice]?.status === "Declined";

// ---- export: the board as one standalone SVG, for documents and slides ----
// Light colours (tokens.css), fixed so an export looks the same wherever it is opened.
// An SVG opened as an image can't load web fonts, so text falls back to the stacks below.
const EX = {
  board: "#ffffff", line: "#d4d9df", label: "#f0f3f6", laneAlt: "#f7f8f9", ink: "#1b2128", muted: "#5b6573", arrow: "#7a8491", noteInk: "#1b2027",
  cmd: "#86bdf2", evt: "#f7ab5e", view: "#93d494", todo: "#f6e48b", screen: "#ffffff", screenEdge: "#98a2ae", automation: "#d3cbf1", sys: "#dbe9ec", sysEdge: "#6f8e96", err: "#c8423b",
  sans: "'IBM Plex Sans', 'Helvetica Neue', Arial, sans-serif", cond: "'IBM Plex Sans Condensed', 'Arial Narrow', 'Helvetica Neue', Arial, sans-serif",
};
const iconPath = svg => svg.match(/ d="([^"]+)"/)[1];
// Text width without a DOM: a deliberately wide estimate, so wrapped names don't overflow in fallback fonts.
const textW = (s, size, em = 0.56) => String(s).length * size * em;
function wrap(text, width, size, lines = 2) {
  const out = [];
  let cur = "";
  for (const w of String(text).split(" ")) {
    const next = cur ? cur + " " + w : w;
    if (textW(next, size) <= width || !cur) cur = next; else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length <= lines) return out;
  const kept = out.slice(0, lines);
  let last = kept[lines - 1];
  while (last.length > 1 && textW(last + "…", size) > width) last = last.slice(0, -1);
  kept[lines - 1] = last + "…";
  return kept;
}

export function toSVG(M) {
  const { notes, edges, lanes, W, H, headH } = layout(M);
  const declined = n => isDeclined(M, n);
  const fill = { cmd: EX.cmd, evt: EX.evt, view: EX.view, todo: EX.todo, automation: EX.automation, screen: EX.screen, system: EX.sys };
  const todos = todoViews(M);
  const out = [];
  const t = (x, y, s, a = "") => out.push(`<text x="${x}" y="${y}"${a}>${esc(s)}</text>`);
  out.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${EX.sans}">`,
    `<title>${esc(M.metadata?.name ?? "Event model")}</title>`,
    `<defs><filter id="declined"><feColorMatrix type="saturate" values="0"/></filter><marker id="arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z" fill="${EX.arrow}"/></marker>`,
    `<pattern id="inferred" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="2" height="8" fill="#ffffff" fill-opacity="0.35"/></pattern></defs>`,
    `<rect width="${W}" height="${H}" fill="${EX.board}"/>`);
  // lanes, with their labels on the left
  lanes.forEach((l, i) => {
    if (i % 2) out.push(`<rect x="0" y="${l.y}" width="${W}" height="${l.h}" fill="${EX.laneAlt}"/>`);
    out.push(`<line x1="0" y1="${l.y + 0.5}" x2="${W}" y2="${l.y + 0.5}" stroke="${EX.line}"/>`,
      `<rect x="0" y="${l.y}" width="${LABEL_W}" height="${l.h}" fill="${EX.label}"/>`);
    const mid = l.y + l.h / 2, subLines = l.sub ? wrap(l.sub.toUpperCase(), LABEL_W - 28, 9.5, 2) : [];
    const labelLines = wrap(l.label, LABEL_W - 28, 13, 2), block = labelLines.length * 16 + subLines.length * 12;
    let y = mid - block / 2 + 12;
    labelLines.forEach(s => { t(14, y, s, ` font-family="${EX.cond}" font-size="13" font-weight="600" fill="${EX.ink}"`); y += 16; });
    subLines.forEach(s => { t(14, y - 2, s, ` font-size="9.5" letter-spacing="0.5" fill="${l.undeclared ? EX.err : EX.muted}"`); y += 12; });
  });
  out.push(`<line x1="${LABEL_W - 0.5}" y1="${headH}" x2="${LABEL_W - 0.5}" y2="${H}" stroke="${EX.line}"/>`);
  // slice columns: dividers and headings
  const marked = M.slices.some(s => s.existing);
  M.slices.forEach((s, i) => {
    const x = LABEL_W + i * COL_W;
    if (i > 0) out.push(`<line x1="${x}" y1="0" x2="${x}" y2="${H}" stroke="${EX.line}" stroke-dasharray="4 4"/>`);
    const hx = x + 22;
    const no = s.status === "Declined";
    t(hx, 28, wrap(spaced(s.name), COL_W - 44, 16, 1)[0], ` font-family="${EX.cond}" font-size="16" font-weight="700" fill="${no ? EX.muted : EX.ink}"${no ? ' text-decoration="line-through"' : ""}`);
    let mx = hx;
    const chip = (label, bg, fg, stroke, dash) => {
      const w = textW(label, 9, 0.72) + 12;
      out.push(`<rect x="${mx}" y="37" width="${w}" height="15" rx="${bg === EX.view ? 3 : 7.5}" fill="${bg}"${stroke ? ` stroke="${stroke}"${dash ? ' stroke-dasharray="3 2"' : ""}` : ""}/>`);
      t(mx + 6, 48, label, ` font-size="9" font-weight="600" letter-spacing="0.5" fill="${fg}"`);
      mx += w + 6;
    };
    if (s.kind === "view") todos.has(s.view) ? chip("TO-DO LIST", EX.todo, EX.noteInk) : chip("VIEW", EX.view, EX.noteInk);
    // Existing or new (§12.1), shown once the model marks any slice as existing.
    if (marked) s.existing ? chip("EXISTING", EX.label, EX.ink) : chip("NEW", "none", EX.ink, EX.line);
    if (s.status === "Completed") chip("COMPLETED", EX.ink, "#ffffff");
    else if (s.status === "InDev") chip("IN DEV", "none", EX.ink, EX.ink);
    else if (no) chip("DECLINED", EX.label, EX.muted);
    else if (s.status) chip(s.status.toUpperCase(), "none", EX.muted, EX.muted, true);
    const rest = s.specs.length ? `${s.specs.length} spec${s.specs.length > 1 ? "s" : ""}` : "";
    if (rest) t(mx, 48, rest, ` font-size="10.5" fill="${EX.muted}"`);
    const kw = Math.min(Math.max(0, ...s.meta.map(m => textW(m.key, 10, 0.6))) + 12, 110);
    s.meta.forEach((m, k) => {
      const y = HEAD_H + 6 + k * META_ROW;
      t(hx, y, wrap(m.key, kw - 10, 10, 1)[0], ` font-size="10" fill="${EX.muted}"`);
      t(hx + kw, y, wrap(shortLink(m.value), COL_W - 44 - kw, 11, 1)[0], ` font-size="11" fill="${EX.ink}"${isLink(m.value) ? ' text-decoration="underline"' : ""}`);
    });
  });
  // arrows under the stickies
  edges.forEach(e => out.push(`<path d="${path(e)}" fill="none" stroke="${EX.arrow}" stroke-width="1.4"${declined(e.a) ? ` opacity="${FADE}"` : ""} marker-end="url(#arrow)"/>`));
  // stickies
  notes.forEach(n => {
    const edge = n.kind === "screen" ? EX.screenEdge : n.kind === "system" ? EX.sysEdge : null;
    out.push(`<g${declined(n) ? ` opacity="${FADE}" filter="url(#declined)"` : ""}><rect x="${n.x}" y="${n.y}" width="${NOTE_W}" height="${NOTE_H}" rx="3" fill="${fill[noteKind(n)] ?? EX.screen}"${edge ? ` stroke="${edge}"` : ""}/>`);
    if (n.todo) out.push(`<rect x="${n.x}" y="${n.y}" width="4" height="${NOTE_H}" fill="${EX.view}"/>`);
    if (n.inferred) out.push(`<rect x="${n.x}" y="${n.y}" width="${NOTE_W}" height="${NOTE_H}" rx="3" fill="url(#inferred)"/>`);
    if (n.kind === "screen") out.push(`<rect x="${n.x + 8}" y="${n.y + 5}" width="${NOTE_W - 16}" height="3" rx="1.5" fill="${EX.screenEdge}" fill-opacity="0.35"/>`);
    const icon = n.kind === "automation" ? GEAR : n.kind === "system" ? PLUG : n.todo ? CHECKS : null;
    const kind = (n.inferred ? "Command · inferred" : kindName(noteKind(n))).toUpperCase();
    // Two lines at 13px; a longer name gets three at 12px before anything is cut.
    let size = 13, name = wrap(spaced(n.name), NOTE_W - 20, 13, 3);
    if (name.length > 2) { size = 12; name = wrap(spaced(n.name), NOTE_W - 20, 12, 3); }
    const step = size + 2;
    let y = n.y + (name.length > 2 ? 13 : name.length > 1 ? 18 : 23);
    if (icon) out.push(`<path d="${iconPath(icon)}" transform="translate(${n.x + 10},${y - 8}) scale(0.62)" fill="${EX.noteInk}" fill-opacity="0.7"/>`);
    t(n.x + (icon ? 22 : 10), y, kind, ` font-size="9" letter-spacing="0.5" fill="${EX.noteInk}" fill-opacity="0.7"`);
    y += step;
    name.forEach(s => { t(n.x + 10, y, s, ` font-family="${EX.cond}" font-size="${size}" font-weight="600" fill="${EX.noteInk}"`); y += step; });
    out.push(`</g>`);
  });
  out.push(`</svg>`);
  return out.join("\n");
}

export function mountBoard(root, M, opts = {}) {
  const id = ++uid, ac = new AbortController(), on = { signal: ac.signal };
  const board = root.querySelector(".board"), detail = root.querySelector(".detail");
  if (!M.slices.length) {
    board.style.width = board.style.height = "";
    board.innerHTML = `<p class="empty">${opts.empty ?? "This model has no slices yet. Add one under <code>slices:</code> to see the board."}</p>`;
    detail.innerHTML = "";
    return { select() {}, selectId: () => false, selectedId: () => null, erId: () => null, focus() {}, destroy: () => ac.abort(), width: 0, zoom: () => opts.zoom, selected: () => null, viewWireframe: () => false, wireframes: 0 };
  }
  const { notes, edges, lanes, W, H, headH } = layout(M, { thumbs: opts.thumbs !== false });
  const changes = M.slices.filter(s => s.kind === "change"), viewSlices = M.slices.filter(s => s.kind === "view");
  const screenActor = new Map(M.screens.map(s => [s.name, s.actor]));
  const sliceOf = s => M.slices.indexOf(s);
  const laneLabel = new Map(lanes.map(l => [l.id, l.label]));
  const todoNames = todoViews(M);

  // ---- render ----
  board.style.width = W + "px"; board.style.height = H + "px";
  // The slice headings sit in a strip that stays at the top while the board scrolls down.
  let html = "", head = `<div class="heads-corner" style="width:${LABEL_W}px"></div>`;
  lanes.forEach(l => {
    html += `<div class="lane${l.undeclared ? " undeclared" : ""}" style="top:${l.y}px;height:${l.h}px;width:${W}px"><div class="lane-label" style="width:${LABEL_W}px"><b>${esc(l.label)}</b>${l.sub ? `<small>${esc(l.sub)}</small>` : ""}</div></div>`;
  });
  // The slices drawn are this version's: with a later base (opts.baseAfter) the ones it adds aren't here.
  const changeOf = new Map((opts.changes?.slices ?? []).filter(c => c.change !== (opts.baseAfter ? "added" : "removed")).map(c => [c.name, c]));
  const CHIP = { added: "Added", changed: "Changed", removed: "Removed" };
  // Existing or new (§12.1), shown once the model marks any slice as existing.
  const marked = M.slices.some(s => s.existing);
  const origin = s => !marked ? "" : s.existing ? `<span class="chip existing">Existing</span>` : `<span class="chip new">New</span>`;
  M.slices.forEach((s, i) => {
    const x = LABEL_W + i * COL_W, ch = changeOf.get(s.name);
    if (i > 0) { html += `<div class="divider" style="left:${x}px;height:${H}px"></div>`; head += `<div class="divider" style="left:${x}px;height:${headH}px"></div>`; }
    if (ch) head += `<div class="col-bar ${ch.change}" style="left:${x + 1}px;width:${COL_W - 2}px"></div>`;
    const status = s.status === "InDev" ? "In dev" : s.status;
    const st = s.status ? `<span class="chip status ${["Completed", "InDev", "Declined"].includes(s.status) ? s.status : "other"}">${esc(status)}</span>` : "";
    const nSpecs = s.specs.length ? `${s.specs.length} spec${s.specs.length > 1 ? "s" : ""}` : "";
    const kind = s.kind !== "view" ? "" : todoNames.has(s.view) ? `<span class="viewtag todo">To-do list</span>` : `<span class="viewtag">View</span>`;
    const chg = ch ? `<span class="chip ${ch.change}">${CHIP[ch.change]}</span>` : "";
    const said = status => [`${s.kind === "view" ? "View slice" : "Slice"} ${spaced(s.name)}`, marked && (s.existing ? "existing" : "new"), ch && ch.change, status, nSpecs].filter(Boolean).join(", ");
    const label = said(status);
    if (s.meta.length) head += `<dl class="slice-meta" style="left:${x + 22}px;top:${HEAD_H - 2}px;width:${COL_W - 44}px">${s.meta.map(m => `<dt>${esc(m.key)}</dt><dd title="${esc(m.value)}">${metaValue(m.value)}</dd>`).join("")}</dl>`;
    head += `<button type="button" class="col-head${s.status === "Declined" ? " declined" : ""}" data-id="slice:${i}" tabindex="-1" aria-label="${esc(label)}"${status ? ` data-label-no-status="${esc(said(""))}"` : ""} style="left:${x + 18}px;width:${COL_W - 36}px;height:${HEAD_H}px"><span class="sn">${esc(spaced(s.name))}</span><span class="meta">${kind}${chg}${origin(s)}${st}${nSpecs ? `<span>${nSpecs}</span>` : ""}</span></button>`;
  });
  notes.forEach(n => {
    const k = n.kind === "automation" ? `${GEAR}${KIND.automation}` : n.kind === "system" ? `${PLUG}${KIND.system}` : n.todo ? `${CHECKS}${KIND.todo}` : n.inferred ? "Command · inferred"
      : n.wf && !n.thumb ? `${esc(kindName(n.kind))}${PICTURE}` : esc(kindName(n.kind));
    const label = `${n.inferred ? "Inferred command" : kindName(noteKind(n))} ${spaced(n.name)}${n.wf ? ", with a wireframe" : ""}, in ${laneLabel.get(n.lane)}, slice ${spaced(M.slices[n.slice].name)}`;
    const thumb = n.thumb ? `<span class="thumb" aria-hidden="true"><img alt="" loading="lazy" data-wf="${n.id}"></span>` : "";
    html += `<button type="button" class="note ${esc(noteKind(n))}${n.inferred ? " inferred" : ""}${n.thumb ? " has-thumb" : ""}${isDeclined(M, n) ? " declined" : ""}" data-id="${n.id}" data-slice="${n.slice}" tabindex="-1" aria-label="${esc(label)}" style="left:${n.x}px;top:${n.y}px;width:${NOTE_W}px;height:${n.h}px"><span class="k" aria-hidden="true">${k}</span><span class="nm" aria-hidden="true">${esc(spaced(n.name))}</span>${thumb}</button>`;
  });
  html += `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" aria-hidden="true"><defs>
    <marker id="arrow-${id}" class="m-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker>
    <marker id="arrowHot-${id}" class="m-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
    ${edges.map((e, i) => `<path class="edge${isDeclined(M, e.a) ? " declined" : ""}" data-e="${i}" d="${path(e)}" marker-end="url(#arrow-${id})"/>`).join("")}</svg>`;
  board.innerHTML = `<div class="heads" style="width:${W}px;height:${headH}px">${head}</div>` + html;

  // ---- wireframes: each loads once per board, by the URL opts.asset gives its path ----
  const wfNotes = notes.filter(n => n.wf), wfOf = new Map(wfNotes.map(n => [n.id, n]));
  const urls = new Map();
  const urlOf = wf => {
    const id = wf.path + "\n" + (wf.file ?? "");
    if (!urls.has(id)) {
      const key = assetKey(wf.path, wf.file);
      urls.set(id, Promise.resolve(key === null ? wf.path : opts.asset?.(key) ?? null).catch(() => null));
    }
    return urls.get(id);
  };
  // Fills each img[data-wf] under el; a wireframe that can't be loaded shows its path instead.
  const fill = el => el.querySelectorAll("img[data-wf]").forEach(img => {
    const n = wfOf.get(img.dataset.wf);
    if (!n) return;
    const missing = () => img.closest(".thumb, .wf")?.classList.add("missing");
    img.addEventListener("error", missing, { once: true, ...on });
    urlOf(n.wf).then(u => { if (ac.signal.aborted) return; if (u) img.src = u; else missing(); });
  });
  fill(board);

  // ---- zoom ----
  let zoom = 0.8;
  const zv = root.querySelector(".zoom output");
  const setZoom = z => { zoom = Math.min(1.5, Math.max(0.3, Math.round(z * 100) / 100)); board.style.zoom = zoom;
    // Keep a sticky (or scrolled-to) sticky clear of the frozen headings and lane labels.
    const sc = root.querySelector(".scroller");
    sc.style.scrollPaddingTop = headH * zoom + "px"; sc.style.scrollPaddingLeft = LABEL_W * zoom + "px";
    if (zv) zv.textContent = Math.round(zoom * 100) + "%"; };
  root.querySelector(".zoom-in")?.addEventListener("click", () => setZoom(zoom + 0.1), on);
  root.querySelector(".zoom-out")?.addEventListener("click", () => setZoom(zoom - 0.1), on);
  root.querySelector(".zoom-fit")?.addEventListener("click", () => setZoom((root.querySelector(".scroller").clientWidth - 2) / W), on);
  setZoom(opts.zoom ?? (window.innerWidth < 700 ? 0.6 : 0.8));

  // ---- details ----
  const viewDef = n => M.views.find(v => v.name === n)?.body;
  const automationDef = n => M.automations.find(v => v.name === n)?.body;
  const screenDef = n => M.screens.find(s => s.name === n);
  const systemDef = n => M.systems.find(s => s.name === n);
  // Object types from `types`, expanded inline so a view's rows are visible.
  const objType = n => { const b = M.types.find(t => t.name === n)?.body; return b && !b.enum ? b : null; };
  function propsHtml(p, touched, depth = 0) {
    if (!p) return `<p class="muted" style="margin:0">Not specified.</p>`;
    if (Array.isArray(p)) return `<ul class="props">${p.map(n => `<li>${esc(n)}</li>`).join("")}</ul>`;
    if (typeof p !== "object") return `<p style="margin:0">${esc(p)}</p>`;
    const t = new Set(touched ?? []);
    const line = (k, v) => {
      const mark = t.has(k) ? ` class="touched" title="Touched by this slice"` : "";
      if (typeof v === "string") {
        const base = v.replace(/(\[\])*\??$/, ""), sub = depth < 3 && objType(base);
        return `<li><span${mark}>${esc(k)}</span>: <span class="ty" title="${esc(TYPE_NAMES[base] ?? "named type")}">${esc(v)}</span>${sub ? propsHtml(sub, null, depth + 1) : ""}</li>`;
      }
      return `<li><span${mark}>${esc(k)}</span>:${propsHtml(v, null, depth + 1)}</li>`;
    };
    return `<ul class="props">${Object.entries(p).map(([k, v]) => line(k, v)).join("")}</ul>`;
  }
  const allEvents = new Set(changes.flatMap(s => s.events.map(e => e.name)));
  const allCmds = new Set(changes.map(s => s.command.name)), allViews = new Set(M.views.map(v => v.name));
  const val = v => Array.isArray(v) ? `[${v.map(val).join(", ")}]`
    : v && typeof v === "object" ? `{ ${Object.entries(v).map(([k, x]) => `${k}: ${val(x)}`).join(", ")} }` : String(v);
  function inst({ name: n, data }) {
    if (n === "error") return `<span class="inst err">error: <b>${esc(data)}</b></span>`;
    const cls = allEvents.has(n) ? "evt" : allCmds.has(n) ? "cmd" : allViews.has(n) ? "view" : "";
    return `<span class="inst ${cls}"><b>${esc(spaced(n))}</b>${data && typeof data === "object" ? " " + esc(val(data)) : ""}</span>`;
  }
  function specsHtml(s) {
    if (!s.specs.length) return `<p class="muted" style="margin:0">No specs for this slice.</p>`;
    return s.specs.map(sp => `<div class="spec"><b>${esc(sp.name)}</b><div class="gwt">
      <span>Given</span><div class="insts">${sp.given.length ? sp.given.map(inst).join("") : `<span class="inst none">nothing yet</span>`}</div>
      ${sp.when ? `<span>When</span><div class="insts">${inst(sp.when)}</div>` : ""}
      <span>Then</span><div class="insts">${sp.then.length ? sp.then.map(inst).join("") : `<span class="inst none">nothing happens</span>`}</div></div></div>`).join("");
  }
  const sel = (nid, label) => `<button type="button" class="link" data-go="${esc(nid)}">${esc(label)}</button>`;
  const slices = list => list.map(o => sel("slice:" + sliceOf(o), spaced(o.name))).join(", ") || "—";
  const who = name => (screenActor.get(name) ? ` <span class="muted">(${esc(spaced(screenActor.get(name)))})</span>` : "");
  const triggerText = (t, nid) => t.kind === "automation" ? `Automation ${sel(nid, spaced(t.name))}`
    : t.kind === "system" ? `External system ${sel(nid, spaced(t.name))} <span class="muted">(calls our API)</span>`
    : `Screen ${sel(nid, spaced(t.name))}${who(t.name)}`;
  function sliceSummary(s, withScreens = false) {
    const i = sliceOf(s);
    const head = `<h2><span class="kind slice">${s.kind === "view" ? "View slice" : "Slice"}</span>${esc(spaced(s.name))}${erBtn(erId("slice:" + i))}${insertBtns(s)}</h2>`;
    const ch = changeOf.get(s.name);
    const what = d => esc(d).replace(/`([^`]+)`/g, "<code>$1</code>");
    const changes = !ch ? "" : ch.change === "added" ? `<dt>Changes</dt><dd>Added in this version</dd>`
      : ch.change === "removed" ? `<dt>Changes</dt><dd>Removed in the later version</dd>`
      : `<dt>${opts.baseAfter ? "Changes in the later version" : "Changes"}</dt><dd><ul class="changes">${ch.details.map(d => `<li>${what(d)}</li>`).join("")}</ul></dd>`;
    const story = (s.userStory?.trim() ? `<div class="story"><h3>User story</h3><p>${esc(s.userStory.trim())}</p></div>` : "") + (withScreens ? sliceFigures(i) : "");
    const meta = changes + (marked ? `<dt>Existing</dt><dd>${s.existing ? "Yes, already built" : "No, new"}</dd>` : "") + `<dt>Status</dt><dd>${esc(s.status ?? "—")}</dd>${s.description ? `<dt>${s.status === "Declined" ? "Why declined" : "Description"}</dt><dd>${esc(s.description)}</dd>` : ""}${s.meta.map(m => `<dt>${esc(m.key)}</dt><dd>${metaValue(m.value)}</dd>`).join("")}`;
    if (s.kind === "view") return `<div class="panel">${head}${story}<dl class="kv">${meta}<dt>Read model</dt><dd>${sel(`${i}:view`, spaced(s.view))}</dd>
        <dt>Read by</dt><dd>${s.readBy.map((r, k) => triggerText(r, `${i}:read:${k}`)).join("<br>") || "—"}</dd></dl><div><h3>Specs</h3>${specsHtml(s)}</div></div>`;
    return `<div class="panel">${head}${story}<dl class="kv">${meta}
      <dt>Aggregate</dt><dd>${s.agg ? `<button type="button" class="link" data-er="agg:${esc(s.agg)}" title="ER diagram">${esc(s.agg)}</button>` : "—"}</dd><dt>Trigger${s.triggers.length > 1 ? "s" : ""}</dt><dd>${s.triggers.map((t, k) => triggerText(t, k ? `${i}:trig:${k}` : `${i}:trig`)).join("<br>") || '<span class="muted">Unspecified</span>'}</dd>
      <dt>Command</dt><dd>${sel(`${i}:cmd`, spaced(s.command.name))}${s.command.inferred ? ' <span class="muted">(inferred from the slice name)</span>' : ""}</dd>
      <dt>Event${s.events.length > 1 ? "s" : ""}</dt><dd>${s.events.map((e, k) => sel(`${i}:evt:${k}`, spaced(e.name))).join(", ") || "—"}</dd>
      <dt>Updates</dt><dd>${s.views.map((v, k) => sel(`${i}:view:${k}`, spaced(v.name))).join(", ") || "—"}</dd></dl>
      <div><h3>Specs</h3>${specsHtml(s)}</div></div>`;
  }
  function elementPanel(n) {
    const s = M.slices[n.slice];
    if (n.kind === "cmd") return `<div class="panel"><h2><span class="kind cmd">Command</span>${esc(spaced(n.name))}${erBtn(erId(n.id))}</h2>
      <dl class="kv"><dt>Aggregate</dt><dd>${s.agg ? `<button type="button" class="link" data-er="agg:${esc(s.agg)}" title="ER diagram">${esc(s.agg)}</button>` : "—"}</dd></dl><div><h3>Props</h3>${propsHtml(s.command.props)}</div></div>`;
    if (n.kind === "evt") return `<div class="panel"><h2><span class="kind evt">Event</span>${esc(spaced(n.name))}${erBtn(erId(n.id))}</h2>
      <dl class="kv"><dt>Aggregate</dt><dd>${s.agg ? `<button type="button" class="link" data-er="agg:${esc(s.agg)}" title="ER diagram">${esc(s.agg)}</button>` : "—"}</dd><dt>Updates</dt><dd>${s.views.map(v => esc(spaced(v.name))).join(", ") || "—"}</dd></dl>
      <div><h3>Props</h3>${propsHtml(n.ev.props)}</div></div>`;
    if (n.kind === "view") {
      const hl = n.ref.touched.length ? ` <span style="text-transform:none;letter-spacing:0;font-weight:400">· highlighted: touched in ${esc(spaced(s.name))}</span>` : "";
      const readers = n.todo ? M.automations.map(a => a.name).filter(a => viewSlices.some(o => o.view === n.name && o.readBy.some(r => r.kind === "automation" && r.name === a))) : [];
      return `<div class="panel"><h2>${n.todo ? `<span class="kind todo">To-do list</span>` : `<span class="kind view">Read model</span>`}${esc(spaced(n.name))}${erBtn(erId(n.id))}</h2>
      ${n.todo ? `<p style="margin:0">A read model that ${readers.length ? `the ${readers.map(a => esc(spaced(a))).join(" and ")} automation${readers.length > 1 ? "s work" : " works"}` : "an automation works"} from: each item on it is a job to do.</p>` : ""}
      <dl class="kv"><dt>Updated by</dt><dd>${slices(changes.filter(o => o.views.some(v => v.name === n.name)))}</dd>
      <dt>Read in</dt><dd>${slices(viewSlices.filter(o => o.view === n.name))}</dd></dl>
      <div><h3>Props${hl}</h3>${propsHtml(viewDef(n.name), n.ref.touched)}</div></div>`;
    }
    if (n.kind === "automation") {
      const d = automationDef(n.name) ?? {};
      const reads = viewSlices.filter(o => o.readBy.some(r => r.kind === "automation" && r.name === n.name)).map(o => o.view);
      const issues = changes.filter(o => o.triggers.some(t => t.kind === "automation" && t.name === n.name)).map(o => o.command.name);
      return `<div class="panel"><h2><span class="kind automation">Automation</span>${esc(spaced(n.name))}</h2>
      ${d.description ? `<p style="margin:0">${esc(d.description)}</p>` : ""}
      <dl class="kv">${d.schedule ? `<dt>Schedule</dt><dd>${esc(d.schedule)}</dd>` : ""}
      ${reads.length ? `<dt>Reads</dt><dd>${reads.map(v => esc(spaced(v))).join(", ")}</dd>` : ""}
      <dt>Issues</dt><dd>${issues.map(c => esc(spaced(c))).join(", ") || "—"}</dd></dl></div>`;
    }
    if (n.kind === "system") {
      const d = systemDef(n.name) ?? {};
      const issues = changes.filter(o => o.triggers.some(t => t.kind === "system" && t.name === n.name)).map(o => o.command.name);
      return `<div class="panel"><h2><span class="kind system">External system</span>${esc(spaced(n.name))}</h2>
      ${d.description ? `<p style="margin:0">${esc(d.description)}</p>` : ""}
      <dl class="kv"><dt>Calls our API to issue</dt><dd>${issues.map(c => esc(spaced(c))).join(", ") || "—"}</dd></dl>
      <p class="muted" style="margin:0">The system can't add events to our model. Its call issues our command, and the events that follow are ours.</p></div>`;
    }
    const d = screenDef(n.name) ?? {};
    const shows = viewSlices.filter(o => o.readBy.some(r => r.kind === "screen" && r.name === n.name)).map(o => o.view);
    return `<div class="panel"><h2><span class="kind screen">Screen</span>${esc(spaced(n.name))}</h2>
      ${d.description ? `<p style="margin:0">${esc(d.description)}</p>` : ""}
      ${figure(n)}
      <dl class="kv"><dt>Actor</dt><dd>${esc(d.actor ? spaced(d.actor) : "—")}</dd>
      <dt>Issues</dt><dd>${slices(changes.filter(o => o.triggers.some(t => t.kind === "screen" && t.name === n.name)))}</dd>
      <dt>Shows</dt><dd>${shows.map(v => esc(spaced(v))).join(", ") || "—"}</dd></dl></div>`;
  }
  // A screen's wireframe in its slice: the picture, which opens full size, or a link or path.
  function figure(n) {
    if (!n.wf) return "";
    const s = M.slices[n.slice], whose = n.wf.own ? `this slice's` : `the screen's own`;
    const cap = `<figcaption>Wireframe, ${whose} · <span class="path">${esc(n.wf.path)}</span></figcaption>`;
    if (!isImage(n.wf.path)) {
      const link = /^https?:\/\//i.test(n.wf.path) ? `<a href="${esc(n.wf.path)}" target="_blank" rel="noopener">${esc(shortLink(n.wf.path))}</a>` : `<span class="path">${esc(n.wf.path)}</span>`;
      return `<p class="wf-link">${PICTURE} Wireframe, ${whose}: ${link}</p>`;
    }
    return `<figure class="wf"><button type="button" class="wf-open" data-wf-open="${n.id}" aria-label="${esc(`Open the wireframe of ${spaced(n.name)} in ${spaced(s.name)} full size`)}" title="Full size (v)">
      <img alt="${esc(`Wireframe of ${spaced(n.name)} in ${spaced(s.name)}`)}" data-wf="${n.id}"><span class="none">Couldn't load this wireframe.</span></button>${cap}</figure>`;
  }
  // A slice's screens with a wireframe, for its summary.
  const sliceFigures = i => wfNotes.filter(n => n.slice === i).map(figure).join("");

  // The ER diagram's entity for a sticky or heading: a command, event or read model is itself; a
  // slice, screen, automation or system shows its slice's first event (a view slice, its read model).
  function erId(nid) {
    const isSlice = nid.startsWith("slice:"), n = isSlice ? null : notes.find(x => x.id === nid), s = M.slices[isSlice ? +nid.slice(6) : n?.slice];
    if (n && ["cmd", "evt", "view"].includes(n.kind)) return `${n.kind}:${n.name}`;
    return !s ? null : s.kind === "view" ? `view:${s.view}` : s.events[0] ? `evt:${s.events[0].name}` : `cmd:${s.command.name}`;
  }
  const erBtn = id => id ? `<button type="button" class="link er-open" data-er="${esc(id)}" title="ER diagram (e)">ER diagram</button>` : "";
  // Add slice before or after this one, when the page can (opts.onInsert, with { before } or { after }).
  const insertBtns = s => !opts.onInsert ? "" : `<span class="insert"><button type="button" class="link" data-insert="before" data-name="${esc(s.name)}" title="O">Add slice before</button> <button type="button" class="link" data-insert="after" data-name="${esc(s.name)}" title="o">Add slice after</button></span>`;

  let selected = 0, selectedId = null;
  // how: why a person selected it ("click", "link", "move", "jump"), passed to opts.onSelect; none
  // when a page selects it, so a page that follows the selection isn't told about its own.
  function select(nid, scroll, how) {
    const isSlice = nid.startsWith("slice:"), n = isSlice ? null : notes.find(x => x.id === nid);
    if (!isSlice && !n) return false;
    const i = isSlice ? +nid.slice(6) : n.slice, s = M.slices[i];
    if (!s) return false;
    selected = i; selectedId = nid;
    detail.innerHTML = isSlice ? sliceSummary(s, true) : elementPanel(n) + sliceSummary(s, n.kind !== "screen");
    fill(detail);
    detail.classList.toggle("single", isSlice);
    board.classList.add("focusing");
    const linked = new Set();
    board.querySelectorAll(".note").forEach(el => el.classList.remove("sel", "linked"));
    board.querySelectorAll(".col-head").forEach(el => el.classList.toggle("sel", el.dataset.id === "slice:" + i));
    board.querySelectorAll(".edge").forEach(el => {
      const e = edges[+el.dataset.e];
      const hot = isSlice ? e.a.slice === i && e.b.slice === i : e.a.id === nid || e.b.id === nid;
      el.classList.toggle("hot", hot);
      el.setAttribute("marker-end", `url(#${hot ? "arrowHot" : "arrow"}-${id})`);
      if (hot) { linked.add(e.a.id); linked.add(e.b.id); }
    });
    board.querySelectorAll("[data-id]").forEach(el => el.removeAttribute("aria-current"));
    board.querySelectorAll(".note").forEach(el => {
      if (el.dataset.id === nid) el.classList.add("sel");
      if (linked.has(el.dataset.id) || (isSlice && +el.dataset.slice === i)) el.classList.add("linked");
    });
    const target = board.querySelector(`[data-id="${CSS.escape(nid)}"]`);
    target?.setAttribute("aria-current", "true");
    rove(target);
    if (scroll) target?.scrollIntoView({ block: "nearest", inline: "center",
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    if (how) opts.onSelect?.(nid, how);
    return true;
  }
  // Safari and Firefox on a Mac don't focus a button that's clicked, so the keys would go nowhere.
  board.addEventListener("click", e => { const b = e.target.closest("[data-id]"); if (b) { select(b.dataset.id, false, "click"); b.focus({ preventScroll: true }); } }, on);
  detail.addEventListener("click", e => {
    const er = e.target.closest("[data-er]");
    if (er) return opts.onEr?.(er.dataset.er);
    const ins = e.target.closest("[data-insert]");
    if (ins) return opts.onInsert?.({ [ins.dataset.insert]: ins.dataset.name });
    const wf = e.target.closest("[data-wf-open]");
    if (wf) return viewWireframe(wf.dataset.wfOpen);
    const b = e.target.closest("[data-go]"); if (b) { select(b.dataset.go, true, "link"); focusItem(b.dataset.go); }
  }, on);

  // ---- keyboard: one tab stop for the board. Arrow keys, or h j k l as in Vim, move to the nearest
  // sticky or heading and select it; w and b go to the next and previous slice, gg (or Home) and
  // G (or End) to the first and last; i asks the page to edit the selection's text (opts.onSelect, "edit");
// v shows the selection's wireframe full size; o and O ask the page to add a slice after or before the
  // selection's slice (opts.onInsert);
  // e opens the ER diagram of the selection (opts.onEr, with the entity's id; see er.js). ----
  const items = () => [...board.querySelectorAll("[data-id]")];
  function rove(el) { if (!el) return; items().forEach(b => b.tabIndex = b === el ? 0 : -1); }
  function focusItem(nid) { const el = board.querySelector(`[data-id="${CSS.escape(nid)}"]`); if (el) { rove(el); el.focus({ preventScroll: true }); } }
  const center = el => ({ x: el.offsetLeft + el.offsetWidth / 2, y: el.offsetTop + el.offsetHeight / 2 });
  const DIRS = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowDown: [0, 1], ArrowUp: [0, -1], l: [1, 0], h: [-1, 0], j: [0, 1], k: [0, -1] };
  const headAt = i => board.querySelector(`[data-id="slice:${Math.min(M.slices.length - 1, Math.max(0, i))}"]`);
  let g = 0;
  board.addEventListener("keydown", e => {
    const cur = e.target.closest("[data-id]");
    const key = e.key;
    if (!cur || e.ctrlKey || e.metaKey || e.altKey) return;
    const i = cur.dataset.id.startsWith("slice:") ? +cur.dataset.id.slice(6) : +cur.dataset.slice;
    const gg = key === "g" && Date.now() - g < 800;
    g = key === "g" && !gg ? Date.now() : 0;
    let next = null, how = "move";
    if (key === "Home" || key === "End" || gg || key === "G") { next = headAt(key === "Home" || gg ? 0 : M.slices.length - 1); how = "jump"; }
    else if (key === "w" || key === "b") next = headAt(i + (key === "w" ? 1 : -1));
    else if (key === "i") { e.preventDefault(); return opts.onSelect?.(cur.dataset.id, "edit"); }
    else if (key === "e") { e.preventDefault(); return opts.onEr?.(erId(cur.dataset.id)); }
    else if ((key === "o" || key === "O") && opts.onInsert) { e.preventDefault(); return opts.onInsert({ [key === "o" ? "after" : "before"]: M.slices[i].name }); }
    else if (key === "v") { e.preventDefault(); return viewWireframe(wireframeFor(cur.dataset.id)); }
    else if (DIRS[key]) {
      const [dx, dy] = DIRS[key], c = center(cur);
      let best = Infinity;
      for (const el of items()) {
        if (el === cur) continue;
        const p = center(el), along = (p.x - c.x) * dx + (p.y - c.y) * dy, across = Math.abs((p.x - c.x) * dy) + Math.abs((p.y - c.y) * dx);
        if (along <= 1) continue;
        const score = along + across * 3;
        if (score < best) { best = score; next = el; }
      }
    } else return;
    e.preventDefault();
    if (next && next !== cur) { select(next.dataset.id, false, how); next.focus(); }
  }, on);

  // ---- full size: one wireframe at a time, in board order; the arrow keys step through them,
  // selecting each screen on the board. Needs the .wfv dialog (toolbar.html). ----
  const pictures = wfNotes.filter(n => isImage(n.wf.path));
  // The wireframe for a sticky or heading: the screen's own, or the slice's first screen with one.
  const wireframeFor = nid => (wfOf.has(nid) && isImage(wfOf.get(nid).wf.path) ? nid
    : pictures.find(n => n.slice === (nid.startsWith("slice:") ? +nid.slice(6) : notes.find(x => x.id === nid)?.slice))?.id ?? null);
  const dlg = root.querySelector(".wfv");
  let showing = -1;
  function viewWireframe(nid) {
    const at = pictures.findIndex(n => n.id === nid);
    if (!dlg || at < 0) return false;
    showing = at;
    const n = pictures[at], s = M.slices[n.slice];
    dlg.querySelector(".wfv-title").innerHTML = `<span class="kind screen">Screen</span>${esc(spaced(n.name))} <span class="muted">in ${esc(spaced(s.name))}</span>`;
    dlg.querySelector(".wfv-n").textContent = `${at + 1} of ${pictures.length}`;
    dlg.querySelector(".wfv-path").textContent = n.wf.path;
    const box = dlg.querySelector(".wfv-img");
    box.classList.remove("missing");
    box.innerHTML = `<img alt="${esc(`Wireframe of ${spaced(n.name)} in ${spaced(s.name)}`)}" data-wf="${n.id}"><span class="none">Couldn't load ${esc(n.wf.path)}.</span>`;
    fill(box);
    dlg.querySelector(".wfv-prev").disabled = at === 0;
    dlg.querySelector(".wfv-next").disabled = at === pictures.length - 1;
    if (!dlg.open) dlg.showModal();
    if (selectedId !== n.id) select(n.id, true, "link");
    return true;
  }
  if (dlg) {
    const step = d => { if (showing >= 0) viewWireframe(pictures[showing + d]?.id); };
    dlg.querySelector(".wfv-prev").addEventListener("click", () => step(-1), on);
    dlg.querySelector(".wfv-next").addEventListener("click", () => step(1), on);
    dlg.querySelector(".wfv-close").addEventListener("click", () => dlg.close(), on);
    dlg.addEventListener("keydown", e => { if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); step(e.key === "ArrowLeft" ? -1 : 1); } }, on);
    dlg.addEventListener("close", () => { showing = -1; focusItem(selectedId); }, on);
    // A click on the backdrop closes it.
    dlg.addEventListener("click", e => { if (e.target === dlg) dlg.close(); }, on);
  }

  const first = M.slices.findIndex(s => s.name === opts.select);
  select("slice:" + Math.max(0, first), false);
  // Bring a chosen slice into view by scrolling the board only, never the page.
  if (first > 0 && opts.reveal !== false) {
    const sc = root.querySelector(".scroller");
    sc.scrollLeft = (LABEL_W + (first + 0.5) * COL_W) * zoom - sc.clientWidth / 2;
  }
  return { select: (name, scroll = true, how) => { const i = M.slices.findIndex(s => s.name === name); if (i >= 0) select("slice:" + i, scroll, how); },
    // A sticky or heading by its id ("slice:3", "3:evt:0"), selected for a page: no onSelect.
    selectId: (nid, scroll = true, how) => select(nid, scroll, how), selectedId: () => selectedId, erId: () => selectedId && erId(selectedId), focus: () => selectedId && focusItem(selectedId),
    destroy: () => { ac.abort(); if (dlg?.open) dlg.close(); }, width: W, zoom: () => zoom, selected: () => M.slices[selected]?.name ?? null,
    // The wireframe of the selection, full size: false when it has none.
    viewWireframe: () => !!selectedId && viewWireframe(wireframeFor(selectedId)), wireframes: pictures.length };
}
