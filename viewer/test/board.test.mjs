// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Tests for the board layout in board/board.js, against the acceptance criteria in issue #2.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { layout, toSVG, findSlices, markTargets } from "../board/board.js";

const here = f => new URL(f, import.meta.url).pathname;
const read = f => fs.readFileSync(f, "utf8");
const hotel = read(here("../../spec/Examples/hotel.teml.yaml"));
const placed = L => L.notes.every(n => Number.isFinite(n.x) && Number.isFinite(n.y)) && L.lanes.every(l => Number.isFinite(l.y));
const laneOf = (L, kind, name) => L.notes.find(n => n.kind === kind && n.name === name)?.lane;

const files = ["../../spec/Examples/", "../../spec/Examples/features/", "../../core/test/fixtures/"]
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

test("find a slice: by words in its user story, after names and meta", () => {
  const M = parse(hotel).model, at = n => M.slices.findIndex(s => s.name === n);
  assert.deepEqual(findSlices(M, "somewhere to stay"), [{ index: at("BookRoom"), name: "BookRoom", via: "User story “…somewhere to stay.”" }]);
  assert.deepEqual(findSlices(M, "as a guest"), [
    { index: at("BrowseRooms"), name: "BrowseRooms", via: "User story “As a guest, I want to see which rooms are free…”" },
    { index: at("BookRoom"), name: "BookRoom", via: "User story “As a guest, I want to book a room for the nights…”" },
  ]);
  assert.equal(findSlices(M, "guest")[0].via, undefined, "a name match still comes first");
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
  const { model } = parse(read(here("../../spec/Examples/user-compliant.teml.yaml")));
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

test("marks go on a slice's heading, or on a sticky chosen by element or by name", () => {
  const M = parse(hotel).model, i = M.slices.findIndex(s => s.name === "CheckIn");
  assert.deepEqual(markTargets(M, [
    { slice: "CheckIn", count: 2, label: "Accepted", tone: "good", say: "open comments" },
    { slice: "CheckIn", element: "cmd", count: 1 },
    { slice: "CheckIn", name: "GuestCheckedIn", count: 3 },
    { slice: "CheckIn", name: "FrontDeskConsole", count: 1, label: "only on headings" },
  ]), [
    { id: `slice:${i}`, count: 2, label: "Accepted", tone: "good", say: "open comments" },
    { id: `${i}:cmd`, count: 1, label: "", tone: "", say: "" },
    { id: `${i}:evt:0`, count: 3, label: "", tone: "", say: "" },
    { id: `${i}:trig`, count: 1, label: "", tone: "", say: "" },
  ]);
  // Not on the board: an unknown slice, a sticky the slice doesn't draw, an element it hasn't.
  assert.deepEqual(markTargets(M, [{ slice: "Nope", count: 1 }, { slice: "CheckIn", name: "Nope", count: 1 }, { slice: "CheckIn", element: "evt:9" }]), []);
  assert.deepEqual(markTargets(M, null), []);
});

test("a slice with several triggers draws each in its lane, with an arrow to the command (§12.5, Appendix C)", () => {
  const M = parse([
    "actors: [{ Customer: {} }, { SupportAgent: {} }]",
    "screens: [{ HelpPage: { actor: Customer } }, { AgentConsole: { actor: SupportAgent } }]",
    "systems: [{ EmailGateway: {} }]",
    "slices:",
    "  - OpenTicket:",
    "      trigger: [{ screen: HelpPage }, { screen: AgentConsole }, { system: EmailGateway }]",
    "      events: [TicketOpened]",
  ].join("\n")).model;
  const L = layout(M);
  const trigs = L.notes.filter(n => n.slice === 0 && ["screen", "system"].includes(n.kind));
  assert.deepEqual(trigs.map(n => [n.id, n.name, n.lane]), [
    ["0:trig", "HelpPage", "actor:Customer"], ["0:trig:1", "AgentConsole", "actor:SupportAgent"], ["0:trig:2", "EmailGateway", "sys:EmailGateway"]]);
  const cmd = L.notes.find(n => n.id === "0:cmd");
  // The lowest trigger points straight down; the others go down the side, so they don't read as a chain.
  assert.deepEqual(trigs.map(t => L.edges.find(e => e.a === t && e.b === cmd)?.t), ["side", "side", "down"]);
  assert.ok(placed(L));
  assert.ok(toSVG(M).includes("Email Gateway"));
});
