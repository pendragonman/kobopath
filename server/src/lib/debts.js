import { z } from "zod";
import prisma from "./prisma.js";

// Money lent and borrowed. What's left is always worked out from the
// payments recorded, never stored, so the two can't disagree.

export const DIRECTIONS = ["OWED_TO_ME", "I_OWE"];

const DAY = 86400000;
const round = (n) => Math.round(n * 100) / 100;
const oneLine = (text) => String(text).replace(/\s+/g, " ").trim();

const amount = z
  .number({ error: "Enter an amount" })
  .max(100_000_000_000, "That amount is too big")
  .transform(round)
  .refine((n) => n > 0, "Enter an amount above zero");
// A calendar day, stored as midnight UTC like the other typed-in dates.
const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Choose a valid date")
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
  }, "Choose a valid date")
  .transform((s) => new Date(`${s}T00:00:00Z`));

export const debtSchema = z.object({
  person: z.string({ error: "Enter a name" }).transform(oneLine).pipe(z.string().min(1, "Enter a name").max(60, "That name is too long")),
  direction: z.enum(DIRECTIONS, { error: "Choose who owes who" }),
  amount,
  dueDate: day.nullish().transform((d) => d || null),
  note: z.string().transform(oneLine).pipe(z.string().max(120, "Keep the note under 120 letters")).nullish().transform((n) => n || null),
});

export const paymentSchema = z.object({ amount, date: day });

// Today's date in Nigeria (UTC+1 all year), as midnight UTC, so it can be
// compared with a due date.
const todayInLagos = (now) => {
  const l = new Date(now.getTime() + 60 * 60 * 1000);
  return Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate());
};
const dayText = (d) => new Date(d).toISOString().slice(0, 10);

// A debt as the app shows it. row: a Debt with its payments.
export function describeDebt(row, now = new Date()) {
  const total = Number(row.amount);
  const paid = round(row.payments.reduce((sum, p) => sum + Number(p.amount), 0));
  const left = Math.max(0, round(total - paid));
  const settled = left === 0;
  const daysUntil = row.dueDate && !settled ? Math.round((new Date(row.dueDate).getTime() - todayInLagos(now)) / DAY) : null;
  return {
    id: row.id,
    person: row.person,
    direction: row.direction,
    amount: total,
    paid,
    left,
    settled,
    note: row.note,
    dueDate: row.dueDate ? dayText(row.dueDate) : null,
    daysUntil,
    overdue: daysUntil !== null && daysUntil < 0,
    createdAt: row.createdAt,
    payments: row.payments.map((p) => ({ id: p.id, amount: Number(p.amount), date: dayText(p.date) })),
  };
}

// Unpaid first, the soonest due at the top, then those with no date.
const order = (a, b) =>
  a.settled - b.settled || (a.daysUntil ?? Infinity) - (b.daysUntil ?? Infinity) || new Date(b.createdAt) - new Date(a.createdAt);
// Infinity - Infinity is NaN, which || treats as "equal": the newest wins.

export const withPayments = { payments: { orderBy: [{ date: "desc" }, { createdAt: "desc" }] } };

export async function debtsFor(userId, now = new Date()) {
  const rows = await prisma.debt.findMany({ where: { userId }, include: withPayments });
  return rows.map((r) => describeDebt(r, now)).sort(order);
}

export function debtTotals(debts) {
  const sum = (direction) => round(debts.filter((d) => d.direction === direction).reduce((s, d) => s + d.left, 0));
  return { owedToMe: sum("OWED_TO_ME"), iOwe: sum("I_OWE") };
}

// ---------- Reminders ----------

// Two emails at most for each due date: a day or two before, and on the day
// (or up to three days after, in case the daily job missed it).
const stage = (d) => (d.daysUntil === null ? null : d.daysUntil >= 1 && d.daysUntil <= 2 ? "soon" : d.daysUntil <= 0 && d.daysUntil >= -3 ? "due" : null);
export const debtKey = (d) => `debt:${d.id}:${d.dueDate}:${stage(d)}`;
export const debtsToRemind = (debts) => debts.filter((d) => !d.settled && stage(d));

// Notes for the bell on Home: due within two days, or late.
export const debtNotes = (debts) =>
  debts
    .filter((d) => !d.settled && d.daysUntil !== null && d.daysUntil <= 2)
    .map((d) => ({
      id: `debt:${d.id}:${d.dueDate}:${d.overdue ? "late" : "soon"}`,
      kind: "debt_due",
      tone: d.overdue ? "bad" : "info",
      rank: d.overdue ? 82 : 72 - d.daysUntil,
      person: d.person,
      direction: d.direction,
      amount: d.left,
      daysUntil: d.daysUntil,
    }));
