// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Reads a TEML file for a page: its source, its name, and the facts line for its header.
import fs from "fs";
import { parse } from "../core/teml-core.mjs";
import path from "path";
import { facts, wireframeOf, isImage, assetKey } from "./board/board.js";

export function boardData(file) {
  const source = fs.readFileSync(file, "utf8"), model = parse(source).model;
  return { source, file: file.split("/").slice(-2).join("/"), model, facts: facts(model) };
}

// The wireframe images a model's screens show (spec §10.2), read from beside it as data: URLs, by
// their path from the root file's folder: { "wireframes/check-in.svg": "data:image/svg+xml;base64,…" }.
const TYPES = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp", avif: "image/avif" };
export function wireframes(file, parts = {}) {
  const M = parse(fs.readFileSync(file, "utf8"), { parts }).model, out = {};
  for (const s of M?.slices ?? []) for (const r of s.kind === "view" ? s.readBy : [s.trigger]) {
    const wf = wireframeOf(M, s, r), key = wf && isImage(wf.path) && assetKey(wf.path, wf.file);
    const type = key && TYPES[key.split(".").pop().toLowerCase()], at = key && path.join(path.dirname(file), key);
    if (type && fs.existsSync(at)) out[key] = `data:${type};base64,${fs.readFileSync(at).toString("base64")}`;
  }
  return out;
}
