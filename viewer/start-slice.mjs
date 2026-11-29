// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Starting a slice from one sentence (teml-tools#40). Rule-based, no AI: the words are read as
//   "Customer places an order"  someone does something: a screen for that actor, or their automation,
//   "Place order", "PlaceOrder" a command, or
//   "Order placed"              an event,
// and the other pieces are named to match: command PlaceOrder, event OrderPlaced. planSlice(words, M)
// returns the plan, or { error }; addSlice(text, plan, words) writes it at the end of the slices as a
// text edit that keeps everything else as written. No file or DOM access.
import { parseDocument, isMap, isScalar, isSeq } from "yaml";

// Past participles that don't end in -ed.
const IRREGULAR = {
  begin: "begun", bind: "bound", break: "broken", bring: "brought", build: "built", buy: "bought",
  choose: "chosen", cut: "cut", do: "done", draw: "drawn", feed: "fed", find: "found", forget: "forgotten",
  freeze: "frozen", get: "got", give: "given", grow: "grown", hide: "hidden", hold: "held", keep: "kept",
  know: "known", lay: "laid", leave: "left", lend: "lent", lose: "lost", make: "made", meet: "met",
  pay: "paid", put: "put", quit: "quit", read: "read", rebuild: "rebuilt", reset: "reset", resend: "resent",
  ride: "ridden", rise: "risen", run: "run", say: "said", see: "seen", sell: "sold", send: "sent", set: "set",
  show: "shown", shut: "shut", sit: "sat", speak: "spoken", spend: "spent", stand: "stood", steal: "stolen",
  take: "taken", teach: "taught", tell: "told", think: "thought", throw: "thrown", understand: "understood",
  upset: "upset", wake: "woken", wear: "worn", win: "won", withdraw: "withdrawn", write: "written",
};
const FROM_IRREGULAR = Object.fromEntries(Object.entries(IRREGULAR).map(([b, p]) => [p, b]));
// Verbs that double their last letter before -ed: stop, stopped.
const DOUBLES = new Set(["ban", "chat", "commit", "drop", "flag", "grab", "log", "map", "nod", "permit", "pin",
  "plan", "prefer", "refer", "rob", "rub", "scan", "ship", "shop", "skip", "step", "stop", "submit", "swap",
  "tag", "tap", "top", "trim", "wrap", "zip", "admit", "transfer", "cancel", "label", "travel", "model"]);
// -ed verbs whose base form keeps an e: placed, place (not plac).
const KEEPS_E = new Set(["achieve", "approve", "archive", "arrive", "cause", "change", "charge", "close",
  "compare", "complete", "configure", "continue", "create", "declare", "decline", "define", "delete",
  "describe", "dispute", "enable", "disable", "exchange", "execute", "expire", "generate", "ignore",
  "increase", "decrease", "introduce", "invite", "issue", "locate", "manage", "merge", "move", "note",
  "pause", "place", "prepare", "price", "produce", "promote", "propose", "provide", "purchase", "queue",
  "quote", "raise", "rate", "receive", "reduce", "refuse", "release", "remove", "renewe", "replace",
  "require", "reserve", "resolve", "retire", "revoke", "save", "schedule", "score", "serve", "settle",
  "share", "size", "solve", "store", "subscribe", "unsubscribe", "trade", "translate", "update", "use",
  "validate", "vote", "waive", "upgrade", "downgrade", "estimate", "allocate", "activate", "deactivate",
  "terminate", "authorize", "authorise", "finalize", "finalise", "organize", "organise", "recognize",
  "agree", "free", "fee", "file", "fire", "hire", "like", "live", "measure", "name", "phone", "practise",
  "rule", "smile", "taste", "type", "assure", "insure", "ensure", "measure", "examine", "imagine",
  "determine", "combine", "accuse", "excuse", "refine", "acquire", "retrieve", "involve", "solve",
  "dissolve", "evolve", "relocate", "rotate", "separate", "operate", "simulate", "calculate", "investigate",
  "negotiate", "nominate", "regulate", "debate", "donate", "locate", "migrate", "navigate", "rebate",
  "rename", "reuse", "refuse", "replace", "issue", "argue", "rescue", "value", "pursue", "sue", "glue", "tie",
  "die", "lie", "dye", "eye", "complete", "compete", "delete"]);

const ARTICLES = new Set(["a", "an", "the", "some", "their", "his", "her", "its", "my", "our", "your", "this", "that", "new"]);
// Words that belong to the verb when they follow it: "checks in", CheckIn.
const PARTICLES = new Set(["in", "out", "up", "off", "down", "back", "over", "away"]);
// Words that start a phrase the names leave out: "lends a book to a member".
const STOPS = new Set(["to", "from", "for", "at", "in", "on", "with", "by", "into", "onto", "when", "after",
  "before", "so", "because", "via", "using", "and", "then", "if", "while", "until"]);
const NOBODY = new Set(["system", "it", "we", "app", "application", "software"]);

// "walk-in" stays one word, WalkIn.
const cap = w => w.split("-").map(x => x.charAt(0).toUpperCase() + x.slice(1)).join("");
const pascal = words => words.map(cap).join("");

// Base form from the third person: places, place; searches, search; applies, apply.
function fromThird(w) {
  if (/[^aeiou]ies$/.test(w)) return w.slice(0, -3) + "y";
  if (/(ss|sh|ch|x|zz|o)es$/.test(w)) return w.slice(0, -2);
  return w.slice(0, -1);
}
// The past participle: place, placed; add, added; apply, applied; stop, stopped; lend, lent.
export function pastOf(w) {
  if (IRREGULAR[w]) return IRREGULAR[w];
  if (w.endsWith("e")) return w + "d";
  if (/[^aeiou]y$/.test(w)) return w.slice(0, -1) + "ied";
  if (DOUBLES.has(w)) return w + w.slice(-1) + "ed";
  return w + "ed";
}
// The base form from a participle, or null when the word isn't one.
export function baseOf(w) {
  if (FROM_IRREGULAR[w]) return FROM_IRREGULAR[w];
  if (!/ed$/.test(w) || w.length < 4) return null;
  if (/[^aeiou]ied$/.test(w)) return w.slice(0, -3) + "y";
  const stem = w.slice(0, -2);
  if (KEEPS_E.has(stem + "e")) return stem + "e";
  if (/(.)\1$/.test(stem) && DOUBLES.has(stem.slice(0, -1))) return stem.slice(0, -1);
  return stem;
}
const isThird = w => /[^s]s$|sses$|shes$|ches$|xes$/.test(w) && !/(ous|ss|is|us)$/.test(w);

// "PlaceOrder" or "place_order" as words.
function words(text) {
  return text.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/_+|-(?![A-Za-z])|(?<![A-Za-z])-/g, " ")
    .replace(/[^A-Za-z0-9 -]+/g, " ").trim().split(/\s+/).filter(Boolean).map(w => w.toLowerCase());
}
// The words up to the first one that starts a side phrase, without articles.
function phrase(ws) {
  const out = [];
  for (const w of ws) { if (STOPS.has(w)) break; if (!ARTICLES.has(w)) out.push(w); }
  return out;
}

// Reads the words. Returns { kind, actor, verb, object } or null when there are no words.
export function read(text) {
  const ws = words(text);
  if (!ws.length) return null;
  // An event: the last word is a participle, as in "Order placed" or "OrderPlaced".
  const all = phrase(ws);
  const tail = PARTICLES.has(ws[ws.length - 1]) && ws.length >= 3 ? ws[ws.length - 1] : null;
  const ev = tail ? phrase(ws.slice(0, -1)) : all;
  const last = ev[ev.length - 1];
  if (ev.length >= 2 && baseOf(last) && !isThird(ev[0])) {
    return { kind: "event", actor: null, verb: baseOf(last), particle: tail, object: ev.slice(0, -1) };
  }
  // Someone does something: the first third-person verb after the subject.
  const v = ws.findIndex((w, i) => i > 0 && isThird(w) && !ARTICLES.has(ws[i - 1]));
  if (v > 0 && v < ws.length) {
    const actor = ws.slice(0, v).filter(w => !ARTICLES.has(w));
    if (actor.length) return { kind: "sentence", actor, verb: fromThird(ws[v]), ...after(ws.slice(v + 1)) };
  }
  // A command: the first word is what's done.
  const cmd = ws.filter(w => !ARTICLES.has(w));
  if (!cmd.length) return null;
  return { kind: "command", actor: null, verb: cmd[0], ...after(cmd.slice(1)) };
}
// What follows the verb: a particle that belongs to it ("checks in"), then the object, skipping a
// preposition that comes first ("searches for a book" is about the book).
function after(ws) {
  const particle = PARTICLES.has(ws[0]) ? ws[0] : null;
  let rest = particle ? ws.slice(1) : ws;
  if (STOPS.has(rest[0])) rest = rest.slice(1);
  return { particle, object: phrase(rest) };
}

// The plan: { name, command, event, trigger, screen?, actor, actorIsNew?, said } where trigger is
// { screen } | { automation } | null and screen is { name, actor, isNew } when the slice needs one.
// Returns { error } when the words can't be read or the slice is already in the model.
export function planSlice(text, M = null) {
  const r = read(text);
  if (!r) return { error: "Type what you'd like to start with, such as Customer places an order." };
  const p = r.particle ? [r.particle] : [];
  const name = pascal([r.verb, ...p, ...r.object]);
  const event = pascal([...r.object, pastOf(r.verb), ...p]);
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) return { error: `Couldn't make a name from "${text.trim()}". Use letters, such as Place order.` };
  const has = (list, n) => (list ?? []).some(x => x.name.toLowerCase() === n.toLowerCase());
  if (has(M?.slices, name)) return { error: `There's already a slice named ${name}.` };
  const plan = { name, command: name, event, trigger: null, actor: null, said: r.kind };
  if (r.kind !== "sentence" || NOBODY.has(r.actor.join(" "))) return plan;
  const who = pascal(r.actor);
  const auto = (M?.automations ?? []).find(a => a.name.toLowerCase() === who.toLowerCase());
  if (auto) return { ...plan, trigger: { automation: auto.name } };
  const known = (M?.actors ?? []).find(a => a.name.toLowerCase() === who.toLowerCase());
  const actor = known?.name ?? who;
  const screen = (M?.screens ?? []).find(s => s.actor?.toLowerCase() === actor.toLowerCase());
  return {
    ...plan, actor, trigger: { screen: screen?.name ?? `${actor}Screen` },
    screen: { name: screen?.name ?? `${actor}Screen`, actor, isNew: !screen }, actorIsNew: !known,
  };
}

// Writes the plan into the document's text: the slice at the end of `slices` (or, with place
// { after: name } or { before: name }, next to that slice), and a new screen and actor at the end of
// `screens` and `actors`, each list made when missing. Returns { text, from, to } with the slice's range, or
// { error } when the source doesn't parse or a list is written in a way this can't add to.
export function addSlice(text, plan, said = "", place = null) {
  let t = text;
  if (plan.actorIsNew) {
    const r = addItem(t, "actors", [`- ${plan.actor}:`], { before: "screens", orBefore: "slices" });
    if (r.error) return r;
    t = r.text;
  }
  if (plan.screen?.isNew) {
    const r = addItem(t, "screens", [`- ${plan.screen.name}: { actor: ${plan.screen.actor} }`], { before: "slices" });
    if (r.error) return r;
    t = r.text;
  }
  const note = said.trim() ? [`# Started from "${said.trim().replace(/"/g, "'")}"`] : [];
  const trigger = plan.trigger ? Object.entries(plan.trigger).map(([k, v]) => `    trigger: { ${k}: ${v} }`) : [];
  return addItem(t, "slices", [...note, `- ${plan.name}:`, ...trigger, `    events: [${plan.event}]`], { gap: true, place });
}

// Adds an item (its lines, written as for a list item at column 0) at the end of a top-level list,
// making the list when it's missing: before the key `before` when there is one, else at the end.
// `gap` puts a blank line between the item and its neighbours when the list already has items, and
// `place` ({ after: name } or { before: name }) puts it next to a named item. Returns { text, from, to }.
function addItem(text, key, lines, { before = null, orBefore = null, gap = false, place = null } = {}) {
  const doc = parseDocument(text);
  if (doc.errors.length) return { error: "Fix the YAML first: the source doesn't parse." };
  const root = doc.contents;
  if (root && !isMap(root)) return { error: "The source isn't a TEML document." };
  const find = k => root?.items.find(p => isScalar(p.key) && p.key.value === k);
  const pair = find(key), list = pair?.value;
  const at0 = at => text.lastIndexOf("\n", at - 1) + 1;
  const write = (at, end, head, pad, tail = "") => {
    const item = lines.map(l => pad + l).join("\n") + "\n";
    const out = text.slice(0, at) + head + item + tail + text.slice(end);
    return { text: out, from: at + head.length, to: at + head.length + item.length - 1 };
  };
  const named = name => list.items.find(it => (isMap(it) && it.items.length === 1 && isScalar(it.items[0].key) ? it.items[0].key.value : isScalar(it) ? it.value : null) === name);
  if (place && !(isSeq(list) && !list.flow && named(place.after ?? place.before))) {
    return { error: `${place.after ?? place.before} isn't written in this file's ${key}, so a slice can't be put next to it here.` };
  }
  if (isSeq(list) && !list.flow && list.items.length) {
    const pad = " ".repeat(list.range[0] - at0(list.range[0]));
    if (place?.before) {
      // At the start of the item's line, above any comment lines that sit just over it.
      let at = at0(named(place.before).range[0]);
      while (at > 0) {
        const prev = at0(at - 1);
        if (!/^\s*#/.test(text.slice(prev, at))) break;
        at = prev;
      }
      return write(at, at, "", pad, gap ? "\n" : "");
    }
    // Just after the line that ends the last item, so comments that follow stay where they are.
    let e = (place?.after ? named(place.after) : list.items[list.items.length - 1]).range?.[1] ?? list.range[1];
    while (e > 0 && /\s/.test(text[e - 1])) e--;
    const nlAt = text.indexOf("\n", e);
    const at = nlAt < 0 ? text.length : nlAt + 1;
    return write(at, at, (nlAt < 0 ? "\n" : "") + (gap ? "\n" : ""), pad);
  }
  if (pair && (list == null || (isScalar(list) && list.value == null) || (isSeq(list) && !list.items.length))) {
    // `key:` or `key: []`: the list starts on the next line.
    const colon = text.indexOf(":", pair.key.range[1]) + 1;
    const nlAt = text.indexOf("\n", colon);
    // Replaces the rest of the line, newline included, so the item ends with the line's own newline.
    return write(colon, nlAt < 0 ? text.length : nlAt + 1, "\n", "  ");
  }
  if (pair) return { error: `Couldn't add to ${key}: it isn't written as a list with one item per line.` };
  const next = (before && find(before)) || (orBefore && find(orBefore)) || null;
  if (next) {
    const at = at0(next.key.range[0]);
    return write(at, at, `${key}:\n`, "  ", "\n");
  }
  const lead = !text.trim() ? "" : (text.endsWith("\n") ? "" : "\n") + (/\n\s*\n$/.test(text) || !text.trim() ? "" : "\n");
  return write(text.length, text.length, `${lead}${key}:\n`, "  ");
}
