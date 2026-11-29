// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Writes the bundled <teml-board> script. Usage: node viewer/build.mjs [out/teml-board.js]
import fs from "fs";
import { bundle } from "./bundle.mjs";
const out = process.argv[2] ?? "out/teml-board.js";
fs.writeFileSync(out, bundle());
console.log("wrote", out, fs.statSync(out).size, "bytes");
