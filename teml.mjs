#!/usr/bin/env node
// The teml command: check TEML documents and render their boards, in Node with no browser.
// `npm run cli` bundles it with its dependencies into out/teml.mjs, which tools.teml.org serves,
// so CI can use it without npm or access to this repo:
//   curl -fsSLO https://tools.teml.org/teml.mjs && node teml.mjs check model.teml.yaml
import fs from "fs";
import { parse } from "./teml-core.mjs";
import { toSVG } from "./board/board.js";

// Set by the bundler to the commit it was built from.
const BUILD = typeof TEML_BUILD === "string" ? TEML_BUILD : "dev";
const SPEC = "teml.org/v-alpha-003";

const USAGE = `Usage:
  teml check <file>...             Report problems with line numbers. Errors for compliant
                                   documents, warnings for sketches. Exits 1 on any error.
  teml render <file> [-o out.svg]  Write the board as SVG, to stdout without -o. Problems go
                                   to stderr; a document with errors still draws.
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

const [cmd, ...args] = process.argv.slice(2);
if (cmd === "check") check(args);
else if (cmd === "render") render(args);
else if (cmd === "version" || cmd === "--version") console.log(`teml ${BUILD}, for ${SPEC}`);
else if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") console.log(USAGE);
else fail(`unknown command "${cmd}"\n\n${USAGE}`);
