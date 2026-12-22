import test from "node:test";
import assert from "node:assert/strict";
import { debtKey, debtNotes, debtSchema, debtsToRemind, debtTotals, describeDebt, paymentSchema } from "../src/lib/debts.js";
import { renderDebts } from "../src/lib/digest.js";
import { buildInsights } from "../src/lib/insights.js";

const NOW = new Date("2026-12-22T06:00:00Z");
const debt = (over = {}, paid = [], now = NOW) =>
  describeDebt(
    {
      id: "d1", person: "Kemi", direction: "OWED_TO_ME", amount: "5000.00", note: null, createdAt: NOW,
      dueDate: new Date("2026-12-22T00:00:00Z"),
      payments: paid.map((amount, i) => ({ id: `p${i}`, amount, date: NOW })),
      ...over,
    },
    now
  );
const due = (day) => debt({ dueDate: new Date(`${day}T00:00:00Z`) });

test("what's left is the amount minus the payments", () => {
  const d = debt({ amount: "0.30" }, ["0.10", "0.10"]);
  assert.equal(d.left, 0.1);
  assert.equal(d.settled, false);
  assert.equal(debt({}, ["2000", "3000"]).settled, true);
  assert.equal(debt({}, ["5000"]).daysUntil, null);
});

test("due days follow the Nigerian calendar", () => {
  assert.equal(debt().daysUntil, 0);
  // 23:30 UTC on the 21st is already the 22nd in Lagos.
  assert.equal(debt({}, [], new Date("2026-12-21T23:30:00Z")).daysUntil, 0);
  assert.equal(due("2026-12-20").overdue, true);
  assert.equal(debt({ dueDate: null }).daysUntil, null);
});

test("totals count only what's left, each way", () => {
  assert.deepEqual(debtTotals([debt({}, ["1000"]), debt({ direction: "I_OWE" }), debt({}, ["5000"])]), { owedToMe: 4000, iOwe: 5000 });
});

test("reminds before, and again when due, but not for paid or old ones", () => {
  const reminded = (d) => debtsToRemind([d]).length === 1;
  assert.deepEqual(["2026-12-25", "2026-12-24", "2026-12-23", "2026-12-22", "2026-12-19", "2026-12-18"].map((d) => reminded(due(d))), [false, true, true, true, true, false]);
  assert.equal(reminded(debt({}, ["5000"])), false);
  assert.equal(reminded(debt({ dueDate: null })), false);
  assert.equal(debtKey(due("2026-12-24")).replace("24", "23"), debtKey(due("2026-12-23")), "same reminder on both days before");
  assert.notEqual(debtKey(debt()), debtKey(debt({}, [], new Date("2026-12-21T06:00:00Z"))), "a new one on the day");
});

test("the email says who owes who, and can't carry HTML", async () => {
  const links = { appUrl: "https://x", manageUrl: "https://x/m", unsubUrl: "https://x/u" };
  const mail = await renderDebts([debt({ person: "<b>Kemi</b>" }, ["1500"])], { name: "Ada O", currency: "NGN" }, links);
  assert.match(mail.subject, /owes you ₦3,500\.00, due today/);
  assert.ok(!mail.html.includes("<b>Kemi"));
  const mine = await renderDebts([debt({ direction: "I_OWE", dueDate: new Date("2026-12-21T00:00:00Z") })], { name: "Ada", currency: "NGN" }, links);
  assert.match(mine.subject, /You owe Kemi ₦5,000\.00, 1 day late/);
});

test("debts due show up in the notes on Home", () => {
  const [note] = buildInsights({ txs: [], notes: debtNotes([debt(), due("2027-01-20")]), today: NOW });
  assert.equal(note.kind, "debt_due");
  assert.equal(note.amount, 5000);
  assert.equal(note.rank, undefined);
});

test("bad input is refused", () => {
  const good = { person: " Kemi \n A ", direction: "I_OWE", amount: 10.005, dueDate: "2026-12-30", note: "" };
  assert.deepEqual(debtSchema.parse(good), { person: "Kemi A", direction: "I_OWE", amount: 10.01, dueDate: new Date("2026-12-30T00:00:00Z"), note: null });
  for (const bad of [{ person: "  " }, { amount: 0 }, { amount: -5 }, { amount: 0.001 }, { amount: null }, { dueDate: "2026-02-31" }, { direction: "X" }])
    assert.equal(debtSchema.safeParse({ ...good, ...bad }).success, false, JSON.stringify(bad));
  assert.equal(paymentSchema.safeParse({ amount: 5 }).success, false);
});
