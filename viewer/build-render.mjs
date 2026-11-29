// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Bundles teml-render (teml-render.mjs) and its dependencies into one file that runs on
// Node 18 or later with nothing installed. Usage: node viewer/build-render.mjs [out/teml-render.mjs]
import fs from "fs";
import { buildSync } from "esbuild";

const out = process.argv[2] ?? "out/teml-render.mjs";
buildSync({
  entryPoints: [new URL("./teml-render.mjs", import.meta.url).pathname],
  bundle: true, platform: "node", format: "esm", target: "node18", minify: true, legalComments: "none",
  // The yaml package's Node build calls require(), which an ES module doesn't have.
  banner: { js: '/*! teml-render.mjs | Copyright 2024-2026 Marc Talcott | teml-render and the board renderer: FSL-1.1-ALv2 (https://fsl.software/FSL-1.1-ALv2.template.md); each version becomes Apache-2.0 two years after release | teml-core: Apache-2.0 | yaml: Copyright Eemeli Aro, ISC */\n' + 'import { createRequire } from "module"; const require = createRequire(import.meta.url);' },
  outfile: out,
});
fs.chmodSync(out, 0o755);
console.log("wrote", out, fs.statSync(out).size, "bytes");
