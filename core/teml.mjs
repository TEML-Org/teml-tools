#!/usr/bin/env node
// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// The teml command: check TEML documents and compare versions of a model, in Node.
// Drawing a board as SVG is teml-render (viewer/teml-render.mjs), under the viewer's license.
// `npm run cli` bundles it with its dependencies into out/teml.mjs, which tools.teml.org serves,
// so CI can use it without npm or access to this repo:
//   curl -fsSLO https://tools.teml.org/teml.mjs && node teml.mjs check model.teml.yaml
import zlib from "zlib";
import { mergedText } from "./teml-core.mjs";
import { parseFile as parseOrThrow, problemLine as line } from "./files.mjs";
import { diff as diffModels, toMarkdown } from "./diff.mjs";

// Set by the bundler to the commit it was built from.
const BUILD = typeof TEML_BUILD === "string" ? TEML_BUILD : "dev";
const SPEC = "teml.org/v-alpha-003";
const VIEWER = "https://tools.teml.org/";
// Links carry whole models. Two of them must fit in a GitHub comment (65,536 characters).
const MAX_LINK = 30000;

const USAGE = `Usage:
A model split across files (include) is read from its root file.

  teml check <file>...             Report problems with line numbers. Errors for compliant
                                   documents, warnings for sketches. Exits 1 on any error.
  teml diff <before> <after>       Describe the changes between two versions of a model as
           [--title text]          Markdown, with viewer links to both boards; the "after"
                                   board marks what changed. Use /dev/null for a side that
                                   doesn't exist.
  teml version                     Print the TEML version supported and the build.

To draw a board as SVG, use teml-render: https://tools.teml.org/teml-render.mjs`;

const fail = msg => { console.error(`teml: ${msg}`); process.exit(2); };
const parseFile = file => { try { return parseOrThrow(file); } catch (e) { fail(e.message); } };

function check(files) {
  if (!files.length) fail("check needs at least one file\n\n" + USAGE);
  let errors = 0;
  for (const file of files) {
    const { data, problems } = parseFile(file);
    const count = level => problems.filter(p => p.level === level).length;
    for (const p of problems) console.log(line(file, p));
    console.log(`${file} (${data?.apiVersion !== undefined ? "compliant" : "sketch"}): ${count("error")} errors, ${count("warning")} warnings`);
    errors += count("error");
  }
  if (errors) process.exitCode = 1;
}

// A viewer link that opens the model, in the viewer's share-link form (#m=, raw deflate, base64url).
const pack = text => zlib.deflateRawSync(text).toString("base64url");
const shareLink = text => `${VIEWER}#m=${pack(text)}`;

function diff(args) {
  const t = args.indexOf("--title"), title = t >= 0 ? args[t + 1] : null;
  if (t >= 0 && !title) fail("--title needs text");
  const files = t >= 0 ? args.filter((a, i) => i !== t && i !== t + 1) : args;
  if (files.length !== 2) fail("diff needs two files, before and after\n\n" + USAGE);
  const [before, after] = files.map(f => {
    const { text, data, model, problems, include } = parseFile(f);
    // A link carries one file, so a model with parts is linked as one merged document.
    return { f, text: include?.length && data ? mergedText(data) : text, model, yaml: model ? null : problems[0] };
  });
  const notes = [before, after].filter(v => v.text.trim() && v.yaml)
    .map(v => `\`${v.f}\` could not be read as YAML (line ${v.yaml.line}: ${v.yaml.message}), so it is left out of the comparison.`);
  // The "after" link also carries the base (&b=), so the viewer marks what changed.
  const links = [["before", before, null], ["after", after, before]].map(([label, v, base]) => {
    if (!v.text.trim()) return { label, why: "none" };
    const url = shareLink(v.text), compared = base?.text.trim() ? `${url}&b=${pack(base.text)}` : null;
    if (compared && compared.length <= MAX_LINK) return { label, url: compared };
    return url.length > MAX_LINK ? { label, why: "too large to link" } : { label, url };
  });
  const result = diffModels(before.model, after.model);
  process.stdout.write(toMarkdown(result, { title: title ?? `TEML changes in ${after.text.trim() ? after.f : before.f}`, links, notes }));
}

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "check") check(args);
else if (cmd === "render") fail("render is now a separate command, teml-render, under the viewer's license:\n  curl -fsSLO https://tools.teml.org/teml-render.mjs && node teml-render.mjs <file> [-o out.svg]");
else if (cmd === "diff") diff(args);
else if (cmd === "version" || cmd === "--version") console.log(`teml ${BUILD}, for ${SPEC}`);
else if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") console.log(USAGE);
else fail(`unknown command "${cmd}"\n\n${USAGE}`);
