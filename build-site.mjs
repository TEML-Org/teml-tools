// Builds tools.teml.org into one folder: the viewer at /, /teml-board.js for pages that
// embed boards, and /teml.mjs, the teml command for CI. Usage: node build-site.mjs [out/site]
import fs from "fs";
import { execFileSync } from "child_process";
const out = process.argv[2] ?? "out/site";
fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });
execFileSync("node", ["build-viewer.mjs", `${out}/index.html`], { stdio: "inherit" });
execFileSync("node", ["build.mjs", `${out}/teml-board.js`], { stdio: "inherit" });
execFileSync("node", ["build-cli.mjs", `${out}/teml.mjs`], { stdio: "inherit" });
fs.writeFileSync(`${out}/robots.txt`, "User-agent: *\nAllow: /\n");
