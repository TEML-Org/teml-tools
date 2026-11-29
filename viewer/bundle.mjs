// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Bundles <teml-board> (board/teml-board.js) and the YAML parser into one script.
import { buildSync } from "esbuild";

// The license notice kept at the top of the bundle (legalComments: "none" drops all others).
const NOTICE = "/*! teml-board.js | Copyright 2024-2026 Marc Talcott | <teml-board>, the board renderer and teml-core: Apache-2.0 (https://www.apache.org/licenses/LICENSE-2.0) | yaml: Copyright Eemeli Aro, ISC */\n";

export function bundle() {
  const { outputFiles: [js] } = buildSync({
    entryPoints: [new URL("./board/teml-board.js", import.meta.url).pathname],
    bundle: true, format: "iife", minify: true, target: "es2022", write: false,
    loader: { ".css": "text", ".html": "text" }, legalComments: "none",
  });
  // Safe to inline in a <script> element.
  return (NOTICE + js.text).replace(/<\/(script)/gi, "<\\/$1");
}
