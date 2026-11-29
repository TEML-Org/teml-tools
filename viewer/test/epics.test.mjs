// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for epics.mjs: listing epics, showing one, and tagging slices with one.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { epics, epicOf, showEpic, tagSlices } from "../epics.mjs";

const hotel = fs.readFileSync(new URL("../../spec/Examples/hotel.teml.yaml", import.meta.url), "utf8");
const model = t => parse(t).model;
const SHAPES = `slices:
  - A:
      agg: X
      meta:
        Story: S-1
  - B:
      agg: Y
      meta: { Story: S-2 }
  - C: { agg: Z }
  - D:
      agg: Z   # kept
  - E:
      meta:
        epic: Old
  - F:
      meta: {}
  - G:
      agg: Z
`;

test("tagging writes Epic into every shape of slice, and keeps the rest as written", () => {
  const r = tagSlices(SHAPES, ["A", "B", "C", "D", "E", "F", "Missing"], "Online booking");
  assert.deepEqual(r.tagged, ["A", "B", "C", "D", "E", "F"]);
  assert.deepEqual(r.skipped, ["Missing"]);
  assert.equal(r.text, `slices:
  - A:
      agg: X
      meta:
        Epic: Online booking
        Story: S-1
  - B:
      agg: Y
      meta: { Epic: Online booking, Story: S-2 }
  - C: { meta: { Epic: Online booking }, agg: Z }
  - D:
      meta:
        Epic: Online booking
      agg: Z   # kept
  - E:
      meta:
        epic: Online booking
  - F:
      meta: { Epic: Online booking }
  - G:
      agg: Z
`);
  const M = model(r.text);
  assert.deepEqual(M.slices.map(epicOf), ["Online booking", "Online booking", "Online booking", "Online booking", "Online booking", "Online booking", null]);
});

test("an epic YAML would misread is quoted", () => {
  for (const e of ["Phase 2: payments", "true", "2026", "#1 priority", "Dealer offers ", "Ünïcode"]) {
    const M = model(tagSlices(SHAPES, ["A"], e).text);
    assert.equal(epicOf(M.slices[0]), e);
  }
});

test("tagging the hotel example keeps it valid, and each epic shows on its own", () => {
  const book = ["BookRoom", "RequestPayment", "RecordPayment"];
  const r = tagSlices(hotel, book, "Online booking");
  assert.deepEqual(r.tagged, book);
  const { model: M, problems } = parse(r.text);
  assert.deepEqual(problems.filter(p => p.level === "error"), []);
  assert.deepEqual(epics(M), { list: [{ name: "Online booking", count: 3 }], none: M.slices.length - 3 });
  assert.deepEqual(showEpic(M, "Online booking").slices.map(s => s.name), book);
  assert.equal(showEpic(M, "").slices.length, M.slices.length - 3);
  assert.equal(showEpic(M, null), M);
  assert.equal(showEpic(M, "Nothing").slices.length, 0);
});
