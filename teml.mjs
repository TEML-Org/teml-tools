#!/usr/bin/env node
// The teml command: check TEML documents and render their boards, in Node with no browser.
// `npm run cli` bundles it with its dependencies into out/teml.mjs, which tools.teml.org serves,
// so CI can use it without npm or access to this repo:
//   curl -fsSLO https://tools.teml.org/teml.mjs && node teml.mjs check model.teml.yaml
import fs from "fs";
import zlib from "zlib";
import { parse } from "./teml-core.mjs";
import { toSVG } from "./board/board.js";
import { diff as diffModels, toMarkdown } from "./diff.mjs";

// Set by the bundler to the commit it was built from.
const BUILD = typeof TEML_BUILD === "string" ? TEML_BUILD : "dev";
const SPEC = "teml.org/v-alpha-003";
const VIEWER = "https://tools.teml.org/";
// Links carry whole models. Two of them must fit in a GitHub comment (65,536 characters).
const MAX_LINK = 30000;

const USAGE = `Usage:
  teml check <file>...             Report problems with line numbers. Errors for compliant
                                   documents, warnings for sketches. Exits 1 on any error.
  teml render <file> [-o out.svg]  Write the board as SVG, to stdout without -o. Problems go
                                   to stderr; a document with errors still draws.
  teml diff <before> <after>       Describe the changes between two versions of a model as
           [--title text]          Markdown, with viewer links to both boards; the "after"
                                   board marks what changed. Use /dev/null for a side that
                                   doesn't exist.
  teml version                     Print the TEML version supported and the build.`;

const read = file => {
  try { return fs.readFileSync(file, "utf8"); }
  catch (e) { fail(`${file}: ${e.code === "ENOENT" ? "no such file" : e.message}`); }
};
const fail = msg => { console.error(`teml: ${msg}`); process.exit(2); };
// One line per problem, as compilers write them, so editors and CI can link to the line.
const line = (file, p) => `${file}:${p.line}: ${p.level} ${p.code} ${p.where ? p.where + ": " : ""}${p.message}`;

function check(files) {
  if (!files.length) fail("check needs at least one file\n\n" + USAGE);
  let errors = 0;
  for (const file of files) {
    const { data, problems } = parse(read(file));
    const count = level => problems.filter(p => p.level === level).length;
    for (const p of problems) console.log(line(file, p));
    console.log(`${file} (${data?.apiVersion !== undefined ? "compliant" : "sketch"}): ${count("error")} errors, ${count("warning")} warnings`);
    errors += count("error");
  }
  if (errors) process.exitCode = 1;
}

function render(args) {
  const o = args.indexOf("-o"), out = o >= 0 ? args[o + 1] : null;
  if (o >= 0 && !out) fail("-o needs a file name");
  const files = o >= 0 ? args.filter((a, i) => i !== o && i !== o + 1) : args;
  if (files.length !== 1) fail("render needs exactly one file\n\n" + USAGE);
  const { model, problems } = parse(read(files[0]));
  for (const p of problems) console.error(line(files[0], p));
  if (!model) fail(`${files[0]}: not drawn, because the YAML could not be read`);
  const svg = toSVG(model);
  if (out) fs.writeFileSync(out, svg); else process.stdout.write(svg + "\n");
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
    const text = read(f), { model, problems } = parse(text);
    return { f, text, model, yaml: model ? null : problems[0] };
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
else if (cmd === "render") render(args);
else if (cmd === "diff") diff(args);
else if (cmd === "version" || cmd === "--version") console.log(`teml ${BUILD}, for ${SPEC}`);
else if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") console.log(USAGE);
else fail(`unknown command "${cmd}"\n\n${USAGE}`);
