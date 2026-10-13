// Tests for teml-core.mjs. Run with `npm test`.
// Each fixture in fixtures/ lists the errors it must produce as "# expect: <code> line <n>" comments.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse, mergedText } from "../teml-core.mjs";

const here = f => new URL(f, import.meta.url).pathname;
const read = f => fs.readFileSync(f, "utf8");
const errors = r => r.problems.filter(p => p.level === "error").map(p => `${p.code} line ${p.line}`).sort();

const examples = ["../spec/Examples/", "../spec/Examples/features/"]
  .flatMap(d => fs.readdirSync(here(d)).filter(f => f.endsWith(".yaml")).map(f => here(d + f)));

for (const file of examples) test(`example ${file.split("/").pop()} has no errors and a model`, () => {
  const r = parse(read(file));
  assert.deepEqual(errors(r), []);
  assert.ok(r.model.slices.length > 0);
});

for (const f of fs.readdirSync(here("fixtures/"))) test(`fixture ${f}`, () => {
  const text = read(here("fixtures/" + f));
  const expected = [...text.matchAll(/^# expect: (\S+) line (\d+)$/gm)].map(m => `${m[1]} line ${m[2]}`).sort();
  assert.ok(expected.length, "fixture lists no expected errors");
  const r = parse(text);
  assert.deepEqual(errors(r), expected);
  // A broken model still draws as far as it can; only unparseable YAML has no model.
  assert.equal(r.model === null, expected.some(e => e.startsWith("YAML")));
});

test("the hotel model has the board's lanes and slices", () => {
  const { model } = parse(read(here("../spec/Examples/hotel.teml.yaml")));
  assert.equal(model.slices.length, 15);
  assert.equal(model.actors.length, 4);
  assert.deepEqual(model.systems.map(s => s.name), ["PaymentProvider"]);
  assert.equal(model.aggs.length, 3);
});

test("a sketch gets warnings, not errors", () => {
  const r = parse(read(here("../spec/Examples/user-sketch.teml.yaml")));
  assert.equal(r.model.compliant, false);
  assert.deepEqual(errors(r), []);
  assert.ok(r.problems.length > 0);
});

test("a reference moves an event to its aggregate", () => {
  const src = read(here("../spec/Examples/hotel.teml.yaml"));
  const slice = m => m.slices.find(s => s.kind === "change" && s.agg === "RoomAgg");
  const before = slice(parse(src).model);
  const after = parse(src.replace(/agg: RoomAgg\b/, "agg: BookingAgg")).model.slices.find(s => s.name === before.name);
  assert.equal(after.agg, "BookingAgg");
});

test("lineAt finds a path into the document", () => {
  const r = parse("aggs:\n  - Room: { roomId: g }\nslices:\n  - AddRoom:\n      agg: Room\n");
  assert.equal(r.lineAt(["slices", 0, "AddRoom", "agg"]).line, 5);
  assert.equal(r.lineAt(["slices", 0, "AddRoom", "missing"]).line, 5);
});

test("a YAML syntax error is reported once, not once per line after it", () => {
  const hotel = read(here("../spec/Examples/hotel.teml.yaml"));
  const r = parse(hotel.replace("slices:", "slices: [ : :"));
  assert.equal(r.model, null);
  assert.deepEqual(r.problems.map(p => p.code), ["YAML"]);
});

test("a declined slice needs a description saying why (W5)", () => {
  const doc = d => `apiVersion: teml.org/v-alpha-003\nmetadata: { name: D }\naggs:\n  - A: { id: g }\nslices:\n  - Drop:\n      agg: A\n      events:\n        - Dropped: { id: g }\n      status: Declined\n${d}`;
  const w5 = r => r.problems.filter(p => p.code === "W5").map(p => `${p.level} line ${p.line}`);
  assert.deepEqual(w5(parse(doc(""))), ["warning line 10"]);
  assert.deepEqual(w5(parse(doc("      description: Not worth it.\n"))), []);
});

// ---- parts (spec §3.2) ----
const splitDir = here("../spec/Examples/hotel-split/");
const splitRoot = read(splitDir + "hotel.teml.yaml");
const splitParts = Object.fromEntries(parse(splitRoot).include.map(p => [p, read(splitDir + p)]));

test("the split hotel example is the same model as the single file", () => {
  assert.deepEqual(parse(splitRoot).include, ["setting-up.teml.yaml", "booking.teml.yaml", "housekeeping.teml.yaml"]);
  const r = parse(splitRoot, { parts: splitParts });
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.model, parse(read(here("../spec/Examples/hotel.teml.yaml"))).model);
});

test("a problem in a part names the part and its line", () => {
  const parts = { ...splitParts, "housekeeping.teml.yaml": splitParts["housekeeping.teml.yaml"].replace("agg: RoomAgg", "agg: Nope") };
  const line = parts["housekeeping.teml.yaml"].split("\n").findIndex(l => l.includes("agg: Nope")) + 1;
  const p = parse(splitRoot, { parts }).problems;
  assert.deepEqual(p.map(x => [x.code, x.file, x.line, x.where]), [["E3", "housekeeping.teml.yaml", line, "slices.MarkRoomCleaned.agg"]]);
});

test("a name defined in two files is a duplicate (E2)", () => {
  const parts = { ...splitParts, "setting-up.teml.yaml": "aggs:\n  - RoomAgg: { id: g }\n" + splitParts["setting-up.teml.yaml"] };
  const p = parse(splitRoot, { parts }).problems.filter(x => x.code === "E2");
  assert.deepEqual(p.map(x => [x.file, x.line]), [["setting-up.teml.yaml", 2]]);
});

test("include paths and parts are checked (E8)", () => {
  const root = h => `${h}include:\n  - /abs.yaml\n  - https://x.org/a.yaml\n  - ../up.yaml\n  - a.yaml\n  - a.yaml\n  - missing.yaml\n  - header.yaml\n`;
  const parts = { "a.yaml": "slices: []\n", "header.yaml": "apiVersion: teml.org/v-alpha-003\nslices: []\n" };
  const compliant = parse(root("apiVersion: teml.org/v-alpha-003\nmetadata: { name: R }\n"), { parts });
  const e8 = r => r.problems.filter(p => p.code === "E8").map(p => `${p.level} ${p.file ?? "root"}:${p.line}`);
  assert.deepEqual(e8(compliant), ["error root:4", "error root:5", "error root:6", "error root:8", "error root:9", "error header.yaml:1"]);
  assert.deepEqual(compliant.include, ["a.yaml", "missing.yaml", "header.yaml"]);
  // The root decides: in a sketch they are warnings.
  assert.ok(e8(parse(root(""), { parts })).every(p => p.startsWith("warning")));
});

test("a part that isn't YAML is reported in that part", () => {
  const r = parse(splitRoot, { parts: { ...splitParts, "booking.teml.yaml": "slices: [ : :" } });
  assert.deepEqual(r.problems.filter(p => p.code === "YAML").map(p => p.file), ["booking.teml.yaml"]);
  assert.ok(r.model);
});

test("mergedText writes a model with parts as one document", () => {
  const text = mergedText(parse(splitRoot, { parts: splitParts }).data);
  assert.ok(!/^include:/m.test(text));
  assert.deepEqual(parse(text).problems, []);
  assert.deepEqual(parse(text).model, parse(splitRoot, { parts: splitParts }).model);
});

test("existing is read as true or false, and anything else is E5", () => {
  const doc = v => `apiVersion: teml.org/v-alpha-003\nmetadata: { name: D }\naggs:\n  - A: { id: g }\nslices:\n  - Add:\n      agg: A\n      events:\n        - Added: { id: g }\n${v}`;
  assert.equal(parse(doc("      existing: true\n")).model.slices[0].existing, true);
  assert.equal(parse(doc("")).model.slices[0].existing, false);
  assert.deepEqual(parse(doc("      existing: yes please\n")).problems.map(p => `${p.code} line ${p.line}`), ["E5 line 10"]);
});

test("meta keeps its keys in order as text, and story points to meta (§12.7)", () => {
  const doc = v => `apiVersion: teml.org/v-alpha-003\nmetadata: { name: D }\naggs:\n  - A: { id: g }\nslices:\n  - Add:\n      agg: A\n      events:\n        - Added: { id: g }\n${v}`;
  const r = parse(doc(`      meta:\n        Story: LIB-42\n        Points: 3\n        Ready: true\n        Due: "2026-11-14"\n`));
  assert.deepEqual(r.problems, []);
  assert.deepEqual(r.model.slices[0].meta, [{ key: "Story", value: "LIB-42" }, { key: "Points", value: "3" }, { key: "Ready", value: "true" }, { key: "Due", value: "2026-11-14" }]);
  const codes = v => parse(doc(v)).problems.map(p => `${p.code} line ${p.line}`);
  assert.deepEqual(codes(`      meta: [a, b]\n`), ["E5 line 10"]);
  assert.deepEqual(codes(`      meta:\n        Devs: [Ana, Bo]\n`), ["E5 line 11"]);
  const story = parse(doc(`      story: HOTEL-12\n`)).problems;
  assert.deepEqual(story.map(p => [p.code, p.message]), [["E5", "story is now written in meta, as meta: { Story: HOTEL-12 }"]]);
});

test("elements() says where each slice's stickies are written, and elementAt(line) finds them", () => {
  const doc = [
    "slices:",                                     // 1
    "  - Add:",                                    // 2
    "      trigger: { screen: Form }",             // 3
    "      command:",                              // 4
    "        AddIt: { id: g }",                    // 5
    "      events:",                               // 6
    "        - Added: { id: g }",                  // 7
    "        - Noted",                             // 8
    "      views:",                                // 9
    "        - Items: [id]",                       // 10
    "  - Show:",                                   // 11
    "      view: Items",                           // 12
    "      readBy:",                               // 13
    "        - screen: List",                      // 14
    "  - Bare",                                    // 15
    ""].join("\n");
  const r = parse(doc), els = r.elements();
  const lines = list => list.map(s => `${s.el} ${s.line}-${s.end}`);
  assert.deepEqual(lines(els[0]), ["slice 2-10", "trig 3-3", "cmd 4-5", "evt:0 7-7", "evt:1 8-8", "view:0 10-10"]);
  assert.deepEqual(lines(els[1]), ["slice 11-14", "view 12-12", "read:0 14-14"]);
  assert.deepEqual(lines(els[2]), ["slice 15-15"]);
  assert.deepEqual([2, 5, 6, 8, 12, 14, 15, 1].map(r.elementAt), [
    { index: 0, el: "slice" }, { index: 0, el: "cmd" }, { index: 0, el: "slice" }, { index: 0, el: "evt:1" },
    { index: 1, el: "view" }, { index: 1, el: "read:0" }, { index: 2, el: "slice" }, null]);
  assert.equal(parse("slices: [\n").elementAt(1), null);
});

test("elements() of a model split across files name the part, and elementAt reads the root only", () => {
  const root = "include: [more.teml.yaml]\nslices:\n  - A:\n      events:\n        - Did\n";
  const r = parse(root, { parts: { "more.teml.yaml": "slices:\n  - B:\n      events:\n        - DidB\n" } });
  assert.deepEqual(r.elements().map(l => l.map(s => `${s.el} ${s.line} ${s.file ?? "root"}`)),
    [["slice 3 root", "evt:0 5 root"], ["slice 2 more.teml.yaml", "evt:0 4 more.teml.yaml"]]);
  assert.deepEqual(r.elementAt(4), { index: 0, el: "slice" });
  assert.deepEqual(r.elementAt(2), null);
});

test("api and calls (§12.8): shapes, matching endpoints, and W6 / W7", () => {
  const doc = `apiVersion: teml.org/v-alpha-003
metadata: { name: Calls }
screens:
  - Form: { calls: [post  /orders, GET /reports, 3] }
  - Other: { calls: [POST /elsewhere] }
automations:
  - Bot: { calls: POST /x }
slices:
  - Place:
      trigger: { screen: Other }
      api: POST /orders
      events: [ { Placed: { id: g } } ]
  - Ship:
      api: POST /orders/{id}/shipment
      events: [ { Shipped: { id: g } } ]
  - Again:
      api: POST /orders/{orderId}/shipment
      events: [ { Again: { id: g } } ]
  - Bad:
      api: 5
      events: [ { Bad: { id: g } } ]
`;
  const r = parse(doc), at = code => r.problems.filter(p => p.code === code).map(p => p.where);
  assert.deepEqual(at("E5").sort(), ["automations.Bot.calls", "screens.Form.calls[2]", "slices.Bad.api"]);
  assert.deepEqual(at("E2"), ["slices.Again.api"]);
  assert.deepEqual(at("W6"), ["screens.Form.calls[0]"]);
  assert.deepEqual(at("W7"), ["slices.Place.trigger"]);
  assert.equal(r.model.slices[0].api, "POST /orders");
  assert.deepEqual(r.model.screens[0].calls, ["post  /orders", "GET /reports"]);
  assert.deepEqual(r.model.automations[0].calls, []);
});

test("a call into the model counts as a reference, and the hotel's calls agree with its triggers", () => {
  const r = parse(read(here("../spec/Examples/features/api-calls.teml.yaml")));
  assert.deepEqual(r.problems, []);
  const hotel = parse(read(here("../spec/Examples/hotel.teml.yaml")));
  assert.deepEqual(hotel.problems.filter(p => ["W6", "W7"].includes(p.code)), []);
});
