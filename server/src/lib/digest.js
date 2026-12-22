import prisma from "./prisma.js";
import { merchantName } from "./merchant.js";
import { rateFor, BASE_CURRENCY } from "./fx.js";

// The weekly summary and bill reminder emails: what goes in them and how
// they look. Worked out from the person's own numbers, no AI.

const DAY = 86400000;
// Nigeria is UTC+1 all year (no daylight saving).
const LAGOS_OFFSET = 60 * 60 * 1000;

const round = (n) => Math.round(n * 100) / 100;
const esc = (text) =>
  String(text ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

// Midnight today in Lagos, as a real instant.
export function lagosToday(now = new Date()) {
  const l = new Date(now.getTime() + LAGOS_OFFSET);
  return new Date(Date.UTC(l.getUTCFullYear(), l.getUTCMonth(), l.getUTCDate()) - LAGOS_OFFSET);
}
// 0 = Sunday … 6 = Saturday, in Lagos.
export const lagosWeekday = (now = new Date()) => new Date(now.getTime() + LAGOS_OFFSET).getUTCDay();

const shortDate = (d) =>
  new Date(d).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Lagos" });

async function moneyFormatter(currency) {
  let code = currency || BASE_CURRENCY;
  let rate = 1;
  if (code !== BASE_CURRENCY) {
    const r = await rateFor(code).catch(() => null);
    if (r) rate = r.rate;
    else code = BASE_CURRENCY; // no rate today: show home currency rather than a wrong figure
  }
  const nf = new Intl.NumberFormat("en-NG", { style: "currency", currency: code, minimumFractionDigits: 2 });
  return (amount) => nf.format(round(Number(amount || 0) * rate));
}

// ---------- Weekly summary ----------

// Everything the weekly email needs. `recurring` and `safe` are passed in so
// the caller can reuse the same loaders as the app.
export async function buildWeekly(userId, { now = new Date(), recurring = [], safe = null } = {}) {
  const end = lagosToday(now);
  const start = new Date(end.getTime() - 7 * DAY);
  const prevStart = new Date(start.getTime() - 7 * DAY);
  const l = new Date(now.getTime() + LAGOS_OFFSET);
  const month = l.getUTCMonth() + 1;
  const year = l.getUTCFullYear();
  const monthStart = new Date(Date.UTC(year, month - 1, 1) - LAGOS_OFFSET);
  const since = monthStart < prevStart ? monthStart : prevStart;

  const [txs, budgets] = await Promise.all([
    prisma.transaction.findMany({
      where: { userId, transferGroupId: null, date: { gte: since, lt: end } },
      select: { date: true, type: true, amount: true, category: true, description: true },
    }),
    prisma.budget.findMany({ where: { userId, month, year } }),
  ]);

  let spent = 0;
  let received = 0;
  let spentBefore = 0;
  let biggest = null;
  const byCategory = new Map();
  const monthSpent = new Map();
  for (const t of txs) {
    const d = new Date(t.date);
    const amount = Number(t.amount);
    if (t.type === "EXPENSE" && d >= monthStart) monthSpent.set(t.category, (monthSpent.get(t.category) || 0) + amount);
    if (d >= start) {
      if (t.type === "EXPENSE") {
        spent += amount;
        byCategory.set(t.category, (byCategory.get(t.category) || 0) + amount);
        if (!biggest || amount > biggest.amount) {
          biggest = { amount, name: merchantName(t.description) || t.category, date: d };
        }
      } else if (t.type === "INCOME") received += amount;
    } else if (d >= prevStart && t.type === "EXPENSE") spentBefore += amount;
  }

  const categories = [...byCategory]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, total]) => ({ name, total: round(total), share: spent ? Math.round((total / spent) * 100) : 0 }));

  const budgetRows = budgets
    .map((b) => {
      const limit = Number(b.limitAmount);
      const used = monthSpent.get(b.category) || 0;
      return { category: b.category, limit, spent: round(used), pct: limit > 0 ? Math.round((used / limit) * 100) : 0 };
    })
    .filter((b) => b.limit > 0)
    .sort((a, b) => b.pct - a.pct)
    .slice(0, 4);

  const comingUp = recurring
    .filter((r) => r.type === "EXPENSE" && !r.overdue && r.daysUntil >= 0 && r.daysUntil <= 7 && !["WEEKLY", "BIWEEKLY"].includes(r.cadence))
    .slice(0, 5)
    .map((r) => ({ name: merchantName(r.name) || r.name || r.category, amount: r.amount, date: r.nextDate, daysUntil: r.daysUntil }));

  const change = spentBefore > 0 ? Math.round(((spent - spentBefore) / spentBefore) * 100) : null;

  return {
    from: start,
    to: new Date(end.getTime() - DAY),
    spent: round(spent),
    received: round(received),
    spentBefore: round(spentBefore),
    change,
    categories,
    biggest,
    budgets: budgetRows,
    comingUp,
    safe: safe && safe.hasAccounts ? { perDay: safe.perDay, status: safe.status, total: safe.safeToSpend } : null,
    empty: spent === 0 && received === 0 && comingUp.length === 0,
  };
}

const wrap = (inner, { appUrl, manageUrl, unsubUrl, why }) => `<!doctype html>
<html><body style="margin:0;padding:0;background:#f2f3f5;">
<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;max-width:520px;margin:0 auto;padding:24px 16px;color:#111827;">
  <p style="margin:0 0 16px;font-size:20px;font-weight:800;letter-spacing:-0.01em;">KoboPath</p>
  <div style="background:#ffffff;border-radius:18px;padding:22px;border:1px solid #e5e7eb;">${inner}
    <p style="margin:22px 0 4px;"><a href="${esc(appUrl)}" style="display:inline-block;background:#0f766e;color:#ffffff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:700;">Open KoboPath</a></p>
  </div>
  <p style="margin:16px 4px 0;font-size:12px;line-height:1.5;color:#6b7280;">${esc(why)}
    <a href="${esc(manageUrl)}" style="color:#6b7280;">Email settings</a> ·
    <a href="${esc(unsubUrl)}" style="color:#6b7280;">Unsubscribe</a></p>
</div></body></html>`;

const row = (left, right, colour = "#111827") =>
  `<tr><td style="padding:7px 0;border-top:1px solid #f0f1f3;font-size:14px;">${left}</td><td style="padding:7px 0;border-top:1px solid #f0f1f3;font-size:14px;text-align:right;font-weight:700;color:${colour};white-space:nowrap;">${right}</td></tr>`;
const heading = (text) => `<p style="margin:20px 0 6px;font-size:12px;font-weight:700;letter-spacing:0.06em;text-transform:uppercase;color:#6b7280;">${text}</p>`;

export async function renderWeekly(data, user, links) {
  const money = await moneyFormatter(user.currency);
  const first = String(user.name || "").split(/\s+/)[0] || "there";
  const range = `${shortDate(data.from)} – ${shortDate(data.to)}`;

  const changeText =
    data.change === null
      ? ""
      : data.change === 0
        ? "about the same as the week before"
        : data.change > 0
          ? `${data.change}% more than the week before`
          : `${-data.change}% less than the week before`;

  let html = `
    <p style="margin:0;font-size:15px;">Hi ${esc(first)}, here’s your week (${esc(range)}).</p>
    <table role="presentation" width="100%" style="margin-top:14px;border-collapse:collapse;"><tr>
      <td style="width:50%;padding:12px;background:#fef2f2;border-radius:14px;">
        <div style="font-size:12px;color:#6b7280;">You spent</div>
        <div style="font-size:22px;font-weight:800;color:#dc2626;">${esc(money(data.spent))}</div>
      </td>
      <td style="width:8px;"></td>
      <td style="width:50%;padding:12px;background:#f0fdf4;border-radius:14px;">
        <div style="font-size:12px;color:#6b7280;">Money in</div>
        <div style="font-size:22px;font-weight:800;color:#16a34a;">${esc(money(data.received))}</div>
      </td>
    </tr></table>`;
  if (changeText) html += `<p style="margin:10px 0 0;font-size:13px;color:#6b7280;">Spending was ${esc(changeText)}.</p>`;

  if (data.safe) {
    const safeLine =
      data.safe.status === "short"
        ? `Heads up: your upcoming bills are <strong>${esc(money(-data.safe.total))}</strong> more than what’s in your everyday accounts.`
        : `You can spend about <strong>${esc(money(data.safe.perDay))} a day</strong> and still cover your bills.`;
    html += `<p style="margin:14px 0 0;padding:12px 14px;background:#f0fdfa;border-radius:12px;font-size:14px;">${safeLine}</p>`;
  }

  if (data.categories.length) {
    html += heading("Where it went") + `<table role="presentation" width="100%" style="border-collapse:collapse;">`;
    for (const c of data.categories) html += row(`${esc(c.name)} <span style="color:#9ca3af;">· ${c.share}%</span>`, esc(money(c.total)));
    html += `</table>`;
    if (data.biggest) {
      html += `<p style="margin:8px 0 0;font-size:13px;color:#6b7280;">Biggest single spend: ${esc(data.biggest.name)}, ${esc(money(data.biggest.amount))} on ${esc(shortDate(data.biggest.date))}.</p>`;
    }
  }

  if (data.budgets.length) {
    html += heading("Budgets this month") + `<table role="presentation" width="100%" style="border-collapse:collapse;">`;
    for (const b of data.budgets) {
      const colour = b.pct >= 100 ? "#dc2626" : b.pct >= 85 ? "#d97706" : "#16a34a";
      html += row(`${esc(b.category)} <span style="color:#9ca3af;">· ${esc(money(b.spent))} of ${esc(money(b.limit))}</span>`, `${b.pct}%`, colour);
    }
    html += `</table>`;
  }

  if (data.comingUp.length) {
    html += heading("Coming up this week") + `<table role="presentation" width="100%" style="border-collapse:collapse;">`;
    for (const r of data.comingUp) html += row(`${esc(r.name)} <span style="color:#9ca3af;">· ${esc(shortDate(r.date))}</span>`, esc(money(r.amount)));
    html += `</table>`;
  }

  const text = [
    `Hi ${first}, here's your week (${range}).`,
    ``,
    `You spent ${money(data.spent)}. Money in: ${money(data.received)}.${changeText ? ` Spending was ${changeText}.` : ""}`,
    data.safe
      ? data.safe.status === "short"
        ? `Heads up: your upcoming bills are ${money(-data.safe.total)} more than what's in your everyday accounts.`
        : `You can spend about ${money(data.safe.perDay)} a day and still cover your bills.`
      : null,
    data.categories.length ? `\nWhere it went:\n${data.categories.map((c) => `- ${c.name}: ${money(c.total)} (${c.share}%)`).join("\n")}` : null,
    data.budgets.length ? `\nBudgets this month:\n${data.budgets.map((b) => `- ${b.category}: ${money(b.spent)} of ${money(b.limit)} (${b.pct}%)`).join("\n")}` : null,
    data.comingUp.length ? `\nComing up this week:\n${data.comingUp.map((r) => `- ${r.name}: ${money(r.amount)} on ${shortDate(r.date)}`).join("\n")}` : null,
    ``,
    `Open KoboPath: ${links.appUrl}`,
    `Email settings: ${links.manageUrl}`,
    `Unsubscribe: ${links.unsubUrl}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const subject = `Your week: ${money(data.spent)} spent${data.comingUp.length ? `, ${data.comingUp.length} bill${data.comingUp.length === 1 ? "" : "s"} coming up` : ""}`;
  return { subject, text, html: wrap(html, { ...links, why: "You get this every Monday because weekly summaries are on." }) };
}

// ---------- Bill reminders ----------

// Bills worth a reminder: monthly-or-longer expenses due today, tomorrow or
// the day after. Weekly "regulars" (food, transport) aren't bills.
export function billsDueSoon(recurring) {
  return recurring.filter(
    (r) => r.type === "EXPENSE" && !r.overdue && r.daysUntil >= 0 && r.daysUntil <= 2 && !["WEEKLY", "BIWEEKLY"].includes(r.cadence)
  );
}
export const billKey = (r) => `${r.id}:${new Date(r.nextDate).toISOString().slice(0, 10)}`;

const whenText = (days) => (days === 0 ? "today" : days === 1 ? "tomorrow" : "in 2 days");

export async function renderBills(bills, user, links, safe) {
  const money = await moneyFormatter(user.currency);
  const first = String(user.name || "").split(/\s+/)[0] || "there";
  const total = bills.reduce((sum, b) => sum + b.amount, 0);
  const named = bills.map((b) => ({ ...b, label: merchantName(b.name) || b.name || b.category }));

  let html = `<p style="margin:0;font-size:15px;">Hi ${esc(first)}, ${bills.length === 1 ? "a bill is" : "some bills are"} due soon:</p>
    <table role="presentation" width="100%" style="margin-top:10px;border-collapse:collapse;">`;
  for (const b of named) {
    html += row(`${esc(b.label)} <span style="color:#9ca3af;">· ${whenText(b.daysUntil)}, ${esc(shortDate(b.nextDate))}</span>`, esc(money(b.amount)));
  }
  if (bills.length > 1) html += row("<strong>Total</strong>", esc(money(total)));
  html += `</table>`;
  if (safe?.hasAccounts && safe.available < total) {
    html += `<p style="margin:14px 0 0;padding:12px 14px;background:#fef2f2;border-radius:12px;font-size:14px;">Your everyday accounts have <strong>${esc(money(safe.available))}</strong>, which isn’t enough to cover ${bills.length === 1 ? "it" : "them"}.</p>`;
  }
  html += `<p style="margin:12px 0 0;font-size:13px;color:#6b7280;">KoboPath spotted these from your past payments. If one is wrong, you can dismiss it on the Bills page.</p>`;

  const text = [
    `Hi ${first}, ${bills.length === 1 ? "a bill is" : "some bills are"} due soon:`,
    ...named.map((b) => `- ${b.label}: ${money(b.amount)} ${whenText(b.daysUntil)} (${shortDate(b.nextDate)})`),
    bills.length > 1 ? `Total: ${money(total)}` : null,
    ``,
    `Open KoboPath: ${links.appUrl}`,
    `Email settings: ${links.manageUrl}`,
    `Unsubscribe: ${links.unsubUrl}`,
  ]
    .filter((line) => line !== null)
    .join("\n");

  const firstBill = named[0];
  const subject =
    bills.length === 1
      ? `${firstBill.label}: ${money(firstBill.amount)} due ${whenText(firstBill.daysUntil)}`
      : `${bills.length} bills due soon (${money(total)})`;
  return { subject, text, html: wrap(html, { ...links, why: "You get these a couple of days before a bill is due because bill reminders are on." }) };
}

// ---------- Debt reminders ----------

const debtWhen = (days) =>
  days === 0 ? "due today" : days === 1 ? "due tomorrow" : days > 1 ? `due in ${days} days` : `${-days} day${days === -1 ? "" : "s"} late`;

// debts: from debtsToRemind (lib/debts.js).
export async function renderDebts(debts, user, links) {
  const money = await moneyFormatter(user.currency);
  const first = String(user.name || "").split(/\s+/)[0] || "there";
  const words = (d) => (d.direction === "I_OWE" ? `You owe ${d.person}` : `${d.person} owes you`);

  let html = `<p style="margin:0;font-size:15px;">Hi ${esc(first)}, a reminder about money that’s due:</p>
    <table role="presentation" width="100%" style="margin-top:10px;border-collapse:collapse;">`;
  for (const d of debts) html += row(`${esc(words(d))} <span style="color:#9ca3af;">· ${esc(debtWhen(d.daysUntil))}</span>`, esc(money(d.left)));
  html += `</table><p style="margin:12px 0 0;font-size:13px;color:#6b7280;">Already paid? Record it on the Debts page and these reminders stop.</p>`;

  const text = [
    `Hi ${first}, a reminder about money that's due:`,
    ...debts.map((d) => `- ${words(d)} ${money(d.left)}, ${debtWhen(d.daysUntil)}`),
    ``,
    `Already paid? Record it on the Debts page: ${links.appUrl}/debts`,
    `Email settings: ${links.manageUrl}`,
    `Unsubscribe: ${links.unsubUrl}`,
  ].join("\n");

  const subject = debts.length === 1 ? `${words(debts[0])} ${money(debts[0].left)}, ${debtWhen(debts[0].daysUntil)}` : `${debts.length} debts to sort out`;
  return { subject, text, html: wrap(html, { ...links, why: "You get these when a debt you wrote down is due because bill and debt reminders are on." }) };
}
