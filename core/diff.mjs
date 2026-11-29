// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Compares two TEML models (from teml-core.mjs) and describes the changes a reviewer cares
// about: slices added, removed or changed, and elements added, removed or changed in the other
// sections. Slices are matched by name, so a renamed slice shows as one removed and one added.
// No file or DOM access, so it also runs in a browser.
//
// diff(before, after) -> { slices: [{ name, change, status, details }],
//                          sections: [{ section, added, removed, changed, details }], reordered }
// toMarkdown(result, { title, links }) -> Markdown for a PR comment

const SECTIONS = ["types", "actors", "screens", "systems", "automations", "aggs", "views"];
// Which file an item is written in (a part, or the root) isn't part of the model, so moving it isn't a change.
const unwritten = (k, v) => (k === "file" ? undefined : v);
const same = (a, b) => JSON.stringify(a ?? null, unwritten) === JSON.stringify(b ?? null, unwritten);
const ref = r => (r ? `${r.kind} ${r.name}` : "none");
// A screen's wireframe in a slice (§12.5, §12.6), added, changed or removed.
const wireframe = (b, a, what) => {
  const x = b?.wireframe, y = a?.wireframe;
  return x === y ? [] : [!x ? `${what} added: ${y}` : !y ? `${what} removed` : `${what}: ${x} → ${y}`];
};
const names = list => list.map(x => x.name);

// Names added and removed between two lists, and those in both whose value differs.
function compare(before, after, value = x => x) {
  const b = new Map(before.map(x => [x.name, x])), a = new Map(after.map(x => [x.name, x]));
  return {
    added: after.filter(x => !b.has(x.name)).map(x => x.name),
    removed: before.filter(x => !a.has(x.name)).map(x => x.name),
    changed: after.filter(x => b.has(x.name) && !same(value(b.get(x.name)), value(x))).map(x => x.name),
  };
}

const code = n => `\`${n}\``;
const typeText = v => (v == null ? "" : typeof v === "string" ? v : JSON.stringify(v));

// What changed between two property maps ({ name: type }), or two lists of property names:
// "props added `lateFee` (dec); removed `note`; changed type `age` s → int".
export function propChanges(before, after, word = "props") {
  const map = p => (p == null ? {} : Array.isArray(p) ? Object.fromEntries(p.map(n => [String(n), null]))
    : typeof p === "object" ? p : null);
  const B = map(before), A = map(after);
  if (!B || !A) return `${word} changed`;
  const typed = (k, v) => code(k) + (typeText(v) ? ` (${typeText(v)})` : "");
  const added = Object.keys(A).filter(k => !(k in B)), removed = Object.keys(B).filter(k => !(k in A));
  const retyped = Object.keys(A).filter(k => k in B && !same(A[k], B[k]));
  const parts = [
    added.length && `added ${added.map(k => typed(k, A[k])).join(", ")}`,
    removed.length && `removed ${removed.map(code).join(", ")}`,
    retyped.length && `changed type ${retyped.map(k => `${code(k)} ${typeText(B[k]) || "untyped"} → ${typeText(A[k]) || "untyped"}`).join(", ")}`,
  ].filter(Boolean);
  return parts.length ? `${word} ${parts.join("; ")}` : `${word} reordered`;
}

// "events added: `A`", "events removed: `B`", "event `C`: <what(name)>"
function listChanges(plural, one, c, what = () => "changed") {
  const out = [];
  if (c.added.length) out.push(`${plural} added: ${c.added.map(code).join(", ")}`);
  if (c.removed.length) out.push(`${plural} removed: ${c.removed.map(code).join(", ")}`);
  for (const n of c.changed) out.push(`${one} ${code(n)}: ${what(n)}`);
  return out;
}
const byName = list => new Map(list.map(x => [x.name, x]));

function sliceDetails(b, a) {
  const d = [];
  if (b.kind !== a.kind) d.push(`now a ${a.kind} slice (was a ${b.kind} slice)`);
  if (!same(b.status, a.status)) d.push(`status: ${b.status ?? "none"} → ${a.status ?? "none"}`);
  if (!!b.existing !== !!a.existing) d.push(a.existing ? "now marked existing (already built)" : "no longer marked existing");
  if (a.status === "Declined" && (b.status !== "Declined" || !same(b.description, a.description)))
    d.push(a.description ? `why declined: ${a.description}` : "why declined: no description given");
  else if (!same(b.description, a.description)) d.push("description changed");
  if (!same(b.userStory, a.userStory)) d.push(a.userStory ? (b.userStory ? "user story changed" : "user story added") : "user story removed");
  // Metadata (§12.7), key by key.
  const bm = new Map(b.meta.map(m => [m.key, m.value])), am = new Map(a.meta.map(m => [m.key, m.value]));
  for (const [k, v] of am) if (!bm.has(k)) d.push(`meta ${k}: ${v}`); else if (bm.get(k) !== v) d.push(`meta ${k}: ${bm.get(k)} → ${v}`);
  for (const k of bm.keys()) if (!am.has(k)) d.push(`meta ${k} removed`);
  if (a.kind === "change" && b.kind === "change") {
    if (!same(b.agg, a.agg)) d.push(`aggregate: ${b.agg ?? "none"} → ${a.agg ?? "none"}`);
    const bt = b.triggers.map(ref).join(", ") || "none", at = a.triggers.map(ref).join(", ") || "none";
    if (bt !== at) d.push(`${a.triggers.length > 1 || b.triggers.length > 1 ? "triggers" : "trigger"}: ${bt} → ${at}`);
    else a.triggers.forEach((t, k) => d.push(...wireframe(b.triggers[k], t, a.triggers.length > 1 ? `wireframe on ${ref(t)}` : "wireframe")));
    if (b.command.name !== a.command.name) d.push(`command: \`${b.command.name}\` → \`${a.command.name}\``);
    else if (!same(b.command.props, a.command.props)) d.push(`command ${code(a.command.name)}: ${propChanges(b.command.props, a.command.props)}`);
    const be = byName(b.events), ae = byName(a.events), bv = byName(b.views), av = byName(a.views);
    d.push(...listChanges("events", "event", compare(b.events, a.events, e => e.props), n => propChanges(be.get(n).props, ae.get(n).props)));
    d.push(...listChanges("view updates", "view update", compare(b.views, a.views, v => v.touched), n => propChanges(bv.get(n).touched, av.get(n).touched, "properties")));
  }
  if (a.kind === "view" && b.kind === "view") {
    if (b.view !== a.view) d.push(`reads view: \`${b.view}\` → \`${a.view}\``);
    const r = list => list.map(x => ({ name: ref(x) }));
    const c = compare(r(b.readBy), r(a.readBy));
    if (c.added.length) d.push(`read by added: ${c.added.join(", ")}`);
    if (c.removed.length) d.push(`read by removed: ${c.removed.join(", ")}`);
    const was = new Map(b.readBy.map(x => [ref(x), x]));
    for (const x of a.readBy) if (was.has(ref(x))) d.push(...wireframe(was.get(ref(x)), x, `wireframe on ${ref(x)}`));
  }
  const specs = list => list.map(s => ({ ...s, name: s.name || "(unnamed)" }));
  d.push(...listChanges("specs", "spec", compare(specs(b.specs), specs(a.specs))));
  return d;
}

// A one-line summary of a new slice: what issues what, and what it records.
function sliceSummary(s) {
  const parts = [];
  if (s.kind === "view") {
    parts.push(`view slice reading \`${s.view}\``);
    if (s.readBy.length) parts.push(`read by ${s.readBy.map(ref).join(", ")}`);
  } else {
    if (s.triggers.length) parts.push(s.triggers.map(ref).join(" or "));
    parts.push(`command \`${s.command.name}\``);
    if (s.events.length) parts.push(`events ${s.events.map(e => `\`${e.name}\``).join(", ")}`);
  }
  return parts.join(" → ");
}

export function diff(before, after) {
  const empty = { slices: [] };
  const B = before ?? empty, A = after ?? empty;
  const bs = new Map(B.slices.map(s => [s.name, s])), as = new Map(A.slices.map(s => [s.name, s]));
  const slices = [];
  for (const s of A.slices) {
    const old = bs.get(s.name);
    if (!old) slices.push({ name: s.name, change: "added", status: s.status,
      details: [sliceSummary(s) + (s.status === "Declined" ? `. Why declined: ${s.description ?? "no description given"}` : "")] });
    else {
      const details = sliceDetails(old, s);
      if (details.length) slices.push({ name: s.name, change: "changed", status: s.status, details });
    }
  }
  for (const s of B.slices) if (!as.has(s.name)) slices.push({ name: s.name, change: "removed", status: s.status, details: [] });

  // Types, aggregates and views are property maps, so their changes are listed prop by prop.
  const PROPS = ["types", "aggs", "views"];
  const sections = SECTIONS.map(k => {
    const c = compare(B[k] ?? [], A[k] ?? []), bk = byName(B[k] ?? []), ak = byName(A[k] ?? []);
    const details = PROPS.includes(k) ? c.changed.map(n => `${code(n)}: ${propChanges(bk.get(n).body, ak.get(n).body)}`) : [];
    return { section: k, ...c, details };
  }).filter(c => c.added.length || c.removed.length || c.changed.length);
  // The slices in both, in timeline order: a different order moves columns on the board.
  const kept = names(A.slices).filter(n => bs.has(n));
  const reordered = !same(names(B.slices).filter(n => as.has(n)), kept);
  return { slices, sections, reordered };
}

export function toMarkdown(result, { title = "TEML model", links = null, notes = [] } = {}) {
  const { slices, sections, reordered } = result;
  const out = [`### ${title}`, ""];
  if (links) out.push(`Boards: ${links.map(l => l.url ? `[${l.label}](${l.url})` : `${l.label} (${l.why})`).join(" · ")}`, "");
  for (const n of notes) out.push(n, "");
  if (!slices.length && !sections.length && !reordered) {
    out.push("No changes to the model.");
    return out.join("\n") + "\n";
  }
  if (slices.length) {
    const by = c => slices.filter(s => s.change === c).length;
    const tally = [["added", by("added")], ["changed", by("changed")], ["removed", by("removed")]].filter(([, n]) => n).map(([c, n]) => `${n} ${c}`);
    out.push(`**Slices:** ${tally.join(", ")}`, "");
    const order = { added: 0, changed: 1, removed: 2 };
    for (const s of [...slices].sort((x, y) => order[x.change] - order[y.change])) {
      const status = s.status && s.change !== "removed" ? ` (${s.status})` : "";
      const head = `- **${s.change[0].toUpperCase() + s.change.slice(1)}** \`${s.name}\`${status}`;
      if (s.change === "added") out.push(`${head}: ${s.details[0]}`);
      else out.push(head, ...s.details.map(d => `  - ${d}`));
    }
    out.push("");
  }
  if (reordered) out.push("The slices' order on the timeline changed.", "");
  if (sections.length) {
    out.push("**Other sections:**", "");
    for (const c of sections) {
      const parts = [["added", c.added], ["changed", c.changed], ["removed", c.removed]].filter(([, l]) => l.length)
        .map(([w, l]) => `${w} ${l.map(n => `\`${n}\``).join(", ")}`);
      out.push(`- ${c.section}: ${parts.join("; ")}`, ...c.details.map(d => `  - ${d}`));
    }
    out.push("");
  }
  return out.join("\n").trimEnd() + "\n";
}
