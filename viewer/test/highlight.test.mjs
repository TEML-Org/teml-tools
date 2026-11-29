// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for highlight.mjs, the syntax colours in the viewer's editor.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { highlight, names } from "../highlight.mjs";

const spec = f => new URL("../../spec/Examples/" + f, import.meta.url).pathname;
const text = html => html.replace(/<[^>]+>/g, "").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const colour = (src, model = parse(src).model) => highlight(src, names(model));

test("the coloured text is the source, character for character, for every example", () => {
  const files = ["hotel.teml.yaml", "user-sketch.teml.yaml", "user-compliant.teml.yaml",
    ...fs.readdirSync(spec("features")).filter(f => f.endsWith(".yaml")).map(f => "features/" + f), ...fs.readdirSync(spec("hotel-split")).filter(f => f.endsWith(".yaml")).map(f => "hotel-split/" + f)];
  for (const f of files) {
    const src = fs.readFileSync(spec(f), "utf8");
    assert.equal(text(colour(src)), src, f);
  }
  // Odd input too: broken YAML, unclosed quotes and flows, tabs, markup.
  for (const src of ["a: \"open", "x: [a, {b: 'c", "\t- <b>&amp;</b>: #x", "- - :", "#", ""]) assert.equal(text(highlight(src)), src);
});

test("names are tinted by their kind, defined or referenced", () => {
  const html = colour(fs.readFileSync(spec("hotel.teml.yaml"), "utf8"));
  assert.match(html, /<span class="n n-evt">RoomBooked<\/span><span class="p">:<\/span>/);
  assert.match(html, /<span class="p">\{<\/span> <span class="kw">screen<\/span><span class="p">:<\/span> <span class="n n-screen">RoomSearch<\/span> <span class="p">\}<\/span>/);
  assert.match(html, /<span class="kw">agg<\/span><span class="p">:<\/span> <span class="n n-agg">BookingAgg<\/span>/);
  assert.match(html, /<span class="n n-view">RoomAvailability<\/span>/);
  assert.match(html, /<span class="n n-todo">PaymentsToRequest<\/span>/);
  assert.match(html, /<span class="n n-auto">PaymentRequester<\/span>/);
  assert.match(html, /<span class="n n-sys">PaymentProvider<\/span>/);
  assert.match(html, /<span class="n n-type">AvailableRoom\[\]<\/span>/);
});

test("a slice's heading is the slice, and its command's name elsewhere is the command", () => {
  const src = "slices:\n  - AddUser:\n      command:\n        AddUser: { id: g }\n      events: [AddedUser]\n";
  const html = colour(src, { slices: [{ kind: "change", name: "AddUser", command: { name: "AddUser" }, events: [{ name: "AddedUser" }] }] });
  const lines = html.split("\n");
  assert.match(lines[1], /<span class="n n-slice">AddUser<\/span>/);
  assert.match(lines[3], /<span class="n n-cmd">AddUser<\/span>/);
  assert.match(lines[3], /<span class="key">id<\/span>/);
  assert.match(lines[4], /<span class="n n-evt">AddedUser<\/span>/);
});

test("keywords, props, types, values and comments", () => {
  const html = highlight("aggs:\n  - UserAgg:\n      id: g   # the key\n      tags: s[]\n      count: 3\n      ok: true\n      note: \"hi\"\n");
  assert.match(html, /^<span class="kw">aggs<\/span>/);
  assert.match(html, /<span class="key">id<\/span><span class="p">:<\/span> <span class="type">g<\/span>   <span class="cmt"># the key<\/span>/);
  assert.match(html, /<span class="type">s\[\]<\/span>/);
  assert.match(html, /<span class="num">3<\/span>/);
  assert.match(html, /<span class="lit">true<\/span>/);
  assert.match(html, /<span class="str">"hi"<\/span>/);
});

test("names() is empty without a model", () => {
  assert.equal(names(null).size, 0);
});
