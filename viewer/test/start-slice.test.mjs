// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for start-slice.mjs: reading one sentence as a slice, and writing it into a document.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { planSlice, addSlice, pastOf, baseOf } from "../start-slice.mjs";

const ORDER = `apiVersion: teml.org/v-alpha-003
metadata: { name: Online shop }

actors:
  - Customer:
screens:
  - Checkout: { actor: Customer }
automations:
  - Confirmer: { description: Emails a confirmation for each new order. }

slices:
  - PlaceOrder:
      trigger: { screen: Checkout }
      events: [OrderPlaced]
`;
const model = t => parse(t).model;
const pick = p => ({ name: p.name, event: p.event, trigger: p.trigger, screen: p.screen });

test("a sentence names the slice, its event, and a screen for whoever does it", () => {
  assert.deepEqual(pick(planSlice("A librarian adds a new book to the catalogue")), {
    name: "AddBook", event: "BookAdded", trigger: { screen: "LibrarianScreen" },
    screen: { name: "LibrarianScreen", actor: "Librarian", isNew: true },
  });
  assert.equal(planSlice("Member searches for a book").name, "SearchBook");
  assert.deepEqual([planSlice("Guest checks in").name, planSlice("Guest checks in").event], ["CheckIn", "CheckedIn"]);
  assert.equal(planSlice("Sales manager approves the discount").screen.actor, "SalesManager");
});

test("a command or an event, written either way, gives the other", () => {
  for (const s of ["Place order", "PlaceOrder", "place_order", "Order placed", "OrderPlaced"]) {
    assert.deepEqual([planSlice(s).name, planSlice(s).event, planSlice(s).trigger], ["PlaceOrder", "OrderPlaced", null], s);
  }
  assert.deepEqual([planSlice("Lend book").event, planSlice("Book lent").name], ["BookLent", "LendBook"]);
  assert.deepEqual([planSlice("Register").name, planSlice("Register").event], ["Register", "Registered"]);
});

test("participles and base forms, regular and not", () => {
  const pairs = [["place", "placed"], ["add", "added"], ["apply", "applied"], ["stop", "stopped"], ["lend", "lent"],
    ["send", "sent"], ["pay", "paid"], ["cancel", "cancelled"], ["approve", "approved"], ["book", "booked"], ["update", "updated"]];
  for (const [b, p] of pairs) {
    assert.equal(pastOf(b), p);
    assert.equal(baseOf(p), b);
  }
  assert.equal(baseOf("order"), null);
});

test("the model is used: an actor's screen, an automation, and names already taken", () => {
  const M = model(ORDER);
  assert.deepEqual(pick(planSlice("customer cancels the order", M)), {
    name: "CancelOrder", event: "OrderCancelled", trigger: { screen: "Checkout" },
    screen: { name: "Checkout", actor: "Customer", isNew: false },
  });
  assert.deepEqual(planSlice("Confirmer sends a reminder", M).trigger, { automation: "Confirmer" });
  assert.equal(planSlice("The system records the payment", M).trigger, null);
  assert.match(planSlice("Order placed", M).error, /already a slice named PlaceOrder/);
  assert.match(planSlice("  ").error, /Type what you'd like/);
});

test("the slice goes at the end of the slices, with a note, and the screen at the end of the screens", () => {
  const said = "Guest pays the bill";
  const r = addSlice(ORDER, planSlice(said, model(ORDER)), said);
  assert.equal(r.text, ORDER.replace("  - Customer:\n", "  - Customer:\n  - Guest:\n").replace("  - Checkout: { actor: Customer }\n", "  - Checkout: { actor: Customer }\n  - GuestScreen: { actor: Guest }\n") + `
  # Started from "Guest pays the bill"
  - PayBill:
      trigger: { screen: GuestScreen }
      events: [BillPaid]
`);
  assert.equal(r.text.slice(r.from, r.to), `  # Started from "Guest pays the bill"
  - PayBill:
      trigger: { screen: GuestScreen }
      events: [BillPaid]`);
  const back = parse(r.text);
  assert.deepEqual(back.model.slices.map(s => s.name), ["PlaceOrder", "PayBill"]);
  assert.equal(back.model.screens.find(s => s.name === "GuestScreen").actor, "Guest");
});

test("lists that are missing or empty are made, and comments after the last slice stay put", () => {
  const plan = planSlice("Place order");
  assert.equal(addSlice("", plan).text, "slices:\n  - PlaceOrder:\n      events: [OrderPlaced]\n");
  assert.equal(addSlice("aggs:\n  - A: [id]", plan).text, "aggs:\n  - A: [id]\n\nslices:\n  - PlaceOrder:\n      events: [OrderPlaced]\n");
  assert.equal(addSlice("slices: []\nviews: []\n", plan).text, "slices:\n  - PlaceOrder:\n      events: [OrderPlaced]\nviews: []\n");
  assert.equal(addSlice("slices:\n  - A:\n      events: [B]   # kept\n# the end\n", plan).text,
    "slices:\n  - A:\n      events: [B]   # kept\n\n  - PlaceOrder:\n      events: [OrderPlaced]\n# the end\n");
  // A screen is added before the slices when there are no screens yet.
  const withScreen = addSlice("slices:\n  - A:\n      events: [B]\n", planSlice("Clerk places an order"));
  assert.match(withScreen.text, /^actors:\n  - Clerk:\n\nscreens:\n  - ClerkScreen: \{ actor: Clerk \}\n\nslices:\n/);
});

test("it refuses what it can't add to, and leaves the text alone", () => {
  const plan = planSlice("Place order");
  assert.match(addSlice("slices: [A, B]\n", plan).error, /isn't written as a list with one item per line/);
  assert.match(addSlice("slices:\n  - A: [\n", plan).error, /doesn't parse/);
  assert.match(addSlice("- just a list\n", plan).error, /isn't a TEML document/);
});

test("every spec example still checks after a slice is added", () => {
  for (const f of ["hotel.teml.yaml", "user-sketch.teml.yaml", "user-compliant.teml.yaml"]) {
    const text = fs.readFileSync(new URL(`../../spec/Examples/${f}`, import.meta.url), "utf8");
    const r = addSlice(text, planSlice("Front desk clerk checks in a walk-in guest", model(text)), "x");
    assert.ok(!r.error, f);
    const after = parse(r.text);
    assert.ok(after.model.slices.some(s => s.name === "CheckInWalkInGuest"), f);
    assert.ok(!after.problems.some(p => p.code === "YAML"), f);
  }
});

test("a slice can go before or after a named slice, and a comment over a slice stays with it", () => {
  const text = "slices:\n  - A:\n      events: [X]\n\n  # about B\n  - B:\n      events: [Y]\n";
  const plan = planSlice("Place order"), item = "  - PlaceOrder:\n      events: [OrderPlaced]\n";
  assert.equal(addSlice(text, plan, "", { after: "A" }).text,
    "slices:\n  - A:\n      events: [X]\n\n" + item + "\n  # about B\n  - B:\n      events: [Y]\n");
  assert.equal(addSlice(text, plan, "", { before: "B" }).text,
    "slices:\n  - A:\n      events: [X]\n\n" + item + "\n  # about B\n  - B:\n      events: [Y]\n");
  assert.equal(addSlice(text, plan, "", { before: "A" }).text, "slices:\n" + item + "\n  - A:\n      events: [X]\n\n  # about B\n  - B:\n      events: [Y]\n");
  assert.equal(addSlice(text, plan, "", { after: "B" }).text, text + "\n" + item);
  const r = addSlice(text, plan, "Place order", { before: "B" });
  assert.equal(r.text.slice(r.from, r.to), '  # Started from "Place order"\n  - PlaceOrder:\n      events: [OrderPlaced]');
  assert.deepEqual(parse(r.text).model.slices.map(s => s.name), ["A", "PlaceOrder", "B"]);
  assert.match(addSlice(text, plan, "", { after: "Z" }).error, /Z isn't written in this file's slices/);
});
