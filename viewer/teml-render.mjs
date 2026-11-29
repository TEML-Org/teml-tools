#!/usr/bin/env node
// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// teml-render: draws a TEML model's board as SVG, in Node with no browser, the same SVG the
// viewer's export button writes. `npm run render-cli` bundles it into out/teml-render.mjs,
// which tools.teml.org serves:
//   curl -fsSLO https://tools.teml.org/teml-render.mjs && node teml-render.mjs model.teml.yaml -o board.svg
import fs from "fs";
import { parseFile, problemLine } from "../core/files.mjs";
import { toSVG } from "./board/board.js";

const USAGE = `Usage: teml-render <file> [-o out.svg]

Write the board as SVG, to stdout without -o. Problems go to stderr; a document with
errors still draws. A model split across files (include) is read from its root file.`;

const fail = msg => { console.error(`teml-render: ${msg}`); process.exit(2); };

const args = process.argv.slice(2);
if (["help", "--help", "-h"].includes(args[0])) { console.log(USAGE); process.exit(0); }
const o = args.indexOf("-o"), out = o >= 0 ? args[o + 1] : null;
if (o >= 0 && !out) fail("-o needs a file name");
const files = o >= 0 ? args.filter((a, i) => i !== o && i !== o + 1) : args;
if (files.length !== 1) fail("needs exactly one file\n\n" + USAGE);
let parsed;
try { parsed = parseFile(files[0]); } catch (e) { fail(e.message); }
const { model, problems } = parsed;
for (const p of problems) console.error(problemLine(files[0], p));
if (!model) fail(`${files[0]}: not drawn, because the YAML could not be read`);
const svg = toSVG(model);
if (out) fs.writeFileSync(out, svg); else process.stdout.write(svg + "\n");
