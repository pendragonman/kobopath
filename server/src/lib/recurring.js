import crypto from "node:crypto";

// Recurring payment detection (roadmap 1.5).
//
// Works purely from transaction history: group transactions that look like
// the same payee, then keep the groups whose dates fall at a steady rhythm
// and whose amounts are similar. Nothing is stored except the user's
// confirm/dismiss decisions (see the Recurring model).

const DAY = 24 * 60 * 60 * 1000;

export const CADENCES = [
  { id: "WEEKLY", label: "Weekly", days: 7, min: 6, max: 8, perMonth: 52 / 12 },
  { id: "BIWEEKLY", label: "Every 2 weeks", days: 14, min: 12, max: 16, perMonth: 26 / 12 },
  { id: "MONTHLY", label: "Monthly", days: 30, min: 26, max: 35, months: 1, perMonth: 1 },
  { id: "BIMONTHLY", label: "Every 2 months", days: 61, min: 54, max: 68, months: 2, perMonth: 1 / 2 },
  { id: "QUARTERLY", label: "Quarterly", days: 91, min: 82, max: 100, months: 3, perMonth: 1 / 3 },
  { id: "YEARLY", label: "Yearly", days: 365, min: 350, max: 380, months: 12, perMonth: 1 / 12 },
];

// "POS PURCHASE DSTV 0042331 LAGOS" and "DSTV subscription" are different
// strings; we only strip the noise (long reference numbers, punctuation,
// case) so repeat payments with identical wording group together.
export function normaliseDescription(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/\d{3,}/g, " ")
    .replace(/[^a-z0-9& ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function recurringId(key) {
  return crypto.createHash("sha256").update(key).digest("hex").slice(0, 24);
}

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const startOfDay = (date) => {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  return d;
};

function addCadence(date, cadence) {
  const next = new Date(date);
  if (cadence.months) {
    const day = next.getDate();
    next.setDate(1);
    next.setMonth(next.getMonth() + cadence.months);
    const lastDay = new Date(next.getFullYear(), next.getMonth() + 1, 0).getDate();
    next.setDate(Math.min(day, lastDay));
  } else {
    next.setDate(next.getDate() + cadence.days);
  }
  return next;
}

function classify(gaps) {
  const typical = median(gaps);
  const cadence = CADENCES.find((c) => typical >= c.min && typical <= c.max);
  if (!cadence) return null;
  // Most gaps must sit in the band; one missed or doubled-up period is fine.
  const steady = gaps.filter((gap) => gap >= cadence.min && gap <= cadence.max).length;
  return steady / gaps.length >= 0.7 ? cadence : null;
}

// transactions: [{ date, type, amount, category, description }], transfers
// already excluded. Returns one entry per detected recurring payment.
export function detectRecurring(transactions, today = new Date()) {
  const now = startOfDay(today);
  const groups = new Map();

  for (const t of transactions) {
    const name = normaliseDescription(t.description);
    if (!name) continue;
    const key = `${t.type}|${name}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ ...t, date: startOfDay(t.date), amount: Number(t.amount) });
  }

  const results = [];
  for (const [key, rows] of groups) {
    rows.sort((a, b) => a.date - b.date);

    // Several payments to the same payee on one day count once.
    const byDay = [];
    for (const row of rows) {
      const last = byDay[byDay.length - 1];
      if (last && last.date.getTime() === row.date.getTime()) last.amount += row.amount;
      else byDay.push({ ...row });
    }

    // Yearly needs 2 payments; anything more frequent needs 3.
    if (byDay.length < 2) continue;
    const gaps = byDay.slice(1).map((row, i) => Math.round((row.date - byDay[i].date) / DAY));
    const cadence = classify(gaps);
    if (!cadence) continue;
    if (cadence.id !== "YEARLY" && byDay.length < 3) continue;

    // Amounts must be similar: most within 25% of the typical amount.
    const amounts = byDay.map((row) => row.amount);
    const overall = median(amounts);
    const similar = amounts.filter((a) => Math.abs(a - overall) <= overall * 0.25).length;
    if (similar / amounts.length < 0.7) continue;
    // Expect what was paid recently, so price rises and pay rises show up.
    const typicalAmount = median(amounts.slice(-3));

    const last = byDay[byDay.length - 1];
    const nextDate = addCadence(last.date, cadence);

    // Stopped if it's gone more than one and a half periods without a payment.
    const sinceLast = (now - last.date) / DAY;
    if (sinceLast > cadence.days * 1.5 + 3) continue;

    // Past its expected date but not long enough to count as stopped.
    const overdue = nextDate < now;

    // Name and category from the most recent payment, as written by the user.
    results.push({
      id: recurringId(key),
      key,
      name: (last.description || "").trim(),
      type: last.type,
      category: last.category,
      amount: Math.round(typicalAmount * 100) / 100,
      lastAmount: last.amount,
      cadence: cadence.id,
      cadenceLabel: cadence.label,
      monthlyAmount: Math.round(typicalAmount * cadence.perMonth * 100) / 100,
      occurrences: byDay.length,
      lastDate: last.date,
      nextDate,
      overdue,
      daysUntil: Math.round((startOfDay(nextDate) - now) / DAY),
    });
  }

  return results.sort((a, b) => a.nextDate - b.nextDate);
}
