// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// <teml-board>: draws a TEML document as an Event Modeling board. Bundled with the
// YAML parser into one teml-board.js (see bundle.mjs), so a page needs one <script>.
//
//   <teml-board src="hotel.teml.yaml"></teml-board>
//   <teml-board><script type="text/teml"> …TEML… </script></teml-board>
//   el.source = text;   el.model = model;   // model as returned by teml-core's parse()
//
// Attributes: src, select (slice to show first), theme ("light" | "dark"; default follows the OS),
// hide-problems (for a page that lists problems itself), split (the board fills the element's
// height, with the details in a strip below it; the value is the strip's starting height in percent,
// default 30, and dragging the bar between them resizes it), hide-details (with split: folds the details
// away; the toolbar's Hide details button and the Show details bar toggle it). After a resize or a
// toggle the element fires "teml-split" with detail { size, hidden }. no-details (with split): the page shows
// the details itself, so the board fills the element and offers no strip.
// Read-only: problems ([{ level, code, where, message, line, col, file }]).
// A model split across files (spec §3.2): src loads the parts its include lists from beside it.
// For source, set el.parts = { path: text } (el.include lists the paths the source asks for).
// el.mergedSource is the model as one document: the source, or with parts, everything merged.
// el.base = text: another version of the model. The board then marks the slices added or
// changed since it, and the slice panel lists what changed; set it to null to stop comparing.
// el.baseAfter = true says the base is the later version: the board then marks the slices the
// base changes or removes, and the panel lists what the base changes.
// The toolbar's Find a slice box lists slices matching what is typed (by name, or by a command,
// event, read model, screen, automation or meta value in them) and brings the chosen one into view.
// Epics (epics.mjs): once any slice has meta: { Epic: … }, the toolbar's Epic list shows one epic's
// slices only, and so do the exports. The epic attribute (or el.epic) chooses it: absent shows every
// slice, epic="" the slices with no epic. el.tagEpic(names, epic) returns { text, tagged, skipped }:
// the source with Epic: epic written into those slices' meta; the page sets it as the new source.
// el.startSlice(words, place) reads one sentence as a new slice (start-slice.mjs) and returns { text,
// from, to, plan }: the source with the slice added at the end (or next to a slice, with place
// { after: name } or { before: name }), and where it is; or { error }. With the insertable attribute,
// a slice's details offer Add slice before and after, and o and O do the same on the board: each fires
// "teml-insert", detail { after } or { before }, for the page to ask what the new slice is.
// Marks, for a page that reviews the model: el.marks = [{ slice, name?, element?, count?, label?, tone?, say? }]
// puts a count (open comments, say) on a slice's heading or on one of its stickies, chosen by element or by
// the sticky's name, and a label (a review stage, say) on a heading; tone "good", "bad" or "info" colours the
// label. A heading's label stands in for the slice's status chip, which it hides while it is there.
// say is read out with the count ("2 open comments"); the badge shows the total of an item's counts.
// Marks stay through redraws; set [] to clear them.
// Export: toSVG() returns the board as SVG text; toPNG() resolves to a PNG Blob. The toolbar's
// SVG and PNG buttons download them. Exports use the light colours whatever the theme.
// Event: "teml-load", detail { model, problems, changes }, after every load; changes is the
// diff() result from diff.mjs when a base is set, else null. When the YAML doesn't
// parse, the last good board stays and only the problem list changes.
// Following the source: a selection is { index, slice, element }, index into model.slices and element
// as teml-core's elements() names it ("slice", "cmd", "evt:0", …). When a person selects a sticky or
// heading, the element fires "teml-select" with detail { ...selection, how, at }, at being where its
// text is ({ line, col, end, file? }, from the source) and how why: "click", "find", "link", "move"
// (arrow keys or h j k l), "jump" (gg, G, Home, End) or "edit" (i: the page should show its text).
// el.selection is the current one; el.show(selection) selects one for the page, firing nothing;
// el.at(line, file) is the element written on a line of the root file, or of a part (file, its path); el.locate(selection) is where it is
// written; el.focusSelection() moves the keyboard focus to it. el.moreKeys = [[keys, what], …] adds a
// page's own keys to the board's key list (? or the toolbar's ? button).
// ER diagram (er.js): e, the toolbar's ER button or a panel's ER diagram link opens a window with the
// selection's props and the aggregates, commands, events, read models and types they connect to,
// including every one sharing an identifier with it. el.showEr(id) opens it on an entity ("evt:RoomBooked",
// "agg:BookingAgg", …), or on the selection; Show on board selects the entity, firing "teml-select" (how "link").
// Wireframes (spec §10.2, §12.5, §12.6): each screen sticky shows its wireframe; the toolbar's Wireframes
// button hides the thumbnails, and v (or a click on the picture in the details) opens one full size.
// A relative path is loaded from beside the file it is written in: with src, from where src is; with
// inline TEML, from the page. A page that sets source says where with el.assetBase = the root file's
// URL, or loads them itself with el.assets = key => URL (or a promise of one, or null), key being the
// path from the root file's folder ("wireframes/check-in.svg", "parts/wireframes/a.png").
import { parse, mergedText } from "../../core/teml-core.mjs";
import { mountBoard, toSVG, findSlices, wireframeOf, isImage, markTargets } from "./board.js";
import { mountEr } from "./er.js";
import { diff } from "../../core/diff.mjs";
import { epics, showEpic, tagSlices } from "../epics.mjs";
import { planSlice, addSlice } from "../start-slice.mjs";
import tokens from "./tokens.css";
import css from "./board.css";
import ui from "./toolbar.html";

const wfPicture = (m, s, r) => { const wf = wireframeOf(m, s, r); return !!wf && isImage(wf.path); };
const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
// Inline TEML sits indented inside HTML; remove the indent its lines share.
const dedent = t => {
  const lines = t.replace(/^\s*\n/, "").replace(/\s+$/, "").split("\n");
  const pad = Math.min(...lines.filter(l => l.trim()).map(l => l.match(/^ */)[0].length));
  return lines.map(l => l.slice(pad)).join("\n") + "\n";
};

// The board last clicked. When a click leaves nothing focused (Safari, some remote desktops and
// embedding apps), a key pressed next reaches the page, not the board; it's sent on to that board.
let lastBoard = null;
addEventListener("keydown", e => {
  const a = document.activeElement;
  if (e.defaultPrevented || !lastBoard?.isConnected || (a && a !== document.body && a !== document.documentElement)) return;
  if (e.ctrlKey || e.metaKey || e.altKey || e.key.length > 1 && !e.key.startsWith("Arrow") && e.key !== "Home" && e.key !== "End") return;
  lastBoard.focusSelection();
  const to = lastBoard.shadowRoot?.activeElement;
  if (!to) return;
  e.preventDefault();
  to.dispatchEvent(new KeyboardEvent("keydown", { key: e.key, code: e.code, shiftKey: e.shiftKey, bubbles: true, composed: true }));
});

class TemlBoard extends HTMLElement {
  static observedAttributes = ["src", "select", "split", "hide-details", "no-details", "epic"];
  #shadow; #ctl = null; #model = null; #problems = []; #source = null; #started = false; #req = 0; #stale = false; #base = null; #baseAfter = false; #changes = null;
  #parts = {}; #include = []; #data = null; #shown = null; #elements = () => []; #elementAt = () => null; #moreKeys = []; #er = null;
  #assetBase = null; #assets = null; #urls = new Map(); #thumbs = true; #marks = [];

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: "open" });
    this.#shadow.innerHTML = `<style>${tokens}${css}</style>${ui}`;
    this.#shadow.querySelector(".export-svg").addEventListener("click", () => this.#download("svg"));
    this.#shadow.querySelector(".export-png").addEventListener("click", () => this.#download("png"));
    this.#canExport();
    this.#splitter();
    this.#finder();
    this.#keys();
    this.#shadow.querySelector(".er-toggle").addEventListener("click", () => this.showEr());
    this.#shadow.querySelector(".wf-toggle").addEventListener("click", e => {
      this.#thumbs = !this.#thumbs;
      e.currentTarget.setAttribute("aria-pressed", this.#thumbs);
      if (this.#model) this.#draw(this.#model);
    });
    this.#shadow.querySelector(".epic-select").addEventListener("change", e => {
      const v = e.target.value;
      this.epic = v === "all" ? null : v === "none" ? "" : v.slice(2);
    });
  }

  // ---- epics: the Epic list, and the slices the board shows ----
  get epic() { return this.getAttribute("epic"); }
  set epic(v) { if (v == null) this.removeAttribute("epic"); else this.setAttribute("epic", v); }
  tagEpic(names, epic) { return tagSlices(this.#source ?? "", names, epic); }
  startSlice(words, place = null) {
    const plan = planSlice(words, this.#model);
    if (plan.error) return plan;
    const r = addSlice(this.#source ?? "", plan, words, place);
    return r.error ? r : { ...r, plan };
  }
  #syncEpics(m) {
    const { list, none } = epics(m), epic = this.epic, box = this.#shadow.querySelector(".epic"), sel = box.querySelector("select");
    const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
    // An epic chosen but no longer in the model (renamed, say) stays listed, with no slices.
    const names = list.map(e => e.name);
    if (epic && !names.includes(epic)) list.push({ name: epic, count: 0 });
    box.hidden = !list.length;
    box.classList.toggle("on", epic !== null && list.length > 0);
    sel.innerHTML = opt("all", `All slices (${m.slices.length})`) + list.map(e => opt("e:" + e.name, `${e.name} (${e.count})`)).join("")
      + (none ? opt("none", `No epic (${none})`) : "");
    sel.value = epic === null ? "all" : epic === "" ? "none" : "e:" + epic;
  }

  // ---- find a slice: type to list matches; arrow keys and Enter, or a click, show one ----
  #finder() {
    const input = this.#shadow.querySelector(".find-input"), list = this.#shadow.querySelector(".find-list");
    const esc2 = s => esc(String(s).replace(/([a-z])([A-Z])/g, "$1 $2"));
    let matches = [], at = 0;
    const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); input.removeAttribute("aria-activedescendant"); };
    const mark = () => list.querySelectorAll("li[data-i]").forEach((li, i) => {
      li.setAttribute("aria-selected", i === at);
      if (i === at) { input.setAttribute("aria-activedescendant", li.id); li.scrollIntoView({ block: "nearest" }); }
    });
    const show = () => {
      matches = this.#model ? findSlices(this.#model, input.value) : [];
      at = 0;
      if (!input.value.trim()) return close();
      list.innerHTML = matches.length
        ? matches.map((m, i) => `<li role="option" id="find-${i}" data-i="${i}">${esc2(m.name)}${m.via ? `<small>${esc(m.via)}</small>` : ""}</li>`).join("")
        : `<li class="none" role="option" aria-disabled="true">No slice matches</li>`;
      list.hidden = false;
      input.setAttribute("aria-expanded", "true");
      mark();
    };
    const pick = i => {
      const m = matches[i];
      if (!m) return;
      // A slice outside the epic shown brings back every slice.
      if (!this.#shown?.slices.some(s => s.name === m.name)) this.epic = null;
      this.#ctl?.select(m.name, true, "find");
      input.value = "";
      close();
    };
    input.addEventListener("input", show);
    input.addEventListener("focus", () => { if (input.value.trim()) show(); });
    input.addEventListener("keydown", e => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (list.hidden) show();
        if (matches.length) at = (at + (e.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length;
        mark();
      } else if (e.key === "Enter") pick(at);
      else if (e.key === "Escape") { if (list.hidden) input.value = ""; close(); }
      else return;
      e.preventDefault();
    });
    // mousedown, so the pick happens before the input loses focus and closes the list.
    list.addEventListener("mousedown", e => { const li = e.target.closest("li[data-i]"); if (li) { e.preventDefault(); pick(+li.dataset.i); } });
    input.addEventListener("blur", close);
  }

  // ---- following the source: the selection, where its text is, and selecting for the page ----
  get selection() { const nid = this.#ctl?.selectedId(); return nid ? this.#fromId(nid) : null; }
  #fromId(nid) {
    const [a, ...rest] = nid.split(":"), slice = this.#shown?.slices[a === "slice" ? +rest[0] : +a];
    return slice ? { index: this.#model.slices.indexOf(slice), slice: slice.name, element: a === "slice" ? "slice" : rest.join(":") } : null;
  }
  // By name, so a selection survives slices added above it; the index tells repeated names apart.
  #indexOf({ index, slice }) {
    const S = this.#model?.slices ?? [];
    return slice == null ? index ?? -1 : S[index]?.name === slice ? index : S.findIndex(s => s.name === slice);
  }
  locate(sel) {
    const list = this.#elements()[this.#indexOf(sel)] ?? [];
    return list.find(s => s.el === (sel.element ?? "slice")) ?? list.find(s => s.el === "slice") ?? null;
  }
  at(line, file = null) {
    const r = this.#elementAt(line, file), s = r && this.#model?.slices[r.index];
    return s ? { index: r.index, slice: s.name, element: r.el } : null;
  }
  // False when the slice isn't on the board (it is in another epic). An element the board doesn't
  // draw, such as a command the slice doesn't write, selects its slice.
  show(sel, { scroll = true } = {}) {
    const i = this.#shown?.slices.indexOf(this.#model?.slices[this.#indexOf(sel)]) ?? -1, el = sel.element ?? "slice";
    if (i < 0) return false;
    return (el !== "slice" && this.#ctl.selectId(`${i}:${el}`, scroll)) || this.#ctl.selectId(`slice:${i}`, scroll);
  }
  focusSelection() { this.#ctl?.focus(); }
  showEr(id) { return this.#er?.open(id ?? this.#ctl?.erId()) ?? false; }
  // Show on board: the entity's slice comes back into view (every slice, if its epic isn't shown).
  #fromEr({ index, element }) {
    const sel = { index, slice: this.#model.slices[index]?.name, element };
    if (!this.#shown.slices.includes(this.#model.slices[index])) this.epic = null;
    if (this.show(sel)) { this.#picked(this.#ctl.selectedId(), "link"); this.focusSelection(); }
  }
  #picked(nid, how) {
    const sel = this.#fromId(nid);
    if (sel) this.dispatchEvent(new CustomEvent("teml-select", { detail: { ...sel, how, at: this.locate(sel) } }));
  }

  // ---- keys: / finds a slice, ? lists the keys (the board's own, then the page's moreKeys) ----
  get moreKeys() { return this.#moreKeys; }
  set moreKeys(k) { this.#moreKeys = k ?? []; this.#keyList(); }
  #keyList() {
    const KEYS = [["h j k l", "Move left, down, up or right to the nearest sticky and select it (arrow keys too)"], ["w  b", "Next or previous slice"],
      ["gg  G", "First or last slice"], ["e", "ER diagram of the selection"], ["v", "Wireframe of the selection, full size"], ["/", "Find a slice"], ["Enter", "Select"],
      ...(this.hasAttribute("insertable") ? [["o  O", "Add a slice after or before the selected one"]] : []), ["?", "Show or hide these keys"], ...this.#moreKeys];
    this.#shadow.querySelector(".keys-help dl").innerHTML = KEYS.map(([k, w]) => `<dt>${k.split(/\s+/).map(x => x === "or" ? " or " : `<kbd>${esc(x)}</kbd>`).join("")}</dt><dd>${esc(w)}</dd>`).join("");
  }
  #keys() {
    const help = this.#shadow.querySelector(".keys-help"), btn = this.#shadow.querySelector(".keys-toggle");
    const toggle = open => { help.hidden = !open; btn.setAttribute("aria-expanded", open); };
    this.#keyList();
    btn.addEventListener("click", () => toggle(help.hidden));
    help.querySelector(".keys-close").addEventListener("click", () => toggle(false));
    this.#shadow.querySelector(".scroller").addEventListener("keydown", e => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === "/") { e.preventDefault(); this.#shadow.querySelector(".find-input").focus(); }
      else if (e.key === "?") { e.preventDefault(); toggle(help.hidden); }
      else if (e.key === "Escape" && !help.hidden) toggle(false);
    });
  }

  // ---- split: drag the bar, or focus it and use the arrow keys, Home and End ----
  #splitter() {
    const bar = this.#shadow.querySelector(".splitter");
    const done = () => this.dispatchEvent(new CustomEvent("teml-split", { detail: { size: this.#size, hidden: this.hasAttribute("hide-details") } }));
    const toggle = hide => { this.toggleAttribute("hide-details", hide); done(); };
    this.#shadow.querySelector(".details-toggle").addEventListener("click", () => toggle(!this.hasAttribute("hide-details")));
    this.#shadow.querySelector(".details-rail").addEventListener("click", () => toggle(false));
    const at = e => { const r = this.getBoundingClientRect(); return (r.bottom - e.clientY - bar.offsetHeight / 2) / r.height * 100; };
    bar.addEventListener("pointerdown", e => { e.preventDefault(); bar.setPointerCapture(e.pointerId); bar.classList.add("dragging"); });
    bar.addEventListener("pointermove", e => { if (bar.hasPointerCapture(e.pointerId)) this.#resize(at(e)); });
    bar.addEventListener("lostpointercapture", () => { bar.classList.remove("dragging"); done(); });
    bar.addEventListener("keydown", e => {
      const to = { ArrowUp: this.#size + 5, ArrowDown: this.#size - 5, Home: 80, End: 10 }[e.key];
      if (to === undefined) return;
      e.preventDefault();
      this.#resize(to);
      done();
    });
  }
  #size = 30;
  #syncDetails() {
    const split = this.hasAttribute("split"), none = split && this.hasAttribute("no-details"), hidden = split && this.hasAttribute("hide-details"), q = s => this.#shadow.querySelector(s);
    q(".details-group").hidden = !split || none;
    q(".splitter").hidden = !split || hidden || none;
    q(".details-rail").hidden = !hidden || none;
    q(".details-toggle").textContent = hidden ? "Show details" : "Hide details";
    q(".details-toggle").setAttribute("aria-expanded", !hidden);
  }
  #resize(pct) {
    this.#size = Math.round(Math.min(80, Math.max(10, pct)));
    this.style.setProperty("--detail-size", this.#size + "%");
    const bar = this.#shadow.querySelector(".splitter");
    bar.setAttribute("aria-valuenow", this.#size);
    bar.setAttribute("aria-valuetext", `Details take ${this.#size}% of the height`);
  }

  // The export is what the board shows: with an epic chosen, that epic's slices, titled with it.
  toSVG() {
    const m = this.#shown;
    if (!m) return null;
    const e = this.epic;
    return toSVG(e === null ? m : { ...m, metadata: { ...m.metadata, name: `${m.metadata?.name ?? "Event model"} · ${e || "No epic"}` } });
  }

  // At up to 2x for sharp text, but within the canvas size browsers allow (Safari: about 16 million pixels).
  async toPNG() {
    const svg = this.toSVG();
    if (!svg) return null;
    const [, w, h] = svg.match(/width="(\d+)" height="(\d+)"/).map(Number);
    const scale = Math.min(2, Math.sqrt(16e6 / (w * h)), 32000 / w, 32000 / h);
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }));
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
      const ctx = canvas.getContext("2d");
      ctx.scale(scale, scale);
      ctx.drawImage(img, 0, 0, w, h);
      return await new Promise(r => canvas.toBlob(r, "image/png"));
    } finally { URL.revokeObjectURL(url); }
  }

  async #download(kind) {
    const blob = kind === "svg" ? (svg => svg && new Blob([svg], { type: "image/svg+xml" }))(this.toSVG()) : await this.toPNG();
    if (!blob) return;
    const name = String([this.#model.metadata?.name ?? "event-model", this.epic === null ? "" : this.epic || "no-epic"].join(" ")).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "event-model";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${name}.${kind}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  #canExport() {
    const ok = !!this.#shown?.slices?.length;
    this.#shadow.querySelectorAll(".export button").forEach(b => { b.disabled = !ok; });
  }

  connectedCallback() {
    if (this.#started) return;
    this.#started = true;
    this.addEventListener("pointerdown", () => { lastBoard = this; });
    // Inline TEML is parsed after the element's children are, which may be later than now.
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", () => this.#loadInitial(), { once: true });
    else queueMicrotask(() => this.#loadInitial());
  }

  #loadInitial() {
    if (this.#model || this.#source !== null) return;
    if (this.hasAttribute("src")) return this.#fetch(this.getAttribute("src"));
    const inline = this.querySelector('script[type="text/teml"]')?.textContent ?? this.textContent;
    this.#assetBase ??= document.baseURI;
    if (inline.trim()) this.source = dedent(inline);
  }

  attributeChangedCallback(name, old, value) {
    if (old === value) return;
    if (name === "src" && this.#started && value) this.#fetch(value);
    if (name === "select") this.#ctl?.select(value);
    if (name === "split") {
      if (value !== null) this.#resize(Number.parseFloat(value) || 30);
    }
    if (name === "split" || name === "hide-details" || name === "no-details") this.#syncDetails();
    if (name === "epic" && this.#model) { this.#draw(this.#model); this.#emit(); }
  }

  async #fetch(url) {
    const req = ++this.#req;
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`${res.status} ${res.statusText}`.trim());
      const text = await res.text();
      // Parts are read from beside the file; one that can't be read is reported by parse (E8).
      const parts = {}, at = new URL(url, document.baseURI);
      await Promise.all(parse(text).include.map(async p => {
        try { const r = await fetch(new URL(p, at)); if (r.ok) parts[p] = await r.text(); } catch { /* left out */ }
      }));
      if (req !== this.#req) return;
      this.#parts = parts;
      this.#assetBase = at.href; this.#urls.clear();
      this.source = text;
    } catch (e) {
      if (req !== this.#req) return;
      this.#problems = [{ level: "error", code: "LOAD", where: "", message: `Couldn't load ${url}: ${e.message}`, line: null, col: null }];
      this.#showProblems();
      this.#emit();
    }
  }

  get source() { return this.#source; }
  set source(text) {
    this.#source = String(text ?? "");
    const { data, model, problems, include, elements, elementAt } = parse(this.#source, { parts: this.#parts });
    this.#problems = problems;
    // While the YAML doesn't parse, the board and where its elements are written stay as they were.
    if (model) { this.#elements = elements; this.#elementAt = elementAt; }
    this.#data = data;
    this.#include = include;
    this.#stale = !model && !!this.#model;
    if (model) this.#draw(model);
    this.#showProblems();
    this.#emit();
  }

  // ---- wireframes: where relative paths load from, cached by path until that changes ----
  get assetBase() { return this.#assetBase; }
  set assetBase(url) { this.#assetBase = url ?? null; this.#assetsChanged(); }
  get assets() { return this.#assets; }
  set assets(fn) { this.#assets = typeof fn === "function" ? fn : null; this.#assetsChanged(); }
  #assetsChanged() { this.#urls.clear(); if (this.#model) this.#draw(this.#model); }
  #asset(key) {
    if (!this.#urls.has(key)) {
      const base = this.#assetBase;
      this.#urls.set(key, Promise.resolve(this.#assets ? this.#assets(key) : base ? new URL(key, base).href : null).catch(() => null));
    }
    return this.#urls.get(key);
  }

  get parts() { return this.#parts; }
  set parts(p) {
    this.#parts = p ?? {};
    if (this.#source !== null) this.source = this.#source;
  }
  get include() { return this.#include; }
  get mergedSource() { return this.#include.length && this.#data ? mergedText(this.#data) : this.#source; }

  get model() { return this.#model; }
  set model(m) {
    this.#source = null;
    this.#parts = {};
    this.#include = [];
    this.#data = null;
    this.#elements = () => [];
    this.#elementAt = () => null;
    this.#problems = [];
    this.#stale = false;
    this.#draw(m);
    this.#showProblems();
    this.#emit();
  }

  get problems() { return this.#problems; }

  // A base that doesn't parse compares as an empty model, so every slice shows as new.
  get base() { return this.#base; }
  set base(text) {
    this.#base = text == null ? null : parse(String(text)).model ?? { slices: [] };
    if (this.#model) { this.#draw(this.#model); this.#emit(); }
  }
  get baseAfter() { return this.#baseAfter; }
  set baseAfter(after) {
    this.#baseAfter = !!after;
    if (this.#model && this.#base) { this.#draw(this.#model); this.#emit(); }
  }

  #draw(m) {
    const keep = this.#ctl, was = keep && this.selection, erWas = this.#er?.current();
    keep?.destroy();
    this.#er?.destroy();
    this.#model = m;
    this.#changes = !this.#base ? null : this.#baseAfter ? diff(m, this.#base) : diff(this.#base, m);
    const root = this.#shadow;
    const epic = this.epic;
    this.#shown = showEpic(m, epic);
    this.#syncEpics(m);
    root.querySelector(".scroller").setAttribute("aria-label", `${m.metadata?.name ?? "Event model"} board${epic === null ? "" : `, ${epic ? `epic ${epic}` : "slices with no epic"}`}`);
    const empty = epic === null ? undefined : epic ? `No slice has <code>Epic: ${esc(epic)}</code>. Choose another epic, or All slices.` : "Every slice has an epic. Choose one, or All slices.";
    this.#ctl = mountBoard(root, this.#shown, { select: keep?.selected() ?? this.getAttribute("select"), zoom: keep?.zoom(), reveal: !keep, changes: this.#changes, baseAfter: this.#baseAfter, empty,
      thumbs: this.#thumbs, asset: key => this.#asset(key), onSelect: (nid, how) => this.#picked(nid, how), onEr: id => this.showEr(id),
      onInsert: this.hasAttribute("insertable") ? place => this.dispatchEvent(new CustomEvent("teml-insert", { detail: place })) : null });
    // The Wireframes button, once any screen shows a picture (with an epic, any of the whole model's).
    root.querySelector(".wf-group").hidden = !m.slices.some(s => (s.kind === "view" ? s.readBy : [s.trigger]).some(r => wfPicture(m, s, r)));
    if (was) this.show(was, { scroll: false });
    this.#er = mountEr(root, m, { onShow: at => this.#fromEr(at), onClose: () => this.focusSelection() });
    if (erWas) this.#er.open(erWas);
    this.#canExport();
    this.#paintMarks();
  }

  get marks() { return this.#marks; }
  set marks(list) { this.#marks = list ?? []; this.#paintMarks(); }
  #paintMarks() {
    const root = this.#shadow;
    root.querySelectorAll(".mark").forEach(e => e.remove());
    root.querySelectorAll(".chip.status.mark-hides").forEach(e => e.classList.remove("mark-hides"));
    root.querySelectorAll("[data-plain-label]").forEach(e => { e.setAttribute("aria-label", e.dataset.plainLabel); delete e.dataset.plainLabel; });
    if (!this.#shown) return;
    // An item may have several marks: its labels and counts are drawn and read out together.
    const byNode = new Map();
    for (const m of markTargets(this.#shown, this.#marks)) {
      const node = root.querySelector(`.board [data-id="${m.id}"]`);
      if (node) byNode.set(node, [...(byNode.get(node) ?? []), m]);
    }
    for (const [node, ms] of byNode) {
      const labels = ms.filter(m => m.label);
      for (const m of [...labels].reverse()) node.querySelector(".meta")?.insertAdjacentHTML("afterbegin", `<span class="chip mark mark-label${m.tone ? " " + esc(m.tone) : ""}">${esc(m.label)}</span>`);
      // A label replaces the status chip, on the board and when read out.
      if (labels.length) node.querySelector(".chip.status")?.classList.add("mark-hides");
      const count = ms.reduce((n, m) => n + m.count, 0);
      if (count) node.insertAdjacentHTML("beforeend", `<span class="mark mark-count" aria-hidden="true">${count}</span>`);
      const said = ms.flatMap(m => [m.label, m.count ? `${m.count}${m.say ? " " + m.say : ""}` : ""]).filter(Boolean);
      if (!said.length) continue;
      node.dataset.plainLabel = node.getAttribute("aria-label");
      const plain = labels.length ? node.dataset.labelNoStatus ?? node.dataset.plainLabel : node.dataset.plainLabel;
      node.setAttribute("aria-label", [plain, ...said].join(", "));
    }
  }

  #showProblems() {
    const box = this.#shadow.querySelector(".problems"), ps = this.#problems;
    box.hidden = !ps.length || this.hasAttribute("hide-problems");
    if (box.hidden) return;
    const n = l => ps.filter(p => p.level === l).length, errors = n("error"), warnings = n("warning");
    const count = (c, w) => c ? `${c} ${w}${c > 1 ? "s" : ""}` : "";
    box.querySelector("summary").textContent = [count(errors, "error"), count(warnings, "warning")].filter(Boolean).join(", ")
      + (this.#stale ? " · showing the last board that parsed" : "");
    box.classList.toggle("warnings-only", !errors);
    box.open = errors > 0;
    box.querySelector("ul").innerHTML = ps.map(p => `<li class="${p.level}"><span class="ln">${p.file ? esc(p.file) + ":" + p.line : p.line ? `line ${p.line}` : ""}</span><span class="code">${esc(p.code)}</span>`
      + `<span class="msg">${esc(p.message)}${p.where ? ` <span class="where">${esc(p.where)}</span>` : ""}</span></li>`).join("");
  }

  #emit() { this.dispatchEvent(new CustomEvent("teml-load", { detail: { model: this.#model, problems: this.#problems, changes: this.#changes } })); }
}

if (!customElements.get("teml-board")) customElements.define("teml-board", TemlBoard);
