# TEML tools

Tools for [TEML](https://teml.org), the Event Modeling language, served at [tools.teml.org](https://tools.teml.org/): `teml-core` (parse, check and model a TEML document), the `<teml-board>` web component, and, next, the viewer. They support `teml.org/v-beta-001` and `teml.org/v-alpha-003`, which are the same language. The plan is in [Teml-spec issue #2](https://github.com/TEML-Org/Teml-spec/issues/2); phases 1 (`teml-core`) and 2 (`<teml-board>`) are done.

These tools started in `tools/prototype` of [TEML-Org/Teml-spec](https://github.com/TEML-Org/Teml-spec) and moved here, with their history, on 2026-10-05.

## tools.teml.org

`npm run site` builds the public site into `out/site/`: the viewer at `/`, `teml-board.js` for other pages to embed, and `teml.mjs`, the teml command. It runs on an AKS cluster: every push to `main` builds a container (`Dockerfile`, nginx) and deploys it with Helm (`.github/workflows/deploy.yml`, `deploy/helm/teml-tools`). One-time setup and checks are in [`deploy/DEPLOYMENT.md`](deploy/DEPLOYMENT.md). teml.org/demos is still built here and copied into the teml.org site by its sync script.

## The spec

The spec repo is a git submodule at `spec/`, pinned to the commit these tools support. The schema, examples and demos all come from it. To move to a newer spec:

```sh
git -C spec fetch && git -C spec checkout <commit>   # usually origin/main
npm run validate && npm run check && npm run conformance && npm test   # then commit the bump in its own PR
```

Clone with `git clone --recurse-submodules`, or run `git submodule update --init` after cloning.

The code is in two folders:

### `core/`: the checker and the `teml` command

| File | What it does |
|---|---|
| `teml-core.mjs` | Parses a TEML document, checks the semantic rules in spec §14 (references, types, change and view slices, view updates, triggers, and specs), and returns the normalized model below. Every problem has a line number. No file or DOM access, so it also runs in a browser. |
| `teml.mjs` | The teml command: `teml check` reports problems (errors for compliant documents, warnings for sketches), `teml render` writes a board as SVG, `teml diff` describes the changes between two versions. See [The teml command](#the-teml-command). |
| `diff.mjs` | Compares two models and writes the changes as Markdown: slices added, removed or changed, and changes in the other sections. No file or DOM access. `core/test/diff/` holds a before/after pair and the Markdown it produces. |
| `validate.mjs` | Checks documents against a JSON Schema, such as [`schema/teml-alpha-003.schema.json`](spec/schema/teml-alpha-003.schema.json), with line numbers. This covers structure only. |
| `files.mjs` | Reads TEML files from disk for the command-line tools: a model's parts from beside its root file, and problems as `file:line`. |
| `build-cli.mjs` | Bundles `teml.mjs` and its dependencies into one file, `out/teml.mjs`, that runs on Node 18 or later with nothing installed. |
| `test/` | Tests for `teml-core.mjs`, `diff.mjs` and the `teml` command. Each broken file in `core/test/fixtures/` lists the errors it must produce in `# expect:` comments. |

### `viewer/`: the board, `<teml-board>` and the viewer

| File | What it does |
|---|---|
| `board/` | The `<teml-board>` web component (`teml-board.js`), the renderer it wraps (`board.js`: `layout(model)`, `mountBoard(element, model)`, and `toSVG(model)`, which also runs in Node), the ER diagram (`er.js`), its styles (`board.css`, plus the colour tokens in `tokens.css` that pages share) and its toolbar. |
| `highlight.mjs` | Syntax colours for the viewer's editor: `highlight(text, names(model))` returns the source as HTML, one span per token. Element names are tinted like their stickies on the board, defined or referenced. No file or DOM access. |
| `epics.mjs` | Epics, kept in slice metadata as `meta: { Epic: … }`: `epics(model)` lists them, `showEpic(model, epic)` keeps one epic's slices, and `tagSlices(text, names, epic)` writes the key into a document as text edits that keep its layout and comments. No file or DOM access. |
| `start-slice.mjs` | Starts a slice from one sentence, for the viewer: `planSlice(words, model)` names the screen, command and event, and `addSlice(text, plan, words)` writes it into the document. Rule-based, no AI. No file or DOM access. |
| `auth/github-auth.mjs` | The small sign-in service for the TEML GitHub App, which lets the viewer open models from GitHub. |
| `board-data.mjs` | Reads a TEML file for a page: its source, its name, and the facts line for the page header. |
| `bundle.mjs` + `build.mjs` | Bundle `<teml-board>` and the YAML parser into one script with esbuild. |
| `build-board.mjs` + `board-template.html` | Writes a self-contained HTML page with one model's board. |
| `build-demos.mjs` + `demo-template.html` | Writes a demo page with a tab per feature example (`spec/Examples/features/`) and the hotel model. teml.org/demos is this page, copied in by the site's sync script. |
| `build-viewer.mjs` + `viewer-template.html` | Writes the viewer: a self-contained page with an editor beside the board and the spec's examples built in. |
| `build-site.mjs` | Builds tools.teml.org into `out/site/`: the viewer as `index.html`, plus `teml-board.js` and the bundled `teml.mjs` from `core/`. |
| `page.mjs` + `page.css` | Fill a page template with the page styles, the bundled `<teml-board>` script and the page's data. |
| `test/` | Tests for the board layout, the ER diagram, wireframes, highlighting, epics, starting slices and sign-in. |

## Usage

Requires Node 18 or later.

```sh
npm install
npm run validate   # schema check of the compliant examples
npm run check      # semantic checks of every .teml.yaml file in spec/Examples/
npm run conformance  # the spec's conformance suite (spec/conformance/) against the teml command
npm test           # teml-core and board layout tests, including the broken fixtures
npm run build      # writes out/teml-board.js, the <teml-board> script
npm run board      # writes out/hotel-board.html; open it in a browser
npm run demos      # writes out/demos.html, one tab per feature
npm run viewer     # writes out/viewer/index.html, the viewer
npm run cli        # writes out/teml.mjs, the bundled teml command
npm run site       # writes out/site/, tools.teml.org
```

`validate` and `check` exit non-zero when a file has errors (sketch warnings don't count). CI runs them, the tests and the build on every PR (`.github/workflows/check.yml`).

To draw another model, run `node viewer/build-board.mjs path/to/model.teml.yaml out/model.html [SliceToSelect]`.

## The teml command

`teml.mjs` checks documents, draws boards and compares versions of a model from the command line. tools.teml.org serves it bundled, so CI anywhere can run it with only Node 18 or later:

```sh
curl -fsSLO https://tools.teml.org/teml.mjs
node teml.mjs check model.teml.yaml              # problems as file:line, exits 1 on any error
node teml.mjs render model.teml.yaml -o board.svg # the board, as the SVG export button draws it
node teml.mjs diff old.teml.yaml model.teml.yaml  # the changes as Markdown, with board links
node teml.mjs version                            # the build's commit and the TEML version
```

`check` prints one line per problem, `model.teml.yaml:18: error E3 slices.AddRoom.agg: no aggs entry named Nope`, then a count per file. Sketch warnings don't fail it. `render` writes to stdout without `-o`, prints problems to stderr, and still draws a document with errors; only YAML it can't read stops it. Bad usage exits 2.

`diff` compares two versions of a model, such as a PR's base and head (`git show origin/main:model.teml.yaml > old.teml.yaml`). Slices are matched by name: it lists those added and removed, and for each changed one the status, whether it is marked existing, its `meta` entries, the trigger, aggregate, command, events, view updates, readers and specs that changed, with the reason when a slice is declined. For a command, an event, a view update, a type, an aggregate or a view, it names the props added (with their types), removed, or given a new type. It also lists elements added, removed or changed in the other sections, and whether the slices' order changed. Use `/dev/null` for a side that doesn't exist. Each version gets a link that opens its board in the viewer at tools.teml.org, carrying the whole model in the link. The "after" link carries the base version too, so the viewer marks what changed. A link that would pass 30,000 characters drops the base, or, if still too long, is left out. The hotel example's plain link is about 3,800.

A model split across files (spec §3.2) is given by its root file: each command reads the parts its `include` lists from beside it, and names the part a problem is in (`parts/booking.teml.yaml:12: error E3 …`). A part given on its own is read as a sketch. `diff` links a model with parts as one merged document, without comments, since a link carries one file.

The served files are always the latest build of `main`. In this repo, `node core/teml.mjs` runs the same command from source.

## teml-core

```js
import { parse } from "./core/teml-core.mjs";
const { data, model, problems, lineAt, include, elements, elementAt } = parse(text, { parts });
```

- `problems`: `{ level, code, where, message, line, col, file }`. `level` is `"error"` or `"warning"`; `code` is a rule from spec §14 (`E1`–`E8`, `W1`–`W5`) or `YAML` for a syntax error; `where` is a path such as `slices.BookRoom.agg`; `file` is set only for a problem in a part.
- `model`: `null` only when the YAML doesn't parse. A document with errors still gets a model, built from whatever is usable, so a board can draw as far as it can.
- `data`: the parsed YAML, merged with its parts. `lineAt(path)` gives the line and column of a path into it, such as `["slices", 2, "BookRoom", "agg"]`, and the `file` when the path is in a part.
- `elements()`: where each slice's stickies are written, by the model's slice index: `[{ el, line, col, end, file }]`. `el` is `"slice"`, then `"trig"`, `"cmd"`, `"evt:0"`… and `"view:0"`… for a change slice, or `"view"` and `"read:0"`… for a view slice, numbered as the model numbers them; `line` is where its text starts (at its key, such as `command:`) and `end` the line it ends on. `elementAt(line)` gives the innermost element written on a line of the root file, as `{ index, el }`, or `null`. The viewer uses them to keep the editor and the board on the same element.
- **Parts** (spec §3.2): teml-core reads no files, so a model split across files takes two calls. The first `parse(text)` returns `include`, the part paths its root lists that are allowed. Read those, then call `parse(text, { parts })` with `parts` mapping each path to its text. A path missing from `parts` is reported as unreadable (E8).

### The model

The contract between parsing and drawing. Names are as written in the document; references are not checked here (that is what `problems` is for).

```
{
  apiVersion: string | null,  compliant: boolean,  metadata: { name?, description?, … },
  types, actors, aggs, views, automations:  [{ name, body }]   // body as written: props, or a list in a sketch
  screens:  [{ name, actor, description, wireframe, file }]   // file: the part it is written in, or null for the root file
  systems:  [{ name, description }]
  slices: [
    // change slice
    { kind: "change", name, status, existing, meta, description, specs, file,
      agg, triggers: [{ kind: "screen" | "automation" | "system", name, wireframe? }],   // [] when unspecified; wireframe: a screen's, in this slice
      command: { name, props, inferred },            // inferred: named after the slice
      events: [{ name, props }],
      views:  [{ name, touched: [prop] }] },
    // view slice
    { kind: "view", name, status, existing, meta, description, specs, file,
      view, readBy: [{ kind: "screen" | "automation", name, wireframe? }] }
  ]
}
spec:      { name, given: [instance], when: instance | null, then: [instance] }
instance:  { name, data }    // an event, command or view instance, or { name: "error", data: message }
```

Unset strings are `null`; unset lists are `[]`.

## `<teml-board>`

A framework-free web component. One script, with the YAML parser bundled in, is all a page needs:

```html
<script src="teml-board.js"></script>

<teml-board src="hotel.teml.yaml" select="BookRoom"></teml-board>

<teml-board>
  <script type="text/teml">
    apiVersion: teml.org/v-alpha-003
    …
  </script>
</teml-board>
```

- **Loading:** from `src`, from inline text (a `<script type="text/teml">` child, indented as you like), or from script: `board.source = text` parses TEML, `board.model = model` takes a model from `parse()`.
- **Attributes:** `src`; `select`, the slice to show first; `theme`, `light` or `dark` (by default it follows the OS); `hide-problems`, for a page that lists problems itself, as the viewer does.
- **Syntax colours:** TEML keywords, props, types, values and comments each have a colour, and the names of commands, events, read models, to-do lists, screens, automations and external systems are tinted like their stickies; slice headings, aggregates, actors and named types are bold. The colours are drawn under a plain textarea, so typing, undo and screen readers work as in any text box. Names are learnt from the last version that parsed (`highlight.mjs`).
- **Problems:** errors and warnings are listed above the board with their line numbers, and `board.problems` holds them. A reference to something that isn't declared, such as `agg: Nope`, still draws, in a lane marked "not declared". When the YAML doesn't parse, the last good board stays.
- **Parts** (spec §3.2): with `src`, the board also loads the parts the file's `include` lists, from beside it. With `source`, set `board.parts = { path: text }`; `board.include` lists the paths the source asks for. `board.mergedSource` is the model as one document: the source itself, or, with parts, everything merged without comments. A problem in a part has its `file`.
- **Slice metadata** (spec §12.7): each slice's `meta` entries show under its heading as key and value rows, in the order written; the headings grow to the slice with the most. Links are clickable and drop their `https://`; long values end in "…" with the full text on hover and in the slice panel.
- **Epics:** an epic is a group of slices someone asked for, kept in each slice's metadata as `meta: { Epic: Online booking }` (the key's case doesn't matter). Once any slice has one, the toolbar shows an **Epic** list: All slices, each epic with its number of slices, and No epic. Choosing an epic shows only its slices, in timeline order, and the exports follow, titled and named with the epic. The `epic` attribute (or `board.epic`) chooses one from script: absent shows every slice, `epic=""` the slices with no epic. `board.tagEpic(names, epic)` returns `{ text, tagged, skipped }`: the source with `Epic: epic` written into those slices' `meta`, keeping everything else as written (`epics.mjs`); set `text` as the new source to apply it.
- **Find a slice:** the toolbar's search box lists slices by name, then by a command, event, read model, screen or automation in them, or a `meta` value, such as an epic or a story number.
- **Existing slices** (spec §12.1): once a model marks any slice `existing: true`, each slice heading shows an Existing or a New chip beside its status, and the slice panel says which.
- **Comparing:** `board.base = text` sets an earlier version of the model. The board then marks each slice added since it (a green bar and an Added chip) or changed (amber, Changed), and the slice panel lists what changed, as `teml diff` describes it. `board.base = null` stops comparing. Exports leave the marks out.
- **Events:** `teml-load`, with `detail: { model, problems, changes }`, after every load. `changes` is the `diff()` result from `diff.mjs` when a base is set, else `null`. `teml-select`, when a person selects a sticky or heading, with `detail: { index, slice, element, how, at }`: `element` as `elements()` names it, `at` where its text is (`{ line, col, end, file }`), and `how` one of `click`, `find`, `link`, `move` (arrow keys or h j k l), `jump` (gg, G, Home, End) or `edit` (the `i` key: the page should show its text).
- **Following the source:** `board.selection` is the current `{ index, slice, element }`. `board.show(selection)` selects one for the page, firing nothing, and returns `false` when its slice is in another epic; `board.at(line)` is the element written on a line of the root file; `board.locate(selection)` is where it is written; `board.focusSelection()` moves the keyboard focus to it.
- **Export:** the toolbar's **SVG** and **PNG** buttons download the board, named after the model. From script, `board.toSVG()` returns SVG text and `board.toPNG()` resolves to a PNG `Blob`. Exports always use the light colours, include every slice whatever the zoom, and leave out selection highlights. A PNG is drawn at up to 2x, scaled down for very large boards to stay within the canvas size browsers allow. An SVG opened as an image can't load web fonts, so its text uses system fonts; long names wrap to a third line before they are cut.
- **ER diagram:** the toolbar's **ER diagram** button, a details panel's **ER diagram** link, a click on an aggregate's name there, or the `e` key opens a window showing the selection as an entity: its props and types, with lines to what it connects to. Aggregates handle commands, commands result in events, events update read models, and props point at the named types they use (`board/er.js`). A slice, screen, automation or external system opens its slice's first event; a view slice opens its read model. **Linked** (`l`) shows the focus and what it has a line to, plus an event's aggregate and an aggregate's events. **Shares an id** (`s`) adds every entity with an identifier (type `g`) of the same name, such as every event carrying `bookingId`; pointing at an identifier draws its lines. **Whole model** (`w`) shows every entity, with the unrelated ones faded. In each view, rows with the focus's identifiers are marked blue, and rows with the same name and type as one of its fields are marked orange. Clicking a heading focuses that entity; ← or Backspace goes back to the previous one, **Show on board** (Shift+Enter) selects it on the board, and Esc closes. `board.showEr(id)` opens it from script on `"evt:RoomBooked"`, `"agg:BookingAgg"` and so on, or on the selection.
- **Keyboard:** the board is one tab stop. Arrow keys, or h j k l as in Vim, move to the nearest sticky or slice heading and select it; w and b go to the next and previous slice, gg (or Home) and G (or End) to the first and last; `e` opens the ER diagram; `/` goes to Find a slice; `?`, or the toolbar's **?** button, lists the keys. `board.moreKeys = [[keys, what], …]` adds a page's own keys to that list. Each sticky's accessible name gives its kind, name, lane and slice.
- **Styling:** it draws inside a shadow root, so page styles don't leak in. Colours are CSS custom properties (see `board/tokens.css`), which a page can override on the element, such as `teml-board { --cmd: #7ab; }`. It uses IBM Plex when the page loads it, and system fonts otherwise.

## Viewer

`npm run viewer` writes `out/viewer/index.html`, one self-contained page with no server side. Type TEML on the left and the board redraws on the right.

- **Problems:** errors and warnings are listed under the editor with their line numbers, and the line numbers in the margin turn red or bold where they are. Click a problem to jump to its line. When the YAML stops parsing, the board keeps the last version that parsed.
- **Opening a model:** pick a built-in example (the hotel and the feature examples from the pinned spec), open a file, drag one onto the page, or link to one with `?src=<url>`. A `src` URL on another site works only if that site allows other sites to read it (CORS).
- **GitHub:** "Open from GitHub…" takes a file's link from github.com (its `blob` link, or its raw link) and reads it through GitHub's API, with its parts from beside it in the same branch. For a private repository, sign in with GitHub on tools.teml.org: the TEML GitHub App can reach only the repositories you choose for it, and when it can't reach one the status line offers to choose it, then opens the file. The sign-in lasts until you sign out: the access token (8 hours) is kept in the page's memory and sent only to api.github.com, as is the model, and `auth/github-auth.mjs` keeps the refresh token in a cookie page scripts can't read. Where the site has no sign-in (another host, or before the app is set up; see `deploy/DEPLOYMENT.md`), or with "Use a token instead", paste a fine-grained personal access token with read and write access to that repository's Contents. The token is kept for the tab (in `sessionStorage`), or in this browser too if you tick "Remember in this browser", and is sent only to api.github.com; "Forget token" drops it, and a token GitHub rejects is forgotten. Save then commits the files you changed, the root and any parts, to GitHub in one commit: to the branch the model was opened from, or to a branch you name, which is made from that one if it doesn't exist yet. The status line links the commit and a pull request for the branch. If one of those files changed on GitHub since it was opened, the commit is refused and the status line names it (for the root, the board also compares yours with GitHub's version); saving again commits yours on top. "Save to a file instead" leaves GitHub. A draft carried over to the next visit keeps the file's place on GitHub.
- **Sharing:** "Copy share link" puts the whole model, compressed, in the URL hash (`#m=…`), so it never reaches a server. Later edits need a new link.
- **Parts** (spec §3.2): a model split across files opens from `?src=` (its parts are fetched from beside it), from "Open file…" or a drop with the root and its parts selected together (parts are matched by file name), or from the "Hotel (split across files)" example. The editor stacks the files in one scroll, the root first and then the parts in `include` order, each under its name, which stays at the top while you are in that file. Edits stay in the file they are made in, and each file shows when it has unsaved changes. Problems in a part name the part and its line, and clicking one goes there. Save writes each changed file: over the files you opened where the browser allows it (Chrome and Edge), asking where to save a file it has no place for, or else as downloads. A part dropped from `include` leaves the editor, and comes back with its edits if it is listed again. A share link carries the model merged into one document.
- **Comparing:** "Compare with file…" picks an earlier version of the model, such as the application as it is today, while the editor holds the new one, such as what a customer asks for. A link with a base version too (`#m=…&b=…`, as `teml diff` writes for the "after" board) does the same. The board marks the slices added and changed since the base, and a banner gives the totals and names the slices removed. Edits are compared as you type. "Stop comparing" drops the base; opening another model does too. A share link copied while comparing keeps the base.
- **Epics:** the board's Epic list shows one epic's slices (see `<teml-board>` above), and a share link keeps the choice (`&e=`). While comparing, when yours is the later version, "Tag these slices with an epic…" in the comparison banner writes `Epic:` into the meta of every slice yours adds or changes, as one edit the editor's undo takes back, and then shows that epic. Slices in a part file can't be tagged from the editor and are named in the status line.
- **Following the source:** selecting a sticky or a slice heading on the board moves the editor's cursor to its text and bands its lines, without taking the focus from the board; moving the cursor in the editor selects the sticky written there and scrolls the board to it. This works in every file of a model split across files. On the board, `i` jumps into its text, and Esc in the editor goes back to the board.
- **Back and forward:** the ← and → buttons, or Ctrl+O and Ctrl+I as in Vim, go back to where you were and forward again. A click, a find, a jump (gg, G) or a click in the text adds a place; moving with the arrow keys or h j k l updates the current one, so Back returns to where you were before the moves. Opening another model starts a new list.
- **Phones:** the editor and the board stack.

## Board layout

- **Columns:** one per slice, in timeline order. View slices are tagged "View".
- **Lanes, top to bottom:**
  - one lane per actor, holding that actor's screens
  - one lane per external system that calls our API
  - in each group, lanes for undeclared names come after the declared ones, marked "not declared"
  - automations
  - commands and read models
  - one event lane per aggregate
- **Arrows:**
  - In a change slice: trigger (screen, external system or automation) → command → event(s) → read model(s).
  - In a view slice: read model → the screens and automations that read it. Readers sit to the right of the read model, because information flows left to right: the read model must exist before a screen can show it.
- **Interaction:** click a sticky or a slice heading to see its props and its Given/When/Then specs.
- **Wireframes** (spec §10.2, §12.5, §12.6, C.4): a screen sticky shows the wireframe it has in its slice (the slice's own, else the screen's) as a thumbnail, and its lane grows to fit. Selecting it shows the picture large; a click on that, or `v`, opens it full size, and the arrow keys step through every wireframe on the board. The toolbar's Wireframes button hides the thumbnails. A wireframe that isn't an image, such as a Figma link, is a link in the details. A relative path is read from beside the file it is written in: next to `src`, next to the page for inline TEML, or wherever the page says with `el.assetBase = url` or `el.assets = key => url`. The viewer reads them from the URL or GitHub commit it opened the model from, from image files opened with the model, and from its built-in examples. The SVG and PNG exports leave the pictures out.

## Known limitations

- **Compliant documents only, mostly.** The board is designed for compliant documents. Sketches may render incompletely.
- **Wireframes in share links.** A share link carries the model only, so relative wireframes show as their paths. A model with parts in subfolders, shared as one merged document, keeps each wireframe's path as written in its part.
- **Approximate checks.** Spec instance values are checked only for names and top-level props, not types.
- **Loads fonts from the web.** The page uses Google Fonts, with system fonts as a fallback.

## License

All of the code in this repository is open source under the [Apache License 2.0](LICENSE).

The `spec/` folder is a Git submodule of [TEML-Org/Teml-spec](https://github.com/TEML-Org/Teml-spec), also under the Apache License 2.0. The bundled files (`teml-board.js`, `teml.mjs`, and the viewer page) include the [yaml](https://github.com/eemeli/yaml) package, Copyright Eemeli Aro, under the ISC License.

"TEML" and "Teml" are names used by Marc Talcott for the TEML language and tools. The license does not grant rights to use them, except to identify the origin of the software.

Copyright 2024-2026 Marc Talcott.
