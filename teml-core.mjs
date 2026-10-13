// TEML core for v-alpha-003: parses a document, checks it against the rules in
// spec §14, and returns the normalized model that boards and other tools draw from.
// No file or DOM access, so the same code runs in Node and in the browser.
//
//   parse(text, { parts }) -> { data, model, problems, lineAt, include }
//
// parts:    { path: text } for the files the root's include lists (spec §3.2). A listed
//           path that isn't in parts is reported as unreadable (E8).
// data:     the parsed YAML merged with its parts, or null when the YAML itself doesn't parse.
// model:    the normalized model (see README), or null when there is no usable document.
// problems: [{ level: "error" | "warning", code, where, message, line, col, file? }].
//           A sketch (no apiVersion) gets warnings where a compliant document gets errors.
//           file is the part's path, for a problem in a part.
// lineAt:   (path) -> { line, col, file? } for a path into data, such as ["slices", 2, "BookRoom", "agg"].
// include:  the part paths to load: parse once, read these files, then parse again with parts.
//
//   mergedText(data) -> one TEML document for a model with parts, for links that carry one file.
import { parseDocument, LineCounter, stringify } from "yaml";

export const VERSIONS = ["teml.org/v-alpha-003"];
const PRIM = new Set(["g", "s", "int", "dec", "bool", "date", "dt", "any"]);
const LISTS = ["types", "actors", "screens", "systems", "automations", "aggs", "views", "slices"];
const CHANGE_KEYS = ["agg", "trigger", "command", "events", "views"];
const isMap = v => v !== null && typeof v === "object" && !Array.isArray(v);
// §12.8: endpoints match after trimming, collapsing spaces, upper-casing the method and making every {…} alike.
export const apiKey = e => String(e).trim().replace(/\s+/g, " ").replace(/^\S+/, m => m.toUpperCase()).replace(/\{[^}]*\}/g, "{}");
// Who can call our API (§12.8), as a trigger names them.
const CALLERS = { screen: "screens", automation: "automations", system: "systems" };
// A named list item is a single-key mapping, or (in a sketch) a bare name.
const entry = o => (typeof o === "string" ? [o, null] : isMap(o) && Object.keys(o).length === 1 ? Object.entries(o)[0] : null);
const propKeys = n => (isMap(n) ? Object.keys(n) : null);

// A path segment is a key, a list index, or a named list item { i, name, bare }.
// Named items show as their name ("slices.BookRoom.agg") and locate as index + key;
// a path that ends at a named item locates the item itself, so the line is the name's.
const show = path => path.map((s, k) => (typeof s === "number" ? `[${s}]` : (k ? "." : "") + (isMap(s) ? s.name : s))).join("");
const yamlPath = path => path.flatMap((s, k) => (isMap(s) ? (s.bare || k === path.length - 1 ? [s.i] : [s.i, s.name]) : [s]));

// One file's YAML, with a lineAt for raw YAML paths into it, and its first YAML error, if any.
function load(text, file) {
  const lc = new LineCounter();
  const doc = parseDocument(text, { lineCounter: lc });
  const at = p => {
    for (let n = p.length; n > 0; n--) {
      const node = doc.getIn(p.slice(0, n), true);
      if (node?.range) return { ...lc.linePos(node.range[0]), ...(file && { file }) };
    }
    return { ...(doc.contents?.range ? lc.linePos(doc.contents.range[0]) : { line: 1, col: 1 }), ...(file && { file }) };
  };
  // Where a path's text starts and the line it ends on: { line, col, end, file? }, or null when the
  // path isn't written. A path that ends at a key starts at the key, so "command:" is the command's.
  const span = p => {
    const node = doc.getIn(p, true), last = p.at(-1);
    if (!node?.range) return null;
    const pair = typeof last === "string" && doc.getIn(p.slice(0, -1), true)?.items?.find(it => it.key?.value === last);
    const start = pair?.key?.range?.[0] ?? node.range[0], from = lc.linePos(start);
    return { line: from.line, col: from.col, end: lc.linePos(Math.max(start, node.range[1] - 1)).line, ...(file && { file }) };
  };
  // Only the first: the YAML errors after it usually follow from it, often one per line.
  const e = doc.errors[0];
  const yamlError = e && { level: "error", code: "YAML", where: "", message: e.message.split("\n")[0].replace(/ at line \d+, column \d+:$/, ""), ...(e.linePos?.[0] ?? { line: 1, col: 1 }), ...(file && { file }) };
  return { doc, at, span, yamlError };
}

// A part path is relative to the root's folder, with / between folders, and stays inside it (§3.2).
const partPathOk = p => typeof p === "string" && p !== "" && !p.startsWith("/") && !/[:\\]/.test(p) && !p.split("/").includes("..");

export function parse(text, { parts = {} } = {}) {
  const root = load(text, null);
  // Where each merged list item came from: its file and its index there.
  const origin = Object.fromEntries(LISTS.map(k => [k, []]));
  const locate = how => path => {
    const p = yamlPath(path), o = LISTS.includes(p[0]) && typeof p[1] === "number" && origin[p[0]][p[1]];
    return o ? o.src[how]([p[0], o.i, ...p.slice(2)]) : root[how](p);
  };
  const lineAt = locate("at"), spanAt = locate("span");
  const problems = [];
  const none = { elements: () => [], elementAt: () => null };
  if (root.yamlError) return { data: null, model: null, problems: [root.yamlError], lineAt, include: [], ...none };
  const data = root.doc.toJS() ?? {};
  if (!isMap(data)) {
    problems.push({ level: "error", code: "E1", where: "", message: "a TEML document is a mapping of sections", ...lineAt([]) });
    return { data, model: null, problems, lineAt, include: [], ...none };
  }
  const report = (level, code, path, message) => problems.push({ level, code, where: show(path), message, ...lineAt(path) });
  for (const k of LISTS) if (Array.isArray(data[k])) data[k].forEach((_, i) => origin[k].push({ src: root, i }));
  const include = merge(data, parts, origin, report, problems);
  check(data, report);
  let els = null;
  const elements = () => (els ??= sourceElements(data, spanAt));
  // The innermost element written on a line of the root file, as { index, el }, or null.
  const elementAt = line => {
    let best = null;
    elements().forEach((list, index) => list.forEach(s => {
      if (s.file || line < s.line || line > s.end) return;
      if (!best || s.end - s.line < best.end - best.line || (s.end - s.line === best.end - best.line && s.line >= best.line)) best = { index, ...s };
    }));
    return best && { index: best.index, el: best.el };
  };
  return { data, model: toModel(data), problems, lineAt, include, elements, elementAt };
}

// Where each slice's elements are written, by the model's slice index: [{ el, line, col, end, file? }].
// el names what the board draws: "slice", then "trig", "api", "cmd", "evt:k" and "view:k" for a change slice,
// or "view" and "read:k" for a view slice, with k counted as the model counts them.
function sourceElements(data, spanAt) {
  const out = [], seq = v => (Array.isArray(v) ? v : []);
  seq(data.slices).forEach((item, i) => {
    const e = entry(item);
    if (!e) return;
    const [name, body] = e, at = ["slices", { i, name, bare: typeof item === "string" }], list = [];
    const add = (el, ...p) => { const s = spanAt([...at, ...p]); if (s) list.push({ el, ...s }); };
    // Named items, numbered as the model numbers them: malformed ones are skipped there too.
    const named = (key, el) => { let k = 0; seq(body[key]).forEach((it, j) => { const n = entry(it); if (n) add(`${el}:${k++}`, key, { i: j, name: n[0], bare: typeof it === "string" }); }); };
    add("slice");
    if (isMap(body) && "view" in body) {
      add("view", "view");
      let k = 0;
      seq(body.readBy).forEach((r, j) => { if (isMap(r) && Object.keys(r).length === 1) add(`read:${k++}`, "readBy", j); });
    } else if (isMap(body)) {
      add("trig", "trigger");
      add("api", "api");
      add("cmd", "command");
      named("events", "evt");
      named("views", "view");
    }
    out.push(list);
  });
  return out;
}

// Appends each part's sections to data, in include order (§3.2), and returns the paths to load.
function merge(data, parts, origin, report, problems) {
  if (data.include === undefined) return [];
  const level = data.apiVersion !== undefined ? "error" : "warning";
  if (!Array.isArray(data.include)) return report(level, "E8", ["include"], "must be a list of paths"), [];
  const include = [];
  data.include.forEach((p, j) => {
    if (!partPathOk(p)) return report(level, "E8", ["include", j], "must be a relative path inside this file's folder, not absolute, a URL or with ..");
    if (include.includes(p)) return report(level, "E8", ["include", j], `${p} is listed more than once`);
    include.push(p);
    if (typeof parts[p] !== "string") return report(level, "E8", ["include", j], `${p} cannot be read`);
    const src = load(parts[p], p);
    if (src.yamlError) return problems.push(src.yamlError);
    const part = src.doc.toJS() ?? {};
    if (!isMap(part)) return problems.push({ level, code: "E8", where: "", message: "a part is a mapping of sections", ...src.at([]) });
    for (const k of ["apiVersion", "metadata", "include"])
      if (k in part) problems.push({ level, code: "E8", where: k, message: "only the root file can have this", ...src.at([k]) });
    for (const k of LISTS) {
      if (part[k] === undefined) continue;
      if (!Array.isArray(part[k])) { problems.push({ level, code: "E5", where: k, message: "must be a list", ...src.at([k]) }); continue; }
      if (data[k] !== undefined && !Array.isArray(data[k])) continue;
      data[k] = [...(data[k] ?? []), ...part[k]];
      part[k].forEach((_, i) => origin[k].push({ src, i }));
    }
  });
  return include;
}

// ---- semantic checks (spec §14) ----
function check(js, report) {
  const compliant = js.apiVersion !== undefined;
  const err = (code, path, msg) => void report("error", code, path, msg);
  const warn = (code, path, msg) => void report("warning", code, path, msg);
  const E = compliant ? err : warn;
  const listAt = (v, path) => (v === undefined || Array.isArray(v) ? v ?? [] : (E("E5", path, "must be a list"), []));
  if (compliant && !VERSIONS.includes(js.apiVersion)) err("E1", ["apiVersion"], `unsupported apiVersion ${js.apiVersion}`);
  if (compliant && !js.metadata?.name) err("E1", ["metadata", "name"], "missing");

  // Named lists -> registries keyed by name (E2)
  const reg = Object.fromEntries(LISTS.map(k => [k, new Map()]));
  for (const kind of LISTS) listAt(js[kind], [kind]).forEach((item, i) => {
    const e = entry(item);
    if (!e) return E("E5", [kind, i], "expected a single-key mapping from a name to its body");
    const seg = { i, name: e[0], bare: typeof item === "string" };
    if (reg[kind].has(e[0])) E("E2", [kind, seg], `duplicate ${kind} name`);
    reg[kind].set(e[0], { body: e[1], seg });
  });
  const body = (kind, name) => reg[kind].get(name)?.body;
  const used = new Set();
  const resolve = (name, kind, path) => {
    if (typeof name !== "string") return E("E3", path, "a reference must be a name");
    if (!reg[kind].has(name)) return E("E3", path, `no ${kind} entry named ${name}`);
    used.add(`${kind}:${name}`); return name;
  };

  // E4: types
  const typeOk = (expr, path) => {
    const base = String(expr).replace(/(\[\])*\??$/, "");
    if (!PRIM.has(base) && !reg.types.has(base)) E("E4", path, `unknown type ${expr}`);
  };
  const checkProps = (node, path) => {
    if (node == null) return E("E4", path, "no props");
    if (Array.isArray(node)) return E("E4", path, "untyped props (sketch style)");
    if (!isMap(node)) return E("E4", path, "props must be a map");
    for (const [p, v] of Object.entries(node)) {
      const k = [...path, p];
      if (typeof v === "string") typeOk(v, k);
      else if (v == null) E("E4", k, "no type");
      else if (Array.isArray(v)) E("E4", k, "write a list type as T[]");
      else checkProps(v, k);
    }
  };
  for (const [n, { body: b, seg }] of reg.types) {
    if (PRIM.has(n)) E("E4", ["types", seg], "shadows a primitive");
    if (isMap(b) && "enum" in b) { if (Object.keys(b).length > 1) E("E4", ["types", seg], "an enum type has no other keys"); }
    else checkProps(b, ["types", seg]);
  }
  for (const k of ["aggs", "views"]) for (const { body: b, seg } of reg[k].values()) checkProps(b, [k, seg]);
  for (const { body: b, seg } of reg.screens.values()) if (b?.actor !== undefined) resolve(b.actor, "actors", ["screens", seg, "actor"]);
  // §12.8: each caller's calls, as [{ kind, name, seg, calls: [[text, index]] }]
  const callers = [];
  for (const [kind, list] of Object.entries(CALLERS)) for (const [name, { body: b, seg }] of reg[list]) {
    if (!isMap(b) || b.calls === undefined) continue;
    if (!Array.isArray(b.calls)) { E("E5", [list, seg, "calls"], "must be a list of endpoints"); continue; }
    const calls = [];
    b.calls.forEach((c, j) => (typeof c === "string" ? calls.push([c, j]) : E("E5", [list, seg, "calls", j], "an endpoint is text, such as POST /bookings")));
    callers.push({ kind, list, name, seg, calls });
  }
  const apis = new Map();

  // Slices
  const events = new Map(), commands = new Map(), kinds = new Map();
  const automationReads = new Set(), viewUpdated = new Set(), viewRead = new Set(), automationIssues = new Map();
  for (const [sname, { body: s, seg }] of reg.slices) {
    const w = ["slices", seg];
    if (!isMap(s)) { E("E5", w, "a slice needs a body"); continue; }
    if (s.status === "Declined" && !s.description) warn("W5", [...w, "status"], "is declined, but has no description saying why");
    if ("existing" in s && typeof s.existing !== "boolean") E("E5", [...w, "existing"], "must be true or false");
    // §12.7: meta maps free keys to text, numbers or true/false. story was folded into it.
    if ("meta" in s) {
      if (!isMap(s.meta)) E("E5", [...w, "meta"], "must be a mapping of names to values");
      else for (const [k, v] of Object.entries(s.meta))
        if (v === null || typeof v === "object") E("E5", [...w, "meta", k], "must be text, a number or true/false");
    }
    if ("story" in s) E("E5", [...w, "story"], `story is now written in meta, as meta: { Story: ${typeof s.story === "string" ? s.story : "…"} }`);
    const isChange = "events" in s, isView = "view" in s;
    if (isChange === isView) { E("E5", w, `must have either events (change slice) or a view (view slice)${isChange ? ", not both" : ""}`); continue; }

    if (isView) {
      for (const k of CHANGE_KEYS) if (k in s) E("E5", [...w, k], "view slices cannot have this key");
      const vn = resolve(s.view, "views", [...w, "view"]);
      if (vn) viewRead.add(vn);
      kinds.set(sname, { kind: "view", view: vn ?? s.view });
      listAt(s.readBy, [...w, "readBy"]).forEach((r, i) => {
        const where = [...w, "readBy", i];
        if (!isMap(r) || Object.keys(r).length !== 1) return E("E5", where, "expected one of screen: or automation:");
        if ("screen" in r) resolve(r.screen, "screens", [...where, "screen"]);
        else if ("automation" in r) automationReads.add(resolve(r.automation, "automations", [...where, "automation"]));
        else E("E5", where, "expected one of screen: or automation:");
      });
      continue;
    }

    if ("agg" in s) resolve(s.agg, "aggs", [...w, "agg"]);
    if ("api" in s) {
      if (typeof s.api !== "string") E("E5", [...w, "api"], "an endpoint is text, such as POST /bookings");
      else if (apis.has(apiKey(s.api))) E("E2", [...w, "api"], `${s.api} is also the api of ${apis.get(apiKey(s.api)).sname}`);
      else apis.set(apiKey(s.api), { sname, w, api: s.api, trigger: isMap(s.trigger) && Object.keys(s.trigger).length === 1 ? Object.entries(s.trigger)[0] : null });
    }
    let byAutomation = null;
    if (s.trigger !== undefined) {
      const t = s.trigger, where = [...w, "trigger"];
      if (!isMap(t) || Object.keys(t).length !== 1) E("E5", where, "expected one of screen:, automation: or system:");
      else if ("screen" in t) resolve(t.screen, "screens", [...where, "screen"]);
      else if ("automation" in t) byAutomation = resolve(t.automation, "automations", [...where, "automation"]) ?? t.automation;
      else if ("system" in t) resolve(t.system, "systems", [...where, "system"]);
      else E("E5", where, "expected one of screen:, automation: or system:");
    }
    const ce = s.command === undefined ? [sname, null] : entry(s.command);
    if (!ce) E("E5", [...w, "command"], "expected a command name or CommandName: props");
    const [cname, cprops] = ce ?? [sname, null];
    commands.set(cname, propKeys(cprops));
    kinds.set(sname, { kind: byAutomation ? "automation" : "change", issuer: byAutomation, command: cname });
    if (cprops !== null) checkProps(cprops, [...w, "command", cname]);

    const evs = listAt(s.events, [...w, "events"]);
    evs.forEach((ev, i) => {
      const e = entry(ev);
      if (!e) return E("E5", [...w, "events", i], "expected an event name or EventName: props");
      const [en, props] = e, where = [...w, "events", { i, name: en, bare: typeof ev === "string" }];
      if (events.has(en)) E("E2", where, `event ${en} is defined more than once`);
      events.set(en, propKeys(props));
      checkProps(props, where);
    });
    if (!evs.length) E("E5", [...w, "events"], "must be a non-empty list");

    listAt(s.views, [...w, "views"]).forEach((v, i) => {
      const e = entry(v);
      if (!e) return E("E5", [...w, "views", i], "expected a view name or ViewName: [props]");
      const where = [...w, "views", { i, name: e[0], bare: typeof v === "string" }];
      const vn = resolve(e[0], "views", where); if (!vn) return;
      viewUpdated.add(vn);
      if (e[1] == null) return;
      if (!Array.isArray(e[1])) return E("E6", where, "list the touched properties as [prop, …]");
      const keys = propKeys(body("views", vn)) ?? body("views", vn) ?? [];
      e[1].forEach((p, j) => { if (!keys.includes(p)) E("E6", [...where, j], `${vn} has no property ${p}`); });
    });
  }

  // Specs (after every event, command and view is known) — §13
  const views = new Map([...reg.views].map(([n, v]) => [n, propKeys(v.body)]));
  for (const [sname, { body: s, seg }] of reg.slices) {
    const k = kinds.get(sname); if (!k) continue;
    listAt(s.specs, ["slices", seg, "specs"]).forEach((sp, i) => {
      const w = ["slices", seg, "specs", i];
      if (!isMap(sp)) return E("E7", w, "a spec is a mapping with a name, given, when and then");
      const said = `spec "${sp.name}": `;
      const check = (inst, allowed, path) => {
        const e = entry(inst);
        if (!e) return E("E7", path, said + "expected an instance such as Name: { props }");
        const [n, data] = e;
        if (n === "error") return path.includes("then") && k.kind === "change" ? undefined : E("E7", path, said + "error is only allowed in a change slice's then");
        const hit = allowed.find(a => a.map.has(n));
        if (!hit) return E("E7", path, said + `${n} is not a known ${allowed.map(a => a.label).join(" or ")}`);
        const keys = hit.map.get(n);
        if (isMap(data)) for (const p of Object.keys(data)) if (keys && !keys.includes(p)) E("E7", [...path, n, p], said + `${n} has no prop ${p}`);
      };
      const EV = { label: "event", map: events }, CMD = { label: "command", map: commands }, VIEW = { label: "view", map: views };
      const given = listAt(sp.given, [...w, "given"]), then = listAt(sp.then, [...w, "then"]);
      given.forEach((g, j) => check(g, [EV], [...w, "given", j]));
      if (k.kind === "change") {
        if (!sp.when) E("E7", w, said + "a change slice triggered by a screen or system needs a when");
        else check(sp.when, [CMD], [...w, "when"]);
        then.forEach((t, j) => check(t, [EV], [...w, "then", j]));
      } else if (k.kind === "automation") {
        if (sp.when) E("E7", [...w, "when"], said + "an automation-triggered slice has no when; then lists the commands the automation issues");
        then.forEach((t, j) => check(t, [CMD], [...w, "then", j]));
      } else {
        if (sp.when) E("E7", [...w, "when"], said + "a view slice has no when");
        if (then.length !== 1 || entry(then[0])?.[0] !== k.view) E("E7", [...w, "then"], said + `then must be exactly one instance of ${k.view}`);
        else check(then[0], [VIEW], [...w, "then", 0]);
      }
    });
  }

  // Warnings
  for (const [vn, { seg }] of reg.views) {
    if (!viewUpdated.has(vn)) warn("W1", ["views", seg], "not updated by any slice");
    else if (!viewRead.has(vn)) warn("W3", ["views", seg], "never read by a view slice");
  }
  // §12.8: a call into the model counts as a reference; W6 and W7 report calls and triggers that disagree.
  for (const c of callers) for (const [text, j] of c.calls) {
    const a = apis.get(apiKey(text));
    if (!a) continue;
    used.add(`${c.list}:${c.name}`);
    if (c.kind === "automation" && !automationReads.has(c.name)) automationIssues.set(c.name, automationIssues.get(c.name) ?? a.sname);
    if (a.trigger && (a.trigger[0] !== c.kind || a.trigger[1] !== c.name))
      warn("W6", [c.list, c.seg, "calls", j], `calls ${text}, the api of ${a.sname}, whose trigger is ${a.trigger[0]} ${a.trigger[1]}`);
  }
  for (const a of apis.values()) {
    const [kind, name] = a.trigger ?? [], c = callers.find(x => x.kind === kind && x.name === name);
    if (c && !c.calls.some(([text]) => apiKey(text) === apiKey(a.api))) warn("W7", [...a.w, "trigger"], `${name} lists the endpoints it calls, but not ${a.api}`);
  }
  for (const k of ["actors", "screens", "systems", "automations", "aggs"])
    for (const [n, { seg }] of reg[k]) if (!used.has(`${k}:${n}`)) warn("W2", [k, seg], "never referenced");
  const triggers = new Set([...kinds.values()].map(x => x.issuer));
  for (const [n, sname] of automationIssues) if (!triggers.has(n))
    warn("W4", ["automations", reg.automations.get(n)?.seg ?? n], `calls ${sname}'s api but reads no view`);
  for (const x of kinds.values())
    if (x.kind === "automation" && !automationReads.has(x.issuer))
      warn("W4", ["automations", reg.automations.get(x.issuer)?.seg ?? x.issuer], `issues ${x.command} but reads no view`);
}

// A model's merged data (parse's data) as one document, without include and without comments.
export function mergedText(data) {
  const { include, ...rest } = data;
  return stringify(rest);
}

// ---- normalized model ----
// Slice metadata (§12.7) as [{ key, value }] in the order written, values as text.
const metaOf = m => (isMap(m) ? Object.entries(m).filter(([, v]) => v !== null && typeof v !== "object").map(([key, v]) => ({ key, value: String(v) })) : []);
// Built from whatever parses, so a document with errors still draws as far as it can.
function toModel(js) {
  const named = v => (Array.isArray(v) ? v.map(entry).filter(Boolean) : []);
  const list = kind => named(js[kind]).map(([name, body]) => ({ name, body: body ?? {} }));
  const str = v => (typeof v === "string" ? v : null);
  const ref = o => { const e = isMap(o) && Object.entries(o); return e?.length === 1 ? { kind: e[0][0], name: String(e[0][1]) } : null; };
  const inst = o => { const e = entry(o); return e && { name: e[0], data: e[1] }; };
  const insts = v => (Array.isArray(v) ? v.map(inst).filter(Boolean) : []);

  const calls = b => (Array.isArray(b?.calls) ? b.calls.filter(c => typeof c === "string") : []);
  const screens = list("screens").map(({ name, body: b }) => ({
    name, actor: str(b.actor), description: str(b.description), wireframe: str(b.wireframe), calls: calls(b),
  }));
  const systems = list("systems").map(({ name, body: b }) => ({ name, description: str(b.description), calls: calls(b) }));

  const slices = list("slices").map(({ name, body }) => {
    const b = isMap(body) ? body : {};
    const specs = (Array.isArray(b.specs) ? b.specs : []).filter(isMap).map(sp => ({
      name: String(sp.name ?? ""), given: insts(sp.given), when: sp.when ? inst(sp.when) : null, then: insts(sp.then),
    }));
    const common = { name, status: str(b.status), existing: b.existing === true, meta: metaOf(b.meta), description: str(b.description), specs };
    if ("view" in b) return { kind: "view", view: String(b.view), readBy: (Array.isArray(b.readBy) ? b.readBy : []).map(ref).filter(Boolean), ...common };
    const [cname, cprops] = (b.command !== undefined && entry(b.command)) || [name, null];
    const command = { name: cname, props: cprops, inferred: b.command === undefined };
    const events = named(b.events).map(([n, props]) => ({ name: n, props }));
    const views = named(b.views).map(([n, touched]) => ({ name: n, touched: Array.isArray(touched) ? touched : [] }));
    return { kind: "change", agg: str(b.agg), trigger: ref(b.trigger), api: str(b.api), command, events, views, ...common };
  });

  return {
    apiVersion: str(js.apiVersion), compliant: js.apiVersion !== undefined, metadata: isMap(js.metadata) ? js.metadata : {},
    types: list("types"), actors: list("actors"), screens, systems, automations: list("automations").map(a => ({ ...a, calls: calls(a.body) })),
    aggs: list("aggs"), views: list("views"), slices,
  };
}
