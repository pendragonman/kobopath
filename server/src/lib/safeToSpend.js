import { CADENCES } from "./recurring.js";

// Safe to spend (roadmap 3.1): the one number to check each day.
//
//   money in everyday accounts (cash, bank, wallet)
// − bills expected before the next income arrives (or before month end)
// = safe to spend, and that divided by the days left = per day.
//
// Savings, investments, cards and loans aren't counted as spendable. Bills
// come from detected recurring payments the user hasn't dismissed; weekly
// ones are counted as many times as they fall in the period.

const DAY = 24 * 60 * 60 * 1000;
const SPENDABLE = new Set(["CASH", "BANK", "WALLET"]);
const round = (n) => Math.round(n * 100) / 100;

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

function nextOccurrence(date, cadenceId) {
  const cadence = CADENCES.find((c) => c.id === cadenceId);
  const next = new Date(date);
  if (!cadence) return null;
  if (cadence.months) next.setMonth(next.getMonth() + cadence.months);
  else next.setDate(next.getDate() + cadence.days);
  return next;
}

// accounts: [{ name, type, balance, archived }]
// recurring: detectRecurring() items the user hasn't dismissed.
export function computeSafeToSpend(accounts, recurring, today = new Date()) {
  const now = startOfDay(today);
  const everyday = accounts.filter((a) => !a.archived && SPENDABLE.has(a.type));
  const available = round(everyday.reduce((sum, a) => sum + Math.max(0, a.balance), 0));

  // The period runs to the next expected income, if one is due within about
  // six weeks; otherwise to the end of this month.
  const monthEnd = new Date(now.getFullYear(), now.getMonth() + 1, 0);
  const paydays = recurring
    .filter((r) => r.type === "INCOME" && !r.overdue)
    .map((r) => ({ name: r.name, date: startOfDay(r.nextDate) }))
    .filter((p) => p.date > now && p.date - now <= 45 * DAY)
    .sort((a, b) => a.date - b.date);
  const payday = paydays[0] || null;
  const until = payday ? payday.date : monthEnd;
  // Days including today; on the last day of the month it's 1.
  const days = Math.max(1, Math.round((until - now) / DAY) + (payday ? 0 : 1));

  const bills = [];
  for (const item of recurring) {
    if (item.type !== "EXPENSE") continue;
    let date = startOfDay(item.nextDate);
    // An overdue bill is still to pay, so it counts today.
    if (date < now) date = now;
    let guard = 0;
    while (date < until || (!payday && date <= until)) {
      bills.push({ name: item.name, amount: round(item.amount), date: date.toISOString().slice(0, 10), overdue: Boolean(item.overdue) && guard === 0 });
      const next = nextOccurrence(date, item.cadence);
      if (!next || (guard += 1) > 10) break;
      date = startOfDay(next);
    }
  }
  bills.sort((a, b) => a.date.localeCompare(b.date));
  const billsTotal = round(bills.reduce((sum, b) => sum + b.amount, 0));
  const safe = round(available - billsTotal);

  return {
    hasAccounts: everyday.length > 0,
    accountsCounted: everyday.map((a) => a.name),
    available,
    bills,
    billsTotal,
    until: until.toISOString().slice(0, 10),
    untilKind: payday ? "payday" : "month_end",
    paydayName: payday?.name || null,
    days,
    safeToSpend: safe,
    perDay: safe > 0 ? round(safe / days) : 0,
    status: safe < 0 ? "short" : safe / days < 1000 ? "tight" : "ok",
  };
}
