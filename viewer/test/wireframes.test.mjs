// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Tests for wireframes (spec §10.2, §12.5, §12.6, C.4): the core's checks and model, where a
// relative path leads, the board's thumbnails, the diff, and the images a page builds in.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { layout, toSVG, wireframeOf, isImage, assetKey } from "../board/board.js";
import { diff } from "../../core/diff.mjs";
import { wireframes } from "../board-data.mjs";

const here = f => new URL(f, import.meta.url).pathname;
const example = here("../../spec/Examples/features/wireframes.teml.yaml");
const source = fs.readFileSync(example, "utf8");
const errors = text => parse(text).problems.filter(p => p.level === "error").map(p => `${p.code} ${p.where}: ${p.message}`);
const slice = (M, name) => M.slices.find(s => s.name === name);
// The example with one slice's trigger replaced.
const withTrigger = t => source.replace("trigger: { screen: FrontDeskConsole }    # no wireframe here: the screen's own is shown", `trigger: ${t}`);

test("the wireframes example has no problems", () => {
  assert.deepEqual(parse(source).problems, []);
});

test("a screen trigger or reader carries its wireframe into the model", () => {
  const M = parse(source).model;
  assert.deepEqual(slice(M, "CheckIn").triggers[0], { kind: "screen", name: "FrontDeskConsole", wireframe: "wireframes/check-in.svg" });
  assert.deepEqual(slice(M, "CheckOut").triggers[0], { kind: "screen", name: "FrontDeskConsole" });
  assert.deepEqual(slice(M, "ShowArrivals").readBy, [{ kind: "screen", name: "FrontDeskConsole", wireframe: "wireframes/arrivals.svg" }]);
  assert.equal(M.screens[0].wireframe, "wireframes/front-desk.svg");
  assert.equal(M.screens[0].file, null);
  assert.equal(slice(M, "CheckIn").file, null);
});

test("E9: a wireframe only on a screen, as text, with one kind of trigger or reader", () => {
  assert.deepEqual(errors(withTrigger("{ automation: Nightly, wireframe: a.png }")).filter(e => e.startsWith("E9")),
    ["E9 slices.CheckOut.trigger.wireframe: only a screen has a wireframe"]);
  assert.deepEqual(errors(withTrigger("{ screen: FrontDeskConsole, system: Pms }")).filter(e => e.startsWith("E9")),
    ["E9 slices.CheckOut.trigger: expected one of screen:, automation: or system:"]);
  assert.deepEqual(errors(withTrigger("{ screen: FrontDeskConsole, wireframe: 3 }")), ["E9 slices.CheckOut.trigger.wireframe: must be text: a URL or a relative path"]);
  assert.deepEqual(errors(withTrigger("{ screen: FrontDeskConsole, picture: a.png }")), ["E10 slices.CheckOut.trigger.picture: unknown key picture"]);
  assert.deepEqual(errors(withTrigger("{ wireframe: a.png }")), ["E9 slices.CheckOut.trigger: expected one of screen:, automation: or system:"]);
  const reader = source.replace("        - screen: FrontDeskConsole\n          wireframe", "        - automation: Nightly\n          wireframe");
  assert.ok(errors(reader).includes("E9 slices.ShowArrivals.readBy[0].wireframe: only a screen has a wireframe"));
});

test("a reader with a wireframe is still one of the slice's elements, for following the source", () => {
  const { elements } = parse(source), [show] = elements();
  assert.deepEqual(show.map(e => e.el), ["slice", "view", "read:0"]);
});

test("each screen and slice knows the part it is written in", () => {
  const root = "apiVersion: teml.org/v-alpha-003\nmetadata: { name: Split }\ninclude: [desk/front.teml.yaml]\n";
  const part = fs.readFileSync(example, "utf8").split("\n").filter(l => !/^(apiVersion|metadata|  name|  description):?/.test(l)).join("\n");
  const { model: M, problems } = parse(root, { parts: { "desk/front.teml.yaml": part } });
  assert.deepEqual(problems.filter(p => p.level === "error"), []);
  assert.equal(M.screens[0].file, "desk/front.teml.yaml");
  const wf = wireframeOf(M, slice(M, "CheckIn"), slice(M, "CheckIn").triggers[0]);
  assert.deepEqual(wf, { path: "wireframes/check-in.svg", file: "desk/front.teml.yaml", own: true });
  assert.equal(assetKey(wf.path, wf.file), "desk/wireframes/check-in.svg");
});

test("a slice's own wireframe is shown, and otherwise the screen's", () => {
  const M = parse(source).model, of = n => wireframeOf(M, slice(M, n), slice(M, n).kind === "view" ? slice(M, n).readBy[0] : slice(M, n).triggers[0]);
  assert.equal(of("CheckIn").path, "wireframes/check-in.svg");
  assert.equal(of("ShowArrivals").path, "wireframes/arrivals.svg");
  assert.deepEqual(of("CheckOut"), { path: "wireframes/front-desk.svg", file: null, own: false });
  const hotel = parse(fs.readFileSync(here("../../spec/Examples/hotel.teml.yaml"), "utf8")).model;
  assert.equal(wireframeOf(hotel, hotel.slices[0], { kind: "automation", name: "X" }), null);
});

test("images and links, and where a relative path leads from the root file's folder", () => {
  assert.ok(isImage("wireframes/a.PNG") && isImage("https://e.com/a.svg?v=2") && isImage("data:image/png;base64,AAA"));
  assert.ok(!isImage("https://figma.com/file/abc") && !isImage("notes.pdf"));
  assert.equal(assetKey("wireframes/a.svg", null), "wireframes/a.svg");
  assert.equal(assetKey("./a/../b.svg", "parts/p.yaml"), "parts/b.svg");
  assert.equal(assetKey("../shared/a.svg", null), "../shared/a.svg");
  assert.equal(assetKey("../a.svg", "parts/p.yaml"), "a.svg");
  assert.equal(assetKey("https://e.com/a.svg", null), null);
  assert.equal(assetKey("/a.svg", null), null);
});

test("with thumbnails, screens with a picture and their lane grow; the export stays as it was", () => {
  const M = parse(source).model, flat = layout(M), tall = layout(M, { thumbs: true });
  const screens = L => L.notes.filter(n => n.kind === "screen");
  assert.ok(screens(flat).every(n => n.h === 54 && !n.thumb));
  assert.ok(screens(tall).every(n => n.h === 54 + 84 && n.thumb));
  const lane = L => L.lanes.find(l => l.id === "actor:FrontDesk");
  assert.equal(lane(tall).h - lane(flat).h, 84);
  assert.equal(tall.H - flat.H, 84);
  // An arrow from a screen leaves from its bottom.
  const down = tall.edges.find(e => e.t === "down" && e.a.kind === "screen");
  assert.match(toSVG(M), /<svg /);
  assert.ok(!/<image/.test(toSVG(M)));
  assert.equal(down.a.h, 138);
});

test("a wireframe that is a link doesn't grow its screen", () => {
  const M = parse(source.replace("wireframes/check-in.svg", "https://figma.com/file/abc")).model;
  const n = layout(M, { thumbs: true }).notes.find(n => n.id === "1:trig");
  assert.equal(n.wf.path, "https://figma.com/file/abc");
  assert.equal(n.thumb, false);
});

test("the diff lists a slice's wireframe added, changed or removed", () => {
  const before = parse(source).model;
  const after = source.replace("wireframes/check-in.svg", "wireframes/check-in-2.svg")
    .replace("trigger: { screen: FrontDeskConsole }    #", "trigger: { screen: FrontDeskConsole, wireframe: wireframes/check-out.svg }    #")
    .replace("          wireframe: wireframes/arrivals.svg   # the console showing today's arrivals\n", "");
  const d = diff(before, parse(after).model), by = n => d.slices.find(s => s.name === n)?.details;
  assert.deepEqual(by("CheckIn"), ["wireframe: wireframes/check-in.svg → wireframes/check-in-2.svg"]);
  assert.deepEqual(by("CheckOut"), ["wireframe added: wireframes/check-out.svg"]);
  assert.deepEqual(by("ShowArrivals"), ["wireframe on screen FrontDeskConsole removed"]);
});

test("a page builds in the wireframes beside an example, by their path", () => {
  const assets = wireframes(example);
  assert.deepEqual(Object.keys(assets).sort(), ["wireframes/arrivals.svg", "wireframes/check-in.svg", "wireframes/front-desk.svg"]);
  assert.match(assets["wireframes/check-in.svg"], /^data:image\/svg\+xml;base64,/);
  assert.deepEqual(Object.keys(wireframes(here("../../spec/Examples/hotel.teml.yaml"))), ["wireframes/room-search.svg"]);
});
