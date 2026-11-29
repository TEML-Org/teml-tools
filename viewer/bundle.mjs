// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Bundles <teml-board> (board/teml-board.js) and the YAML parser into one script.
import { buildSync } from "esbuild";

// The license notice kept at the top of the bundle (legalComments: "none" drops all others).
const NOTICE = "/*! teml-board.js | Copyright 2024-2026 Marc Talcott | <teml-board> and the board renderer: FSL-1.1-ALv2 (https://fsl.software/FSL-1.1-ALv2.template.md); each version becomes Apache-2.0 two years after release | teml-core: Apache-2.0 | yaml: Copyright Eemeli Aro, ISC */\n";

export function bundle() {
  const { outputFiles: [js] } = buildSync({
    entryPoints: [new URL("./board/teml-board.js", import.meta.url).pathname],
    bundle: true, format: "iife", minify: true, target: "es2022", write: false,
    loader: { ".css": "text", ".html": "text" }, legalComments: "none",
  });
  // Safe to inline in a <script> element.
  return (NOTICE + js.text).replace(/<\/(script)/gi, "<\\/$1");
}
