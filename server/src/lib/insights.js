import { merchantName } from "./merchant.js";

// Short notes for the dashboard, worked out from the person's own numbers
// (no AI, no cost). Returns at most `limit` items, most important first.
// Each item is data; the app writes the sentence, in the person's currency.
//
// txs: [{ id, date, type, amount, category, description }] for about the
//      last 4 months, transfers excluded.
// budgets: [{ category, limit, spent }] for this month.
// recurring: detected recurring payments the person hasn't dismissed.
// notes: ready-made items to rank with the rest (debts due, lib/debts.js).

const DAY = 86400000;
const round = (n) => Math.round(n * 100) / 100;
const startOfDay = (d) => {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
};
const median = (values) => {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function buildInsights({ txs, budgets = [], recurring = [], notes = [], today = new Date(), limit = 4 }) {
  const now = startOfDay(today);
  const day = now.getDate();
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysLeft = daysInMonth - day;
  const monthKey = (d) => `${d.getFullYear()}-${d.getMonth()}`;
  const thisMonth = monthKey(now);
  const items = [...notes];

  // 1. Category spending against the usual for this point in the month.
  const byMonth = new Map(); // category -> Map(monthKey -> total)
  for (const t of txs) {
    if (t.type !== "EXPENSE") continue;
    const d = new Date(t.date);
    if (d > new Date(now.getTime() + DAY)) continue;
    const key = monthKey(d);
    if (!byMonth.has(t.category)) byMonth.set(t.category, new Map());
    const m = byMonth.get(t.category);
    m.set(key, (m.get(key) || 0) + Number(t.amount));
  }
  const previousMonths = [1, 2, 3].map((back) => monthKey(new Date(now.getFullYear(), now.getMonth() - back, 1)));
  if (day >= 5) {
    for (const [category, months] of byMonth) {
      const past = previousMonths.map((k) => months.get(k)).filter((v) => v > 0);
      if (past.length < 2) continue;
      const usual = (past.reduce((a, b) => a + b, 0) / past.length) * (day / daysInMonth);
      const spent = months.get(thisMonth) || 0;
      const pct = usual > 0 ? Math.round(((spent - usual) / usual) * 100) : 0;
      if (pct >= 30 && spent - usual >= 5000) {
        items.push({ id: `up:${category}:${thisMonth}`, kind: "category_up", tone: "warn", rank: 40 + Math.min(pct, 300) / 10, category, pct, spent: round(spent), usual: round(usual) });
      } else if (pct <= -30 && usual >= 10000 && day >= 10) {
        items.push({ id: `down:${category}:${thisMonth}`, kind: "category_down", tone: "good", rank: 10, category, pct: -pct, spent: round(spent), usual: round(usual) });
      }
    }
  }

  // 2. Budgets used up or nearly.
  for (const b of budgets) {
    if (!(b.limit > 0)) continue;
    const pct = Math.round((b.spent / b.limit) * 100);
    if (pct >= 100) {
      items.push({ id: `over:${b.category}:${thisMonth}`, kind: "budget_over", tone: "bad", rank: 90, category: b.category, spent: round(b.spent), limit: round(b.limit), over: round(b.spent - b.limit) });
    } else if (pct >= 85 && daysLeft > 0) {
      items.push({ id: `near:${b.category}:${thisMonth}`, kind: "budget_near", tone: "warn", rank: 35, category: b.category, pct, left: round(b.limit - b.spent), daysLeft });
    }
  }

  // 3. Bills due in the next two days (or overdue).
  for (const r of recurring) {
    // Monthly or longer only: weekly "regulars" (food, transport) aren't bills.
    if (r.type !== "EXPENSE" || r.daysUntil > 2 || ["WEEKLY", "BIWEEKLY"].includes(r.cadence)) continue;
    items.push({
      id: `bill:${r.id}:${new Date(r.nextDate).toISOString().slice(0, 10)}`,
      kind: "bill_due",
      tone: r.overdue ? "bad" : "info",
      rank: r.overdue ? 80 : 70 - r.daysUntil,
      name: merchantName(r.name) || r.name,
      amount: r.amount,
      daysUntil: Math.max(0, r.daysUntil),
      overdue: Boolean(r.overdue),
    });
  }

  // 4. An unusually big payment in the last week.
  const last90 = txs.filter((t) => t.type === "EXPENSE" && now - startOfDay(t.date) <= 90 * DAY).map((t) => Number(t.amount));
  const typical = median(last90);
  const recentBig = txs
    .filter((t) => t.type === "EXPENSE" && now - startOfDay(t.date) <= 7 * DAY && Number(t.amount) >= Math.max(20000, typical * 4))
    .sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  if (recentBig && last90.length >= 10) {
    items.push({
      id: `big:${recentBig.id}`,
      kind: "big_spend",
      tone: "info",
      rank: 50,
      payee: merchantName(recentBig.description) || recentBig.description || recentBig.category,
      amount: round(Number(recentBig.amount)),
      date: new Date(recentBig.date).toISOString().slice(0, 10),
      times: typical > 0 ? Math.round(Number(recentBig.amount) / typical) : null,
    });
  }

  // 5. Money that came in during the last three days.
  const income = txs
    .filter((t) => t.type === "INCOME" && now - startOfDay(t.date) <= 3 * DAY && Number(t.amount) >= 10000)
    .sort((a, b) => Number(b.amount) - Number(a.amount))[0];
  if (income) {
    items.push({
      id: `in:${income.id}`,
      kind: "income_in",
      tone: "good",
      rank: 30,
      name: merchantName(income.description) || income.description || income.category,
      amount: round(Number(income.amount)),
      date: new Date(income.date).toISOString().slice(0, 10),
    });
  }

  return items
    .sort((a, b) => b.rank - a.rank)
    .slice(0, limit)
    .map(({ rank, ...rest }) => rest);
}
