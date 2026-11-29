// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// The ER diagram: the data each aggregate, command, event, read model and named type carries, and
// how they connect. erModel(M), erFocus() and erLayout() have no DOM access, so they can be tested
// in Node; mountEr(root, M, opts) draws into the board's <dialog class="er"> (toolbar.html).
//
// Entities are named "<kind>:<name>" (kind agg, cmd, evt, view or type). Lines between them:
//   flow  aggregate handles command, command results in event, event updates read model;
//   type  a prop whose type is a named type (§6.4) points at it;
//   key   from the focus, to every entity with an identifier (type g) of the same name.
// The focus's related entities are the ones it has a line to, its aggregate's events (an event's
// aggregate), and the ones sharing an identifier with it. Props with the focus's name and type are marked.
const KINDS = ["agg", "cmd", "evt", "view", "type"];
export const ER_KIND = { agg: "Aggregate", cmd: "Command", evt: "Event", view: "Read model", type: "Type" };
const PRIM = new Set(["g", "s", "int", "dec", "bool", "date", "dt", "any"]);
const isMap = v => v !== null && typeof v === "object" && !Array.isArray(v);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const spaced = n => String(n).replace(/([a-z])([A-Z])/g, "$1 $2");

// A property map as rows; a nested object's props follow it, named "parent.child".
function rows(body, pre = "") {
  if (Array.isArray(body)) return body.map(n => ({ name: pre + n, type: null, base: null }));
  if (!isMap(body)) return [];
  return Object.entries(body).flatMap(([k, v]) => typeof v === "string"
    ? [{ name: pre + k, type: v, base: v.replace(/(\[\])*\??$/, ""), many: v.includes("[]") }]
    : isMap(v) ? [{ name: pre + k, type: "object", base: null }, ...rows(v, pre + k + ".")]
    : [{ name: pre + k, type: String(v), base: null }]);
}

export function erModel(M) {
  const ents = new Map(), edges = [], seen = new Set();
  const ent = (kind, name, at) => {
    const id = `${kind}:${name}`;
    let e = ents.get(id);
    if (!e) ents.set(id, e = { id, kind, name, props: [], defined: false, values: null, at: null, order: ents.size });
    if (at && !e.at) e.at = at;
    return e;
  };
  const define = (e, body) => {
    if (e.defined || body == null) return;
    e.defined = true;
    if (isMap(body) && Array.isArray(body.enum)) e.values = body.enum.map(String);
    else e.props = rows(body);
  };
  const link = (a, b, label, kind = "flow", aProp = null) => {
    const k = [a, b, label, aProp].join("|");
    if (!seen.has(k)) { seen.add(k); edges.push({ a, b, label, kind, aProp }); }
  };
  M.slices.forEach((s, index) => {
    if (s.kind === "view") return void ent("view", s.view, { index, element: "view" });
    const g = s.agg && ent("agg", s.agg, { index, element: "slice" });
    const c = ent("cmd", s.command.name, { index, element: "cmd" });
    define(c, s.command.props);
    if (g) link(g.id, c.id, "handles");
    s.events.forEach((ev, k) => {
      const e = ent("evt", ev.name, { index, element: `evt:${k}` });
      define(e, ev.props);
      link(c.id, e.id, "results in");
      s.views.forEach((v, j) => link(e.id, ent("view", v.name, { index, element: `view:${j}` }).id, v.touched.length ? `updates ${v.touched.join(", ")}` : "updates"));
    });
  });
  M.aggs.forEach(a => define(ent("agg", a.name), a.body));
  M.views.forEach(v => define(ent("view", v.name), v.body));
  // Named types, in the order props first use them; ones nothing uses come last.
  const types = new Map(M.types.map(t => [t.name, t.body]));
  for (let i = 0; i < ents.size; i++) {
    const e = [...ents.values()][i];
    for (const p of e.props) if (p.base && !PRIM.has(p.base) && types.has(p.base)) {
      const t = ent("type", p.base);
      define(t, types.get(p.base));
      link(e.id, t.id, p.many ? "list of" : "is a", "type", p.name);
    }
  }
  for (const [name, body] of types) define(ent("type", name), body);
  return { ents, edges };
}

export function erFocus(er, id) {
  const f = er.ents.get(id);
  if (!f) return null;
  const rel = new Map([[id, "focus"]]), add = (x, why) => { if (!rel.has(x)) rel.set(x, why); };
  for (const e of er.edges) { if (e.a === id) add(e.b, "linked"); if (e.b === id) add(e.a, "linked"); }
  // An aggregate's stream is the events its commands result in.
  const flow = (from, label) => er.edges.filter(e => e.a === from && e.label === label).map(e => e.b);
  if (f.kind === "agg") flow(id, "handles").forEach(c => flow(c, "results in").forEach(x => add(x, "linked")));
  if (f.kind === "evt") er.edges.filter(e => e.b === id && e.label === "results in")
    .forEach(c => er.edges.filter(e => e.b === c.a && e.label === "handles").forEach(g => add(g.a, "linked")));
  const keys = new Set(f.props.filter(p => p.base === "g").map(p => p.name)), shares = [];
  for (const e of er.ents.values()) {
    if (e.id === id) continue;
    for (const p of e.props) if (p.base === "g" && keys.has(p.name)) { shares.push({ a: id, b: e.id, label: p.name, kind: "key", aProp: p.name, bProp: p.name }); add(e.id, "key"); }
  }
  return { id, rel, shares, fields: new Set(f.props.filter(p => p.base).map(p => `${p.name}:${p.base}`)) };
}

export const ER = { W: 204, HEAD: 40, ROW: 22, PAD: 8, GAP_X: 76, GAP_Y: 22, MARGIN: 24 };
const height = e => ER.HEAD + Math.max(1, e.values?.length ?? e.props.length) * ER.ROW + ER.PAD;

// Boxes in columns by kind (aggregate, command, event, read model, type), each column in model order
// and centred on the tallest. Edges carry their end points. show: "linked" (the focus and what it has
// a line to), "keys" (also every entity sharing an identifier with it) or "whole" (every entity).
export function erLayout(er, focus, { show = "linked" } = {}) {
  const shown = [...er.ents.values()].filter(e => show === "whole" || (show === "keys" ? focus.rel.has(e.id) : focus.rel.get(e.id) && focus.rel.get(e.id) !== "key"));
  const cols = KINDS.map(k => shown.filter(e => e.kind === k).sort((a, b) => a.order - b.order)).filter(c => c.length);
  const colH = cols.map(c => c.reduce((h, e) => h + height(e), 0) + (c.length - 1) * ER.GAP_Y);
  const H = Math.max(...colH) + 2 * ER.MARGIN, boxes = new Map();
  cols.forEach((c, i) => {
    let y = ER.MARGIN + (H - 2 * ER.MARGIN - colH[i]) / 2;
    for (const e of c) { boxes.set(e.id, { ent: e, col: i, x: ER.MARGIN + i * (ER.W + ER.GAP_X), y, w: ER.W, h: height(e) }); y += height(e) + ER.GAP_Y; }
  });
  const rowY = (b, prop) => {
    const k = prop == null ? -1 : b.ent.props.findIndex(p => p.name === prop);
    return k < 0 ? b.y + ER.HEAD / 2 : b.y + ER.HEAD + k * ER.ROW + ER.ROW / 2;
  };
  const lines = [...er.edges, ...(focus?.shares ?? [])].filter(e => boxes.has(e.a) && boxes.has(e.b)).map(e => {
    const A = boxes.get(e.a), B = boxes.get(e.b), ya = rowY(A, e.aProp), yb = rowY(B, e.bProp);
    let d;
    if (A.col === B.col) { const x = A.x + A.w, out = x + 28 + Math.min(40, Math.abs(yb - ya) / 8); d = `M${x},${ya} C${out},${ya} ${out},${yb} ${x},${yb}`; }
    else {
      const [L, yl, R, yr] = A.col < B.col ? [A, ya, B, yb] : [B, yb, A, ya], x1 = L.x + L.w, x2 = R.x, m = (x2 - x1) / 2;
      d = `M${x1},${yl} C${x1 + m},${yl} ${x2 - m},${yr} ${x2},${yr}`;
    }
    return { ...e, d, hot: !!focus && (e.a === focus.id || e.b === focus.id) };
  });
  return { boxes: [...boxes.values()], lines, W: ER.MARGIN * 2 + cols.length * ER.W + (cols.length - 1) * ER.GAP_X + 40, H };
}

// Draws the ER diagram in root's dialog.er. opts.onShow(at) shows an entity on the board ({ index,
// element } from erModel); opts.onClose() runs when the dialog closes. Returns { open(id), current(), destroy() }.
export function mountEr(root, M, opts = {}) {
  const dlg = root.querySelector("dialog.er");
  if (!dlg) return { open: () => false, current: () => null, destroy() {} };
  const ac = new AbortController(), on = { signal: ac.signal }, q = s => dlg.querySelector(s);
  const er = erModel(M), canvas = q(".er-canvas"), back = q(".er-back"), toBoard = q(".er-board");
  const modes = [...dlg.querySelectorAll(".er-mode input")], mode = () => modes.find(m => m.checked)?.value ?? "linked";
  let history = [], cur = null;

  function draw(scroll) {
    const focus = erFocus(er, cur), { boxes, lines, W, H } = erLayout(er, focus, { show: mode() });
    const f = er.ents.get(cur);
    q(".er-title").innerHTML = `<span class="kind ${f.kind}">${ER_KIND[f.kind]}</span>${esc(spaced(f.name))}`;
    back.disabled = history.length < 2;
    const n = new Set(focus.shares.map(s => s.b)).size;
    q(".er-mode .keys-n").textContent = n ? `\u00a0(${n})` : "";
    toBoard.disabled = !f.at;
    const shared = new Set(focus.shares.map(s => `${s.b}|${s.bProp}`));
    const row = (e, p) => {
      const mark = e.id === cur ? (p.base === "g" && focus.shares.some(s => s.aProp === p.name) ? "key" : "")
        : shared.has(`${e.id}|${p.name}`) ? "key" : focus.fields.has(`${p.name}:${p.base}`) ? "shared" : "";
      return `<li${mark ? ` class="${mark}"` : ""} data-prop="${esc(p.name)}"><span class="pn">${esc(p.name)}</span><span class="ty">${esc(p.type ?? "")}</span></li>`;
    };
    const body = e => e.values ? e.values.map(v => `<li class="enum"><span class="pn">${esc(v)}</span></li>`).join("")
      : e.props.length ? e.props.map(p => row(e, p)).join("") : `<li class="none">${e.defined ? "No props" : "Props not specified"}</li>`;
    canvas.style.width = W + "px"; canvas.style.height = H + "px";
    canvas.innerHTML = boxes.map(({ ent: e, x, y, w, h }) => {
      const rel = focus.rel.get(e.id), cls = e.id === cur ? "focus" : rel ? "related" : "dim";
      const why = e.id === cur ? "" : rel === "key" ? `, shares ${focus.shares.filter(s => s.b === e.id).map(s => s.bProp).join(", ")}` : rel ? ", linked" : "";
      return `<div class="ent ${e.kind} ${cls}" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px">
        <button type="button" class="ent-head" data-ent="${esc(e.id)}" aria-label="${esc(`${ER_KIND[e.kind]} ${spaced(e.name)}${why}`)}"${e.id === cur ? ` aria-current="true"` : ""}><small>${e.values ? "Enum" : ER_KIND[e.kind]}</small><b>${esc(spaced(e.name))}</b></button>
        <ul>${body(e)}</ul></div>`;
    }).join("") + `<svg width="${W}" height="${H}" aria-hidden="true"><defs><marker id="er-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M0,0 L10,5 L0,10 z"/></marker></defs>
      ${lines.map(l => `<path class="${l.kind}${l.hot ? " hot" : ""}" d="${l.d}"${l.kind === "key" ? ` data-prop="${esc(l.aProp)}"` : ` marker-end="url(#er-arrow)"`}><title>${esc(l.label)}</title></path>`).join("")}</svg>`;
    if (scroll) {
      const b = boxes.find(b => b.ent.id === cur), sc = q(".er-scroll");
      sc.scrollLeft = b.x + b.w / 2 - sc.clientWidth / 2;
      sc.scrollTop = b.y + Math.min(b.h, sc.clientHeight) / 2 - sc.clientHeight / 2;
      canvas.querySelector(`[data-ent="${CSS.escape(cur)}"]`).focus({ preventScroll: true });
    }
  }
  function focusOn(id, push = true) {
    if (!er.ents.has(id)) return false;
    if (push && history.at(-1) !== id) history.push(id);
    cur = id;
    draw(true);
    return true;
  }

  canvas.addEventListener("click", e => { const b = e.target.closest("[data-ent]"); if (b) focusOn(b.dataset.ent); }, on);
  // Pointing at a prop marks it wherever it appears; an identifier also shows its lines from the focus.
  const hover = name => canvas.querySelectorAll("[data-prop]").forEach(el => el.classList.toggle("same", name != null && el.dataset.prop === name));
  canvas.addEventListener("pointerover", e => hover(e.target.closest("li[data-prop]")?.dataset.prop), on);
  canvas.addEventListener("pointerleave", () => hover(null), on);
  modes.forEach(m => m.addEventListener("change", () => draw(true), on));
  const goBack = () => { if (history.length > 1) { history.pop(); focusOn(history.at(-1), false); } };
  back.addEventListener("click", goBack, on);
  toBoard.addEventListener("click", () => { const at = er.ents.get(cur)?.at; if (at) { dlg.close(); opts.onShow?.(at); } }, on);
  q(".er-close").addEventListener("click", () => dlg.close(), on);
  dlg.addEventListener("keydown", e => {
    if (e.target.closest("input") || e.ctrlKey || e.metaKey) return;
    if (e.key === "Backspace" || (e.altKey && e.key === "ArrowLeft")) { e.preventDefault(); goBack(); }
    else if (!e.altKey && "lsw".includes(e.key) && e.key.length === 1) { e.preventDefault(); modes["lsw".indexOf(e.key)].click(); }
    else if (e.key === "Enter" && e.shiftKey) { e.preventDefault(); toBoard.click(); }
  }, on);
  dlg.addEventListener("close", () => opts.onClose?.(), on);
  return {
    open(id) { history = []; if (!focusOn(id)) return false; if (!dlg.open) dlg.showModal(); draw(true); return true; },
    // The focus while the dialog is open, so a redrawn board can open it again where it was.
    current: () => (dlg.open ? cur : null),
    destroy() { ac.abort(); },
  };
}
