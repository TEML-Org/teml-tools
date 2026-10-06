// Bundles the teml command (teml.mjs) and its dependencies into one file that runs on
// Node 18 or later with nothing installed. Usage: node build-cli.mjs [out/teml.mjs]
import fs from "fs";
import { execFileSync } from "child_process";
import { buildSync } from "esbuild";

const out = process.argv[2] ?? "out/teml.mjs";
let commit = process.env.GITHUB_SHA ?? "";
if (!commit) try { commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(); } catch {}
buildSync({
  entryPoints: [new URL("./teml.mjs", import.meta.url).pathname],
  bundle: true, platform: "node", format: "esm", target: "node18", minify: true, legalComments: "none",
  define: { TEML_BUILD: JSON.stringify(commit.slice(0, 7) || "dev") },
  // The yaml package's Node build calls require(), which an ES module doesn't have.
  banner: { js: 'import { createRequire } from "module"; const require = createRequire(import.meta.url);' },
  outfile: out,
});
fs.chmodSync(out, 0o755);
console.log("wrote", out, fs.statSync(out).size, "bytes");
