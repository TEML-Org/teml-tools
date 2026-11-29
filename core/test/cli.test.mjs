// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Tests for the teml command (teml.mjs), run as a process the way CI runs it.
// TEML_CLI=out/teml.mjs runs them against the bundle instead of the source.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import zlib from "zlib";
import { spawnSync } from "child_process";
import { parse } from "../teml-core.mjs";
import { toSVG } from "../../viewer/board/board.js";
// The model without the file each item is written in, which differs between a split model and one file.
const unwritten = m => JSON.parse(JSON.stringify(m, (k, v) => (k === "file" ? undefined : v)));

const here = f => new URL(f, import.meta.url).pathname;
const cli = process.env.TEML_CLI ? fs.realpathSync(process.env.TEML_CLI) : here("../teml.mjs");
const teml = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const hotel = here("../../spec/Examples/hotel.teml.yaml"), sketch = here("../../spec/Examples/user-sketch.teml.yaml");

test("check passes a clean document and exits 0", () => {
  const r = teml("check", hotel);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /hotel\.teml\.yaml \(compliant\): 0 errors, 0 warnings/);
});

test("check reports each error as file:line and exits 1", () => {
  const f = here("fixtures/bad-reference.teml.yaml"), r = teml("check", f, sketch);
  assert.equal(r.status, 1);
  assert.ok(r.stdout.includes(`${f}:18: error E3 slices.AddRoom.agg: no aggs entry named Nope`));
  assert.match(r.stdout, /user-sketch\.teml\.yaml \(sketch\): 0 errors, \d+ warnings/);
});

test("check exits 0 for a sketch with only warnings", () => {
  assert.equal(teml("check", sketch).status, 0);
});

test("render writes the same SVG as the board's export", () => {
  const out = fs.mkdtempSync(os.tmpdir() + "/teml-") + "/hotel.svg";
  const r = teml("render", hotel, "-o", out);
  assert.equal(r.status, 0);
  assert.equal(fs.readFileSync(out, "utf8"), toSVG(parse(fs.readFileSync(hotel, "utf8")).model));
});

test("render writes to stdout without -o, with problems on stderr", () => {
  const r = teml("render", sketch);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.startsWith("<svg "));
  assert.match(r.stderr, /warning/);
});

test("render refuses YAML it can't read", () => {
  const r = teml("render", here("fixtures/yaml-syntax.teml.yaml"));
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /not drawn/);
});

test("bad usage exits 2 with a message", () => {
  for (const args of [["nope"], ["check"], ["render"], ["render", hotel, "-o"], ["render", hotel, sketch], ["diff", hotel], ["diff", hotel, hotel, "--title"], ["check", "missing.yaml"]]) {
    const r = teml(...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^teml: /, args.join(" "));
  }
});

test("version names the TEML version", () => {
  assert.match(teml("version").stdout, /^teml \S+, for teml\.org\/v-beta-001 and teml\.org\/v-alpha-003\n$/);
});

// ---- parts (spec §3.2) ----
const split = here("../../spec/Examples/hotel-split/hotel.teml.yaml");

test("check and render read a model's parts from beside its root", () => {
  assert.match(teml("check", split).stdout, /hotel-split\/hotel\.teml\.yaml \(compliant\): 0 errors, 0 warnings/);
  assert.equal(teml("render", split).stdout, teml("render", hotel).stdout);
});

test("check names the part a problem is in, and a part it can't read", () => {
  const dir = fs.mkdtempSync(os.tmpdir() + "/teml-");
  fs.cpSync(here("../../spec/Examples/hotel-split/"), dir, { recursive: true });
  const hk = dir + "/housekeeping.teml.yaml";
  fs.writeFileSync(hk, fs.readFileSync(hk, "utf8").replace("agg: RoomAgg", "agg: Nope"));
  let r = teml("check", dir + "/hotel.teml.yaml");
  assert.equal(r.status, 1);
  assert.match(r.stdout, new RegExp(`^${hk}:\\d+: error E3 slices\\.MarkRoomCleaned\\.agg: no aggs entry named Nope$`, "m"));
  fs.rmSync(hk);
  r = teml("check", dir + "/hotel.teml.yaml");
  assert.match(r.stdout, /hotel\.teml\.yaml:\d+: error E8 include\[2\]: housekeeping\.teml\.yaml cannot be read/);
});

test("diff of a model with parts links one merged document", () => {
  const r = teml("diff", hotel, split);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /No changes|no changes/i);
  const m = r.stdout.match(/#m=([A-Za-z0-9_-]+)&b=/);
  const text = zlib.inflateRawSync(Buffer.from(m[1], "base64url")).toString();
  assert.ok(!text.includes("include:"));
  assert.deepEqual(unwritten(parse(text).model), unwritten(parse(fs.readFileSync(hotel, "utf8")).model));
});
