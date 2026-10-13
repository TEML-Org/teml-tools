// Syntax colours for TEML source, for the viewer's editor. highlight(text, names) returns HTML
// with one <span class="…"> per token, line for line with the text, to draw under a textarea.
// names(model) maps each element's name to its kind, so a name is tinted like its sticky on the
// board wherever it appears, defined or referenced. No file or DOM access.
import { todoViews } from "./board/board.js";

// Keys that TEML defines (spec §4–13); anything else in a key position is a property.
const KEYWORDS = new Set([
  "apiVersion", "metadata", "include", "types", "actors", "screens", "systems", "automations", "aggs", "views", "slices",
  "agg", "trigger", "api", "calls", "command", "events", "view", "readBy", "meta", "status", "existing", "description", "specs",
  "screen", "automation", "system", "actor", "wireframe", "schedule", "enum", "name", "version",
  "given", "when", "then", "error",
]);
const PRIMITIVE = /^(g|s|int|dec|bool|date|dt|any)(\[\])*$/;
const NUMBER = /^[-+]?(\d[\d_]*\.?\d*([eE][-+]?\d+)?|\.\d+)$/;
const LITERAL = /^(true|false|null|~)$/;

// Name → kind, one of: cmd evt view todo agg screen auto sys actor type slice.
// A command named after its slice is coloured as the command; the slice's own heading is told apart by place.
export function names(M) {
  const map = new Map();
  if (!M) return map;
  const add = (kind, list) => { for (const n of list ?? []) if (n && !map.has(n)) map.set(n, kind); };
  const change = (M.slices ?? []).filter(s => s.kind === "change");
  add("cmd", change.map(s => s.command?.name));
  add("evt", change.flatMap(s => s.events.map(e => e.name)));
  const todos = todoViews(M);
  add("todo", (M.views ?? []).filter(v => todos.has(v.name)).map(v => v.name));
  add("view", (M.views ?? []).map(v => v.name));
  add("agg", (M.aggs ?? []).map(a => a.name));
  add("screen", (M.screens ?? []).map(s => s.name));
  add("auto", (M.automations ?? []).map(a => a.name));
  add("sys", (M.systems ?? []).map(s => s.name));
  add("actor", (M.actors ?? []).map(a => a.name));
  add("type", (M.types ?? []).map(t => t.name));
  add("slice", (M.slices ?? []).map(s => s.name));
  return map;
}

const esc = s => s.replace(/[&<>]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]);
const span = (cls, s) => (cls ? `<span class="${cls}">${esc(s)}</span>` : esc(s));

// One token of a value or a flow collection: a quoted string, a comment, punctuation, or a word.
const TOKEN = /("(?:[^"\\]|\\.)*"?|'(?:[^']|'')*'?)|((?:^|(?<=\s))#.*)|([{}[\],:])|([^\s{}[\],:#"']+(?:[#:'"](?!\s|$)[^\s{}[\],:]*)*(?:\[\])*)|(\s+)/gy;

export function highlight(text, kinds = new Map()) {
  const word = (w, isKey) => {
    const kind = kinds.get(w) ?? kinds.get(w.replace(/(\[\])+$/, ""));
    if (kind) return `n n-${kind}`;
    if (isKey) return KEYWORDS.has(w) ? "kw" : "key";
    if (PRIMITIVE.test(w)) return "type";
    if (NUMBER.test(w)) return "num";
    if (LITERAL.test(w)) return "lit";
    return "";
  };
  // Where the slices section's own items sit, to tell a slice's heading from its command's name.
  let section = "", itemIndent = -1;
  return text.split("\n").map(line => {
    const top = line.match(/^([A-Za-z_][\w-]*)\s*:/);
    if (top) { section = top[1]; itemIndent = -1; }
    let out = "", rest = line;
    // A block key: indentation, list markers, then "key:".
    const m = line.match(/^(\s*(?:-\s+)*)([^\s#{}[\],:"'-][^#{}[\],:]*?|"[^"]*"|'[^']*')(\s*:)(?=\s|$)/);
    if (m) {
      const [, lead, key, colon] = m;
      const dash = lead.lastIndexOf("-");
      if (section === "slices" && dash >= 0 && itemIndent < 0) itemIndent = dash;
      const heading = section === "slices" && dash === itemIndent && dash >= 0;
      out = span(/\S/.test(lead) ? "p" : "", lead) + span(heading ? "n n-slice" : word(key, true), key) + span("p", colon);
      rest = line.slice(m[0].length);
    }
    // A plain value, such as an endpoint (POST /orders/{id}/shipment), is one word up to a comment,
    // braces and all; only a value that starts with { or [ is a flow collection.
    const plain = rest.match(/^(\s*(?:-\s+)*)([^\s{}[\]"'#-][^#]*?|-[^\s#][^#]*?)(\s*)((?:\s#.*)?)$/);
    if (plain && /[{}[\],]/.test(plain[2]) && !/:\s/.test(plain[2])) {
      const [, lead, value, gap, comment] = plain;
      return out + span(/\S/.test(lead) ? "p" : "", lead) + span(word(value, false), value) + esc(gap) + (comment ? span("cmt", comment) : "");
    }
    // The rest: a value, a flow collection ({ a: b }, [a, b]) or a comment.
    const tokens = [];
    let pos = 0;
    while (pos < rest.length) {
      TOKEN.lastIndex = pos;
      const t = TOKEN.exec(rest);
      if (!t) break;
      tokens.push(t);
      pos = TOKEN.lastIndex;
    }
    tokens.forEach(([all, str, comment, punct, w], i) => {
      // A word followed by ":" inside a flow collection is a key.
      const next = tokens.slice(i + 1).find(x => !x[5]);
      if (str) out += span("str", all);
      else if (comment) out += span("cmt", all);
      else if (punct) out += span("p", all);
      else if (w) out += span(w === "-" ? "p" : word(w, next?.[3] === ":"), all);
      else out += esc(all);
    });
    return out + esc(rest.slice(pos));
  }).join("\n");
}
