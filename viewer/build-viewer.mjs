// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Writes the viewer: one self-contained page with the editor, the board and the spec's
// examples built in. Usage: node viewer/build-viewer.mjs [out/viewer/index.html]
// Each example's key opens it from a link, as ?example=<key>; the demo page uses the same keys.
import fs from "fs";
import path from "path";
import { buildSync } from "esbuild";
import { page } from "./page.mjs";
import { parse } from "../core/teml-core.mjs";
import { wireframes } from "./board-data.mjs";
const ex = f => new URL("../spec/Examples/" + f, import.meta.url).pathname;
const EXAMPLES = [
  ["hotel", "Hotel (full model)", "hotel.teml.yaml"],
  ["returns", "Store returns (full model)", "returns.teml.yaml"],
  ["clinic", "Clinic appointments (full model)", "clinic.teml.yaml"],
  ["hotel-split", "Hotel (split across files)", "hotel-split/hotel.teml.yaml"],
  ["actors", "Actors and screens", "features/actors-and-screens.teml.yaml"],
  ["views", "View slices", "features/view-slices.teml.yaml"],
  ["systems", "External system", "features/external-system.teml.yaml"],
  ["existing", "Existing and new slices", "features/existing-slices.teml.yaml"],
  ["wireframes", "Wireframes", "features/wireframes.teml.yaml"],
  ["triggers", "Several triggers", "features/several-triggers.teml.yaml"],
  ["user", "User (compliant)", "user-compliant.teml.yaml"],
  ["sketch", "User (sketch)", "user-sketch.teml.yaml"],
].map(([key, title, file]) => ({ key, title, file, source: fs.readFileSync(ex(file), "utf8") }));
// A model split across files (spec §3.2) carries its parts.
for (const e of EXAMPLES) {
  const dir = path.dirname(ex(e.file));
  const include = parse(e.source).include;
  if (include.length) e.parts = Object.fromEntries(include.map(p => [p, fs.readFileSync(path.join(dir, p), "utf8")]));
  // Its wireframes, built in as data: URLs, by their path from the root file's folder.
  const assets = wireframes(ex(e.file), e.parts);
  if (Object.keys(assets).length) e.assets = assets;
}
const out = process.argv[2] ?? "out/viewer/index.html";
fs.mkdirSync(path.dirname(out), { recursive: true });
// The editor's syntax colours (highlight.mjs), as the global TemlHighlight.
const { outputFiles: [hl] } = buildSync({
  entryPoints: [new URL("./highlight.mjs", import.meta.url).pathname], bundle: true, format: "iife",
  globalName: "TemlHighlight", minify: true, target: "es2022", write: false, legalComments: "none",
});
const HIGHLIGHT = hl.text.replace(/<\/(script)/gi, "<\\/$1");
fs.writeFileSync(out, page("viewer-template.html", { HIGHLIGHT, DATA: { examples: EXAMPLES } }));
console.log("wrote", out, fs.statSync(out).size, "bytes");
