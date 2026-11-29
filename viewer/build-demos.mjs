// SPDX-FileCopyrightText: 2024-2026 Marc Talcott
// SPDX-License-Identifier: Apache-2.0
// Builds one page with a board per feature example. Usage: node viewer/build-demos.mjs <out.html>
import { boardData, wireframes } from "./board-data.mjs";
import { page } from "./page.mjs";
import fs from "fs";
const ex = f => new URL("../spec/Examples/" + f, import.meta.url).pathname;
const DEMOS = [
  {
    key: "actors", tab: "Actors & screens", file: ex("features/actors-and-screens.teml.yaml"), select: "PlaceOrder",
    title: "Actors and screens",
    intro: "Each actor gets a swimlane across the top of the board, and the screens they use sit in that lane. Here a customer orders at a kiosk, and a barista starts and completes the order on a tablet.",
    notice: [
      "Two actor lanes, <b>Customer</b> and <b>Barista</b>, instead of one shared “Screens” lane.",
      "<b>Barista Tablet</b> issues two different commands, Start Order and Complete Order.",
      "Click a screen to see its actor and the commands it issues.",
    ],
  },
  {
    key: "views", tab: "View slices", file: ex("features/view-slices.teml.yaml"), select: "ShowQueue",
    title: "View slices",
    intro: "A view slice shows where a read model is read. It has a green read model with arrows up to whoever reads it: a screen, or an automation that works from it as a to-do list. Its specs say what the view shows after certain events.",
    notice: [
      "<b>Show Queue</b>: the barista's tablet shows the Order Queue.",
      "<b>Track Order</b>: one read model, shown on two screens to two different actors.",
      "<b>Notify Todo</b>: the Ready Notifier automation reads its to-do list, then issues Send Ready Text in the next slice.",
      "View slices are tagged <b>View</b> in their headings. Click one to see its Given / Then specs.",
    ],
  },
  {
    key: "systems", tab: "External system", file: ex("features/external-system.teml.yaml"), select: "ConfirmPayment",
    title: "An external system calls our API",
    intro: "The payment provider can't add events to our model. Its webhook calls our API, which issues our Confirm Payment command. Payment Confirmed is our own event, and it puts the order on our Receipt Sender automation's to-do list.",
    notice: [
      "<b>Payment Provider</b> has its own lane at the top, beside the Shopper, because it plays the same role: it starts one of our commands from outside.",
      "<b>Payment Confirmed</b> updates <b>Receipts To Send</b>. In <b>Receipt Todo</b>, the Receipt Sender reads that to-do list, then issues Send Receipt.",
      "<b>Confirm Payment</b>'s specs use When / Then like any user command, including an error case.",
    ],
  },
  {
    key: "existing", tab: "Existing slices", file: ex("features/existing-slices.teml.yaml"), select: "LendBook",
    title: "Existing and new slices",
    intro: "A model of changes to a running library system. Slices already built are marked existing; the rest are new. Status says what work is left, so an existing slice can still need work, such as a new field, which is usually less than building a slice.",
    notice: [
      "<b>Add Book</b> and <b>Return Book</b> are existing and completed: nothing to do.",
      "<b>Lend Book</b> and <b>Show My Loans</b> are existing but planned: each needs a due date added. Click one to see what changes.",
      "<b>Renew Loan</b> is new and planned: the whole slice is still to build.",
    ],
  },
  {
    key: "wireframes", tab: "Wireframes", file: ex("features/wireframes.teml.yaml"), select: "CheckIn",
    title: "Wireframes",
    intro: "A screen can show a picture of itself. The screen has a wireframe of its own, and a slice can give its own instead, showing the screen as it looks in that slice: here the front-desk console with its arrivals list, and with the check-in dialog open.",
    notice: [
      "Each <b>Front Desk Console</b> sticky shows the wireframe for its slice. <b>Check Out</b> gives none, so it shows the screen's own.",
      "Click a screen to see its wireframe large in the details, then click the picture, or press <b>v</b>, to see it full size. The arrow keys step through every wireframe on the board.",
      "The toolbar's <b>Wireframes</b> button hides the pictures for a more compact board.",
    ],
  },
  {
    key: "triggers", tab: "Several triggers", file: ex("features/several-triggers.teml.yaml"), select: "OpenTicket",
    title: "One command, several triggers",
    intro: "A command can be issued from more than one place. Here a support ticket is opened from the customer's help page, from an agent's console when a customer phones, and by the email gateway when a customer writes in. It is still one command and one event, so it is one slice.",
    notice: [
      "<b>Open Ticket</b> has three triggers, each in its own lane, and each with its own arrow to the command.",
      "Click the slice to see its triggers listed in the details.",
    ],
  },
  {
    key: "hotel", tab: "Full model: hotel", file: ex("hotel.teml.yaml"), select: "RecordPayment",
    title: "Everything together: the hotel",
    intro: "The classic Event Modeling hotel example, with four actors, five view slices, two automations, and a payment provider that calls our API.",
    notice: [
      "Actor lanes for <b>Guest</b>, <b>Manager</b>, <b>Front Desk</b> and <b>Housekeeping</b>, with the <b>Payment Provider</b> beside them.",
      "View slices: <b>Browse Rooms</b>, <b>Payment Todo</b> and <b>Confirmation Todo</b> (automations' to-do lists), <b>Show Bookings</b> (two screens) and <b>Cleaning List</b>.",
      "<b>Record Payment</b> is triggered by the provider's webhook. Its events update <b>Confirmations To Send</b>, which the Confirmation Emailer works from.",
    ],
  },
  {
    key: "returns", tab: "Full model: store returns", file: ex("returns.teml.yaml"), select: "InspectReturn",
    title: "Store returns",
    intro: "Returns for an online store whose ordering is already built. A customer returns part of an order, the carrier brings it back, the warehouse inspects it, and the payment provider refunds it.",
    notice: [
      "Ordering is marked <b>existing</b>: it is already built. Everything after it is new.",
      "Two external systems call our API: the <b>Carrier</b> (deliveries and return labels) and the <b>Payment Provider</b> (refunds).",
      "<b>Inspect Return</b> has two possible events: the return is approved, or flagged for support to decide.",
      "Two automations work from to-do lists: one asks for return labels, one issues refunds.",
    ],
  },
  {
    key: "clinic", tab: "Full model: clinic", file: ex("clinic.teml.yaml"), select: "BookAppointment",
    title: "Clinic appointments",
    intro: "Patients book online, get a text reminder, check in at the front desk and see a doctor. Three actors each have their own screens, and the front desk's console looks different in each slice that uses it.",
    notice: [
      "<b>Book Appointment</b> is issued from two screens: the patient's booking page and the front desk console.",
      "Click the <b>Front Desk Console</b> stickies: the day's schedule, the check-in dialog and the follow-ups list are each the screen's wireframe in that slice.",
      "An <b>SMS Gateway</b> calls our API when a patient confirms by text, and two scheduled automations send reminders and mark no-shows.",
    ],
  },
];
// Each example's wireframes are built in, by their path from the example's folder.
// path: the file in the spec's Examples folder, for its link on GitHub.
const data = DEMOS.map(({ file, ...d }) => {
  const { source, file: name, facts } = boardData(file);
  return { ...d, source, file: name, path: file.split("/spec/Examples/").pop(), facts, assets: wireframes(file) };
});
const out = process.argv[2] ?? "out/demos.html";
fs.writeFileSync(out, page("demo-template.html", { DATA: data }));
console.log("wrote", out, fs.statSync(out).size, "bytes");
