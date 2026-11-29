// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Epics: a group of slices a project owner asked for, kept in each slice's metadata (spec §12.7)
// as meta: { Epic: Online booking }. Nothing in the spec changes; the key is matched without case.
// epics(M) lists them, showEpic(M, epic) keeps only one epic's slices for the board, and
// tagSlices(text, names, epic) writes the key into a document's text. No file or DOM access.
import { parseDocument, isMap, isScalar, isSeq } from "yaml";

export const EPIC_KEY = "Epic";
const isEpicKey = k => String(k).toLowerCase() === EPIC_KEY.toLowerCase();
export const epicOf = s => s.meta?.find(m => isEpicKey(m.key))?.value ?? null;

// [{ name, count }] in the order the epics first appear on the timeline, and how many slices have none.
export function epics(M) {
  const seen = new Map();
  let none = 0;
  for (const s of M?.slices ?? []) {
    const e = epicOf(s);
    if (e === null) none++; else seen.set(e, (seen.get(e) ?? 0) + 1);
  }
  return { list: [...seen].map(([name, count]) => ({ name, count })), none };
}

// The model with only one epic's slices, in timeline order; "" keeps the slices with no epic.
// null or undefined keeps every slice.
export function showEpic(M, epic) {
  if (epic == null) return M;
  return { ...M, slices: M.slices.filter(s => (epicOf(s) ?? "") === epic) };
}

// Writes `Epic: <epic>` into the named slices' meta, as text edits that keep everything else as
// written: an existing Epic is replaced, a meta mapping gets a new first entry, and a slice without
// meta gets one as its first key. Returns { text, tagged, skipped }; a slice is skipped when it isn't
// in this file (a part's, in a model split across files) or isn't written as a mapping.
export function tagSlices(text, names, epic) {
  const doc = parseDocument(text);
  const want = new Set(names), edits = [], tagged = [];
  const value = yamlValue(epic);
  const lineStart = at => text.lastIndexOf("\n", at - 1) + 1;
  const indentAt = at => at - lineStart(at);
  const slices = doc.contents && isMap(doc.contents) ? doc.get("slices", true) : null;
  for (const item of isSeq(slices) ? slices.items : []) {
    const pair = isMap(item) && item.items.length === 1 ? item.items[0] : null;
    const name = pair && isScalar(pair.key) ? String(pair.key.value) : null;
    if (!want.has(name)) continue;
    const body = pair.value;
    if (!isMap(body) || !body.range) continue;
    const meta = body.items.find(p => isScalar(p.key) && p.key.value === "meta");
    const mm = meta?.value;
    if (meta && !isMap(mm)) continue;
    const old = mm?.items.find(p => isScalar(p.key) && isEpicKey(p.key.value));
    if (old && isScalar(old.value) && old.value.range) {
      edits.push([old.value.range[0], old.value.range[1], value]);
    } else if (old) {
      continue;
    } else if (mm?.flow) {
      edits.push([mm.range[0] + 1, mm.range[0] + 1, mm.items.length ? ` ${EPIC_KEY}: ${value},` : ` ${EPIC_KEY}: ${value} `]);
    } else if (mm) {
      const at = mm.items[0].key.range[0];
      edits.push([lineStart(at), lineStart(at), `${" ".repeat(indentAt(at))}${EPIC_KEY}: ${value}\n`]);
    } else if (body.flow) {
      edits.push([body.range[0] + 1, body.range[0] + 1, ` meta: { ${EPIC_KEY}: ${value} },`]);
    } else {
      const at = body.items[0].key.range[0], pad = " ".repeat(indentAt(at));
      edits.push([lineStart(at), lineStart(at), `${pad}meta:\n${pad}  ${EPIC_KEY}: ${value}\n`]);
    }
    tagged.push(name);
  }
  let out = text;
  for (const [a, b, s] of edits.sort((x, y) => y[0] - x[0])) out = out.slice(0, a) + s + out.slice(b);
  return { text: out, tagged, skipped: names.filter(n => !tagged.includes(n)) };
}

// Plain when YAML would read it back as the same text, else double-quoted.
function yamlValue(v) {
  const s = String(v);
  const plain = /^[A-Za-z][\w .()/&+-]*$/.test(s) && !/\s$/.test(s) && !/^(true|false|null|yes|no|on|off|y|n)$/i.test(s) && !/ #|: /.test(s);
  return plain ? s : JSON.stringify(s);
}
