# Licenses

Copyright 2024-2026 Marc Talcott

This repository is split into two folders, each with its own license. Each source
file also names its license in an `SPDX-License-Identifier` line at the top.

| Folder | What it holds | License |
|---|---|---|
| [`core/`](core/) | The TEML checker and the `teml` command (`check`, `diff`, `version`) | [Apache License 2.0](core/LICENSE) (open source) |
| [`viewer/`](viewer/) | The board renderer, the `<teml-board>` web component, the viewer, and the `teml-render` command | [FSL-1.1-ALv2](viewer/LICENSE.md) (source-available) |
| Everything else | Build setup, Docker, deploy, and CI files | [FSL-1.1-ALv2](viewer/LICENSE.md) |

## `core/`: Apache License 2.0

The checker (`teml-core.mjs`), model comparison (`diff.mjs`), schema validation
(`validate.mjs`), file reading for the commands (`files.mjs`), the `teml` command
(`teml.mjs`), its bundler (`build-cli.mjs`), and their tests are open source under the
[Apache License, Version 2.0](core/LICENSE). Nothing in `core/` uses code from `viewer/`, so
the bundled `teml.mjs` contains only Apache-2.0 code (plus the yaml package, below).

Drawing a board as SVG from the command line is `viewer/teml-render.mjs`, under the FSL.

## `viewer/`: Functional Source License 1.1, Apache 2.0 Future License

Everything in `viewer/` is under the
[Functional Source License, Version 1.1, ALv2 Future License](viewer/LICENSE.md)
(FSL-1.1-ALv2).

In short: you may use, copy, modify, and redistribute this code for any purpose
except a Competing Use, which means offering it in a commercial product or service
that substitutes for it or offers substantially similar functionality. Each version
becomes available under the Apache License 2.0 on the second anniversary of the date
it is made available. The license text is authoritative; this summary is not.

## The TEML specification

The `spec/` folder is a Git submodule of
[TEML-Org/Teml-spec](https://github.com/TEML-Org/Teml-spec), which is licensed
separately under the Apache License 2.0.

## Third-party code

The bundled files (`teml-board.js`, `teml.mjs`, `teml-render.mjs`, and the viewer page) include the
[yaml](https://github.com/eemeli/yaml) package, Copyright Eemeli Aro, under the ISC
License.

## Trademarks

"TEML" and "Teml" are names used by Marc Talcott for the TEML language and tools.
Neither license grants rights to use them, except to identify the origin of the
software.
