// Tests for the board layout in board/board.js, against the acceptance criteria in issue #2.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../teml-core.mjs";
import { layout, toSVG, findSlices } from "../board/board.js";

const here = f => new URL(f, import.meta.url).pathname;
const read = f => fs.readFileSync(f, "utf8");
const hotel = read(here("../spec/Examples/hotel.teml.yaml"));
const placed = L => L.notes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y)) && L.lanes.every(l => Number.isFinite(l.y));
const laneOf = (L, kind, name) => L.notes.find(n => n.kind === kind && n.name === name)?.lane;

const files = ["../spec/Examples/", "../spec/Examples/features/", "fixtures/"]
  .flatMap(d => fs.readdirSync(here(d)).filter(f => f.endsWith(".yaml")).map(f => here(d + f)));
for (const file of files) test(`layout of ${file.split("/").pop()} places every sticky`, () => {
  const { model } = parse(read(file));
  if (model) assert.ok(placed(layout(model)));
});

test("hotel: 15 slices, 4 actor lanes, a Payment Provider lane, 3 aggregate lanes", () => {
  const L = layout(parse(hotel).model), ids = L.lanes.map(l => l.id);
  assert.equal(parse(hotel).model.slices.length, 15);
  assert.deepEqual(ids.filter(l => l.startsWith("actor:")), ["actor:Guest", "actor:Manager", "actor:FrontDesk", "actor:Housekeeping"]);
  assert.deepEqual(ids.filter(l => l.startsWith("sys:")), ["sys:PaymentProvider"]);
  assert.deepEqual(ids.filter(l => l.startsWith("agg:")), ["agg:GuestAgg", "agg:RoomAgg", "agg:BookingAgg"]);
});

test("in every view slice, readers are drawn to the right of the read model", () => {
  for (const file of files) {
    const { model } = parse(read(file));
    if (!model) continue;
    for (const e of layout(model).edges.filter(e => e.t === "read")) assert.ok(e.b.x > e.a.x + 140, `${file}: ${e.b.name}`);
  }
});

test("hotel: read models an automation works from are drawn as to-do lists", () => {
  const L = layout(parse(hotel).model), names = kind => [...new Set(L.notes.filter(n => n.kind === "view" && !!n.todo === kind).map(n => n.name))].sort();
  assert.deepEqual(names(true), ["ConfirmationsToSend", "PaymentsToRequest"]);
  assert.ok(names(false).includes("RoomAvailability"));
  const svg = toSVG(parse(hotel).model);
  assert.match(svg, />TO-DO LIST</);
  assert.match(svg, />VIEW</);
});

test("find a slice: by name first, ignoring case and spaces, then by what is in it", () => {
  const M = parse(hotel).model, names = q => findSlices(M, q).map(m => m.name);
  assert.equal(names("book room")[0], "BookRoom");
  // A name that starts with it, then names that contain it, then a slice holding a match.
  assert.deepEqual(names("payment"), ["PaymentTodo", "RequestPayment", "RecordPayment", "BookRoom"]);
  const via = findSlices(M, "room booked").find(m => m.via);
  assert.equal(via?.via, "Event Room Booked");
  assert.deepEqual(findSlices(M, "  "), []);
  assert.deepEqual(findSlices(M, "zzzz"), []);
});

test("find a slice: by a meta value, such as a story number or an epic", () => {
  const M = parse(hotel).model;
  assert.deepEqual(findSlices(M, "hotel-12"), [{ index: M.slices.findIndex(s => s.name === "BookRoom"), name: "BookRoom", via: "Story HOTEL-12" }]);
});

test("changing a slice's agg moves its events to that aggregate's lane", () => {
  assert.equal(laneOf(layout(parse(hotel).model), "evt", "RoomCleaned"), "agg:RoomAgg");
  const moved = hotel.replace(/(MarkRoomCleaned:[\s\S]*?agg: )RoomAgg/, "$1BookingAgg");
  assert.equal(laneOf(layout(parse(moved).model), "evt", "RoomCleaned"), "agg:BookingAgg");
});

test("an undeclared aggregate is reported with its line and gets its own lane", () => {
  const broken = hotel.replace(/(MarkRoomCleaned:[\s\S]*?agg: )RoomAgg/, "$1Nope");
  const line = broken.slice(0, broken.indexOf("agg: Nope")).split("\n").length;
  const r = parse(broken);
  assert.ok(r.problems.some(p => p.level === "error" && p.line === line && p.where.endsWith(".agg")));
  const L = layout(r.model), lane = L.lanes.find(l => l.id === "agg:Nope");
  assert.ok(placed(L));
  assert.ok(lane?.undeclared);
  assert.equal(L.lanes.at(-1), lane, "undeclared aggregates come after the declared ones");
});

test("screens with an undeclared actor and undeclared systems get lanes too", () => {
  const r = parse(`apiVersion: teml.org/v-alpha-003
screens:
  - Kiosk: { actor: Ghost }
slices:
  - Order:
      agg: Cart
      trigger: { screen: Kiosk }
      events: [ Ordered: {} ]
  - Pay:
      agg: Cart
      trigger: { system: Bank }
      events: [ Paid: {} ]
`);
  const L = layout(r.model);
  assert.ok(placed(L));
  assert.deepEqual(L.lanes.filter(l => l.undeclared).map(l => l.id), ["actor:Ghost", "sys:Bank", "agg:Cart"]);
});

test("a document with no slices lays out an empty board", () => {
  for (const text of ["apiVersion: teml.org/v-alpha-003\nmetadata: { name: Empty }\n", "slices: []\n", "metadata: { name: Sketch }\n"]) {
    const L = layout(parse(text).model);
    assert.equal(L.notes.length, 0);
  }
});

test("repeated names in different slices keep distinct ids", () => {
  const r = parse(`slices:
  - A: { agg: X, events: [ Done ] }
  - B: { agg: X, events: [ Done ] }
`);
  const ids = layout(r.model).notes.map(n => n.id);
  assert.equal(new Set(ids).size, ids.length);
});

test("toSVG draws every sticky and arrow, with no unset values", () => {
  for (const file of files) {
    const { model } = parse(read(file));
    if (!model) continue;
    const L = layout(model), svg = toSVG(model);
    assert.ok(svg.startsWith('<svg xmlns="http://www.w3.org/2000/svg"'), file);
    assert.ok(svg.endsWith("</svg>"), file);
    assert.doesNotMatch(svg, /NaN|undefined|null/, file);
    assert.equal((svg.match(/<g( opacity="[\d.]+" filter="url\(#declined\)")?><rect /g) ?? []).length, L.notes.length, file);
    assert.equal((svg.match(/marker-end="url\(#arrow\)"/g) ?? []).length, L.edges.length, file);
    assert.match(svg, new RegExp(`width="${L.W}" height="${L.H}"`), file);
  }
});

test("toSVG escapes names and draws an empty model", () => {
  const svg = toSVG(parse(`slices:\n  - "A<b>&C": { agg: X, events: [ Done ] }\n`).model);
  assert.match(svg, /A&lt;b&gt;&amp;C/);
  assert.doesNotMatch(svg, /<b>/);
  assert.match(toSVG(parse("metadata: { name: Empty }\n").model), /<\/svg>$/);
});

test("a declined slice is drawn faded and struck through, with its reason in the panel", () => {
  const { model } = parse(read(here("../spec/Examples/user-compliant.teml.yaml")));
  const i = model.slices.findIndex(s => s.status === "Declined");
  assert.ok(i >= 0);
  const L = layout(model), svg = toSVG(model);
  const faded = (svg.match(/<g opacity="0.35" filter="url\(#declined\)"><rect /g) ?? []).length;
  assert.equal(faded, L.notes.filter(n => n.slice === i).length);
  assert.match(svg, /text-decoration="line-through">Delete User</);
  assert.match(svg, />DECLINED</);
});

test("slice metadata grows the headings to the longest list, and draws in the export", () => {
  const doc = meta => parse(`slices:\n  - A:\n      events: [E1]\n${meta}  - B:\n      events: [E2]\n`).model;
  const plain = layout(doc("")), withMeta = layout(doc("      meta: { Story: LIB-42, Link: https://x.example/LIB-42, Points: 3 }\n"));
  assert.equal(withMeta.headH - plain.headH, 3 * 16 + 8);
  assert.equal(withMeta.lanes[0].y, withMeta.headH);
  const svg = toSVG(doc("      meta: { Story: LIB-42, Link: https://x.example/LIB-42 }\n"));
  assert.match(svg, />LIB-42</);
  assert.match(svg, />x\.example\/LIB-42</);
});

test("callers from calls (§12.8): drawn into the slice whose api they call, beside or instead of the trigger", () => {
  const L = layout(parse(read(here("../spec/Examples/features/api-calls.teml.yaml"))).model);
  const calls = L.notes.filter(n => n.call);
  assert.deepEqual(calls.map(n => `${n.id} ${n.kind} ${n.name}`), ["2:call:0 automation ShipmentBooker", "3:call:0 system Carrier"]);
  for (const c of calls) {
    assert.equal(c.sub, 0, "no trigger, so the caller takes its place");
    assert.ok(L.edges.some(e => e.a === c && e.b.id === `${c.slice}:cmd`));
  }
  // The hotel's callers are all its triggers, so nothing is drawn twice.
  assert.equal(layout(parse(hotel).model).notes.filter(n => n.call).length, 0);
  // A second caller sits beside the trigger.
  const two = parse(`apiVersion: teml.org/v-alpha-003
metadata: { name: Two }
screens: [ { A: { calls: [POST /x] } }, { B: { calls: [POST /x] } } ]
slices:
  - X: { trigger: { screen: A }, api: POST /x, events: [ { Xed: { id: g } } ] }
`).model;
  const n = layout(two).notes.find(x => x.call);
  assert.deepEqual([n.name, n.sub], ["B", 1]);
});
