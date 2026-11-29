// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Reading TEML files from disk, for the command-line tools (teml.mjs and the viewer's
// teml-render.mjs): a model's parts from beside its root file, and problems as file:line.
import fs from "fs";
import path from "path";
import { parse } from "./teml-core.mjs";

// One line per problem, as compilers write them, so editors and CI can link to the line.
// A problem in a part names the part's file.
export const problemLine = (file, p) => `${p.file ? path.join(path.dirname(file), p.file) : file}:${p.line}: ${p.level} ${p.code} ${p.where ? p.where + ": " : ""}${p.message}`;

// Reads a file, or throws an Error whose message names it.
export function readText(file) {
  try { return fs.readFileSync(file, "utf8"); }
  catch (e) { throw new Error(`${file}: ${e.code === "ENOENT" ? "no such file" : e.message}`); }
}

// Parses a file with the parts its include lists (spec §3.2), read from beside it.
// A part that can't be read is left out of parts, and parse reports it.
// Throws if the file itself can't be read.
export function parseFile(file) {
  const text = readText(file), first = parse(text);
  if (!first.include.length) return { text, ...first };
  const parts = {};
  for (const p of first.include) try { parts[p] = fs.readFileSync(path.join(path.dirname(file), p), "utf8"); } catch {}
  return { text, ...parse(text, { parts }) };
}
