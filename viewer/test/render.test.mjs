// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for teml-render (teml-render.mjs), run as a process the way CI runs it.
// TEML_RENDER=out/teml-render.mjs runs them against the bundle instead of the source.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import os from "os";
import { spawnSync } from "child_process";
import { parse } from "../../core/teml-core.mjs";
import { toSVG } from "../board/board.js";

const here = f => new URL(f, import.meta.url).pathname;
const cli = process.env.TEML_RENDER ? fs.realpathSync(process.env.TEML_RENDER) : here("../teml-render.mjs");
const render = (...args) => spawnSync(process.execPath, [cli, ...args], { encoding: "utf8" });
const hotel = here("../../spec/Examples/hotel.teml.yaml"), sketch = here("../../spec/Examples/user-sketch.teml.yaml");
const split = here("../../spec/Examples/hotel-split/hotel.teml.yaml");

test("writes the same SVG as the board's export", () => {
  const out = fs.mkdtempSync(os.tmpdir() + "/teml-") + "/hotel.svg";
  const r = render(hotel, "-o", out);
  assert.equal(r.status, 0);
  assert.equal(fs.readFileSync(out, "utf8"), toSVG(parse(fs.readFileSync(hotel, "utf8")).model));
});

test("writes to stdout without -o, with problems on stderr", () => {
  const r = render(sketch);
  assert.equal(r.status, 0);
  assert.ok(r.stdout.startsWith("<svg "));
  assert.match(r.stderr, /warning/);
});

test("refuses YAML it can't read", () => {
  const r = render(here("../../core/test/fixtures/yaml-syntax.teml.yaml"));
  assert.equal(r.status, 2);
  assert.equal(r.stdout, "");
  assert.match(r.stderr, /not drawn/);
});

test("reads a model's parts from beside its root", () => {
  assert.equal(render(split).stdout, render(hotel).stdout);
});

test("bad usage exits 2 with a message", () => {
  for (const args of [[], [hotel, "-o"], [hotel, sketch], ["missing.yaml"]]) {
    const r = render(...args);
    assert.equal(r.status, 2, args.join(" "));
    assert.match(r.stderr, /^teml-render: /, args.join(" "));
  }
});

test("help prints the usage", () => {
  const r = render("--help");
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^Usage: teml-render/);
});
