// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: FSL-1.1-ALv2
// Tests for the ER diagram's model, focus and layout in board/er.js.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import { parse } from "../../core/teml-core.mjs";
import { erModel, erFocus, erLayout } from "../board/er.js";

const here = f => new URL(f, import.meta.url).pathname;
const hotel = parse(fs.readFileSync(here("../../spec/Examples/hotel.teml.yaml"), "utf8")).model;
const er = erModel(hotel);
const kinds = id => [...erFocus(er, id).rel].filter(([, why]) => why !== "key").map(([x]) => x).sort();

test("entities: aggregates, commands, events, read models and named types, with their props", () => {
  const e = er.ents.get("evt:RoomBooked");
  assert.deepEqual(e.props.map(p => p.name), ["bookingId", "guestId", "roomNumber", "checkIn", "checkOut", "total"]);
  assert.deepEqual(e.at, { index: hotel.slices.findIndex(s => s.name === "BookRoom"), element: "evt:0" });
  assert.deepEqual(er.ents.get("type:RoomType").values, ["Single", "Double", "Suite"]);
  assert.equal(er.ents.get("type:RoomType").at, null);
  for (const k of ["agg", "cmd", "evt", "view", "type"]) assert.ok([...er.ents.keys()].some(id => id.startsWith(k + ":")), k);
});

test("an event links to its command, its aggregate and the read models it updates", () => {
  assert.deepEqual(kinds("evt:RoomBooked"), ["agg:BookingAgg", "cmd:BookRoom", "evt:RoomBooked", "view:GuestBookings", "view:PaymentsToRequest", "view:RoomAvailability"]);
});

test("an aggregate links to its commands and their events; a read model to its events and types", () => {
  const agg = kinds("agg:BookingAgg");
  assert.ok(agg.includes("cmd:BookRoom") && agg.includes("evt:RoomBooked") && agg.includes("type:BookingStatus"));
  assert.ok(!agg.includes("evt:GuestRegistered"));
  const view = kinds("view:GuestBookings");
  assert.ok(view.includes("evt:GuestRegistered") && view.includes("type:BookingSummary"));
});

test("entities sharing an identifier are related by it", () => {
  const f = erFocus(er, "evt:RoomBooked");
  assert.equal(f.rel.get("evt:PaymentReceived"), "key");
  assert.ok(f.shares.some(s => s.b === "evt:GuestRegistered" && s.bProp === "guestId"));
  assert.ok(!f.rel.has("evt:RoomAdded"), "roomNumber is text, not an identifier");
});

test("layout: linked shows fewer entities than keys, keys fewer than whole; columns by kind", () => {
  const f = erFocus(er, "evt:RoomBooked"), n = show => erLayout(er, f, { show }).boxes.length;
  assert.ok(n("linked") < n("keys") && n("keys") < n("whole"));
  assert.equal(n("whole"), er.ents.size);
  const L = erLayout(er, f, { show: "linked" }), x = id => L.boxes.find(b => b.ent.id === id).x;
  assert.ok(x("agg:BookingAgg") < x("cmd:BookRoom") && x("cmd:BookRoom") < x("evt:RoomBooked") && x("evt:RoomBooked") < x("view:GuestBookings"));
  assert.ok(L.lines.every(l => l.d.startsWith("M")));
});

test("a sketch: undefined props and views still make entities", () => {
  const { model } = parse(fs.readFileSync(here("../../spec/Examples/user-sketch.teml.yaml"), "utf8"));
  const s = erModel(model);
  assert.ok(s.ents.size > 0);
  for (const id of s.ents.keys()) assert.ok(erLayout(s, erFocus(s, id), { show: "whole" }).boxes.length === s.ents.size);
});
