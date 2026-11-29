// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Tests for diff.mjs and `teml diff`. test/diff/ holds a before/after pair with one change of
// each kind, and expected.md, the Markdown it must produce (without the board links).
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import zlib from "zlib";
import { spawnSync } from "child_process";
import { parse } from "../teml-core.mjs";
import { diff, toMarkdown, propChanges } from "../diff.mjs";

const here = f => new URL(f, import.meta.url).pathname;
const read = f => fs.readFileSync(here(f), "utf8");
const model = f => parse(read(f)).model;
const cli = process.env.TEML_CLI ? fs.realpathSync(process.env.TEML_CLI) : here("../teml.mjs");
const teml = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });

test("the before/after pair produces the expected Markdown", () => {
  const md = toMarkdown(diff(model("diff/before.teml.yaml"), model("diff/after.teml.yaml")), { title: "TEML changes in after.teml.yaml" });
  assert.equal(md, read("diff/expected.md"));
});

test("each kind of change is found", () => {
  const r = diff(model("diff/before.teml.yaml"), model("diff/after.teml.yaml"));
  const by = n => r.slices.find(s => s.name === n);
  assert.equal(by("CheckIn").change, "added");
  assert.equal(by("ArchiveBooking").change, "removed");
  assert.deepEqual(by("BookRoom").details, ["status: InDev → Completed", "trigger: screen RoomSearch → screen Kiosk", "events added: `RoomHeld`",
    "event `RoomBooked`: props added `nights` (int); changed type `roomNumber` s → int", "view update `Rooms`: properties added `floor`"]);
  assert.deepEqual(by("CancelByPhone").details, ["status: Planned → Declined", "why declined: Guests cancel online."]);
  assert.deepEqual(by("BrowseRooms").details, ["read by added: screen Kiosk"]);
  assert.equal(r.reordered, true);
  assert.deepEqual(r.sections.map(c => c.section), ["screens", "views"]);
  assert.deepEqual(r.sections.find(c => c.section === "views").details, ["`Rooms`: props added `floor` (int)"]);
});

test("the same model has no changes, and a renamed slice is one removed and one added", () => {
  const m = model("../../spec/Examples/hotel.teml.yaml");
  assert.match(toMarkdown(diff(m, m)), /No changes to the model\./);
  const renamed = parse(read("diff/before.teml.yaml").replace("ArchiveBooking", "ArchiveOldBooking")).model;
  assert.deepEqual(diff(model("diff/before.teml.yaml"), renamed).slices.map(s => `${s.change} ${s.name}`),
    ["added ArchiveOldBooking", "removed ArchiveBooking"]);
});

test("a new file lists every slice as added", () => {
  const r = diff(null, model("../../spec/Examples/hotel.teml.yaml"));
  assert.equal(r.slices.length, 15);
  assert.ok(r.slices.every(s => s.change === "added"));
});

test("teml diff links open each version in the viewer", () => {
  const r = teml("diff", here("diff/before.teml.yaml"), here("diff/after.teml.yaml"));
  assert.equal(r.status, 0);
  const links = [...r.stdout.matchAll(/\[(before|after)\]\(https:\/\/tools\.teml\.org\/#m=([\w-]+)(?:&b=([\w-]+))?\)/g)];
  assert.deepEqual(links.map(l => l[1]), ["before", "after"]);
  // The viewer decodes #m= (and the base, &b=) as base64url, then raw inflate.
  const text = s => zlib.inflateRawSync(Buffer.from(s, "base64url")).toString();
  assert.equal(text(links[0][2]), read("diff/before.teml.yaml"));
  assert.equal(links[0][3], undefined);
  assert.equal(text(links[1][2]), read("diff/after.teml.yaml"));
  assert.equal(text(links[1][3]), read("diff/before.teml.yaml"));
  assert.ok(r.stdout.endsWith(read("diff/expected.md").replace(/^### .*\n\n/, "")), "same body as expected.md");
});

test("teml diff handles a missing side, unreadable YAML and a model too large to link", () => {
  const hotel = here("../../spec/Examples/hotel.teml.yaml");
  const added = teml("diff", "/dev/null", hotel);
  assert.match(added.stdout, /^### TEML changes in .*hotel\.teml\.yaml\n\nBoards: before \(none\) · \[after\]/);
  assert.match(added.stdout, /\*\*Slices:\*\* 15 added/);
  const broken = teml("diff", hotel, here("fixtures/yaml-syntax.teml.yaml"));
  assert.equal(broken.status, 0);
  assert.match(broken.stdout, /yaml-syntax\.teml\.yaml` could not be read as YAML \(line \d+: /);
  assert.match(broken.stdout, /\*\*Slices:\*\* 15 removed/);
  // Random names don't compress, so this model's link is longer than a comment can hold.
  const big = here("diff/") + "../../../out/big.teml.yaml";
  fs.mkdirSync(here("../../out"), { recursive: true });
  fs.writeFileSync(big, "slices:\n" + Array.from({ length: 1500 }, () => `  - S${Math.random().toString(36).slice(2)}: { events: [ E${Math.random().toString(36).slice(2)} ] }\n`).join(""));
  assert.match(teml("diff", "/dev/null", big).stdout, /after \(too large to link\)/);
});

test("teml diff needs two files", () => {
  for (const args of [["diff"], ["diff", "a"], ["diff", "a", "b", "c"], ["diff", "a", "b", "--title"]]) {
    const r = teml(...args);
    assert.equal(r.status, 2, args.join(" "));
  }
});

test("prop changes name what was added, removed and retyped", () => {
  assert.equal(propChanges({ id: "g", note: "s", age: "s" }, { id: "g", age: "int", lateFee: "dec" }),
    "props added `lateFee` (dec); removed `note`; changed type `age` s → int");
  assert.equal(propChanges(null, { id: "g" }), "props added `id` (g)");
  assert.equal(propChanges({ a: "s", b: "s" }, { b: "s", a: "s" }), "props reordered");
  // Sketch props are lists of names, and view updates list the properties they touch.
  assert.equal(propChanges(["id", "name"], { id: "g", name: "s" }), "props changed type `id` untyped → g, `name` untyped → s");
  assert.equal(propChanges(["free"], ["free", "floor"], "properties"), "properties added `floor`");
  assert.equal(propChanges("id name", { id: "g" }), "props changed");
});

test("diff says when a slice becomes existing", () => {
  const doc = v => parse(`slices:\n  - Add:\n      events: [Added]\n${v}`).model;
  assert.deepEqual(diff(doc(""), doc("      existing: true\n")).slices[0].details, ["now marked existing (already built)"]);
  assert.deepEqual(diff(doc("      existing: true\n"), doc("")).slices[0].details, ["no longer marked existing"]);
});

test("diff says when a slice's user story is added, changed or removed", () => {
  const doc = v => parse(`slices:\n  - Add:\n      events: [Added]\n${v}`).model;
  assert.deepEqual(diff(doc(""), doc("      userStory: As a user, I want this\n")).slices[0].details, ["user story added"]);
  assert.deepEqual(diff(doc("      userStory: As a user, I want this\n"), doc("      userStory: As a user, I want that\n")).slices[0].details, ["user story changed"]);
  assert.deepEqual(diff(doc("      userStory: As a user, I want this\n"), doc("")).slices[0].details, ["user story removed"]);
});

test("diff lists meta changes key by key", () => {
  const doc = v => parse(`slices:\n  - Add:\n      events: [Added]\n      meta: ${v}\n`).model;
  assert.deepEqual(diff(doc("{ Story: A-1, Points: 3, Dev: Ana }"), doc("{ Story: A-1, Points: 5, Due: 2026-11-14 }")).slices[0].details,
    ["meta Points: 3 → 5", "meta Due: 2026-11-14", "meta Dev removed"]);
});

test("diff names the triggers added to a slice (§12.5)", () => {
  const doc = t => parse(`slices:\n  - Open:\n      trigger: ${t}\n      events: [Opened]\n`).model;
  const { slices } = diff(doc("{ screen: Web }"), doc("[{ screen: Web }, { screen: Desk }]"));
  assert.deepEqual(slices[0].details, ["triggers: screen Web → screen Web, screen Desk"]);
});
