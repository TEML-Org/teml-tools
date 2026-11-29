// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Builds tools.teml.org into one folder: the viewer at /, /teml-board.js for pages that
// embed boards, /teml.mjs, the teml command for CI, and /teml-render.mjs,
// which draws boards as SVG. Usage: node viewer/build-site.mjs [out/site]
import fs from "fs";
import { execFileSync } from "child_process";
const script = f => new URL(f, import.meta.url).pathname;
const out = process.argv[2] ?? "out/site";
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
execFileSync("node", [script("./build-viewer.mjs"), `${out}/index.html`], { stdio: "inherit" });
execFileSync("node", [script("./build.mjs"), `${out}/teml-board.js`], { stdio: "inherit" });
execFileSync("node", [script("../core/build-cli.mjs"), `${out}/teml.mjs`], { stdio: "inherit" });
execFileSync("node", [script("./build-render.mjs"), `${out}/teml-render.mjs`], { stdio: "inherit" });
fs.writeFileSync(`${out}/robots.txt`, "User-agent: *\nAllow: /\n");
