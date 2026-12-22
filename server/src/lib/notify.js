import jwt from "jsonwebtoken";
import prisma from "./prisma.js";
import { isMissingTable } from "./categories.js";
import { isDemoEmail } from "./demo.js";
import { sendUserEmail } from "./mailer.js";
import { activeRecurringFor, safeToSpendFor } from "../routes/recurring.js";
import { buildWeekly, renderWeekly, billsDueSoon, billKey, renderBills, renderDebts, lagosWeekday } from "./digest.js";
import { debtKey, debtsFor, debtsToRemind } from "./debts.js";

// The daily email job (run by Vercel Cron each morning): bill and debt
// reminders any day, the weekly summary on Mondays. Everything sent is recorded in
// EmailPrefs so a rerun never sends the same email twice.

const DAY = 86400000;
const WEEK_GAP = 6 * DAY;
const TIME_BUDGET_MS = 45_000; // the function may run for 60s
const KEEP_KEYS = 200; // bills and debts already reminded about

export const DEFAULT_PREFS = { weekly: true, bills: true, lastWeeklyAt: null, billsSent: [] };

export function appUrl() {
  return String(process.env.CLIENT_ORIGIN || "http://localhost:5173").split(",")[0].trim().replace(/\/$/, "");
}

export function unsubscribeToken(userId, kind) {
  return jwt.sign({ scope: "unsub", userId, kind }, process.env.JWT_SECRET);
}
export function readUnsubscribeToken(token) {
  const claims = jwt.verify(String(token || ""), process.env.JWT_SECRET);
  if (claims.scope !== "unsub" || !["weekly", "bills"].includes(claims.kind)) throw new Error("bad token");
  return claims;
}

function linksFor(userId, kind, apiBase) {
  const app = appUrl();
  return {
    appUrl: app,
    manageUrl: `${app}/settings?open=emails`,
    unsubUrl: `${apiBase}/api/notifications/unsubscribe?t=${encodeURIComponent(unsubscribeToken(userId, kind))}`,
  };
}

export async function prefsFor(userId) {
  const row = await prisma.emailPrefs.findUnique({ where: { userId } });
  return row || { ...DEFAULT_PREFS };
}

// Builds and sends one weekly summary. Returns false when there's nothing
// worth saying (no money moved and no bills coming).
export async function sendWeekly(user, { apiBase, now = new Date(), force = false } = {}) {
  const [recurring, safe] = await Promise.all([
    activeRecurringFor(user.id).catch(() => []),
    safeToSpendFor(user.id, now).catch(() => null),
  ]);
  const data = await buildWeekly(user.id, { now, recurring, safe });
  if (data.empty && !force) return false;
  const links = linksFor(user.id, "weekly", apiBase);
  const mail = await renderWeekly(data, user, links);
  await sendUserEmail({ to: user.email, ...mail, unsubscribeUrl: links.unsubUrl });
  return true;
}

export async function runDaily({ apiBase, now = new Date() }) {
  const started = Date.now();
  const summary = { weekly: 0, bills: 0, debts: 0, skipped: 0, failed: 0, unfinished: 0 };

  let prefsRows;
  try {
    prefsRows = await prisma.emailPrefs.findMany();
  } catch (err) {
    // Without somewhere to record what was sent, sending could repeat.
    if (isMissingTable(err)) return { ...summary, note: "email settings table not created yet" };
    throw err;
  }
  const prefsBy = new Map(prefsRows.map((p) => [p.userId, p]));

  const users = (
    await prisma.user.findMany({
      where: { emailVerified: true },
      select: { id: true, email: true, name: true, currency: true },
    })
  ).filter((u) => !isDemoEmail(u.email));

  // Weekly summaries go out Monday; Tuesday and Wednesday catch anyone a
  // busy Monday run didn't reach.
  const weekday = lagosWeekday(now);
  const weeklyDay = weekday >= 1 && weekday <= 3;

  for (const user of users) {
    if (Date.now() - started > TIME_BUDGET_MS) {
      summary.unfinished += 1;
      continue;
    }
    const prefs = prefsBy.get(user.id) || DEFAULT_PREFS;
    const update = {};
    try {
      if (prefs.bills) {
        const recurring = await activeRecurringFor(user.id).catch(() => []);
        const sent = new Set(prefs.billsSent || []);
        const due = billsDueSoon(recurring).filter((r) => !sent.has(billKey(r)));
        if (due.length) {
          const safe = await safeToSpendFor(user.id, now).catch(() => null);
          const links = linksFor(user.id, "bills", apiBase);
          const mail = await renderBills(due, user, links, safe);
          await sendUserEmail({ to: user.email, ...mail, unsubscribeUrl: links.unsubUrl });
          update.billsSent = [...due.map(billKey), ...(prefs.billsSent || [])].slice(0, KEEP_KEYS);
          summary.bills += 1;
        }
        const debts = debtsToRemind(await debtsFor(user.id, now).catch(() => [])).filter((d) => !sent.has(debtKey(d)));
        if (debts.length) {
          const links = linksFor(user.id, "bills", apiBase);
          const mail = await renderDebts(debts, user, links);
          await sendUserEmail({ to: user.email, ...mail, unsubscribeUrl: links.unsubUrl });
          update.billsSent = [...debts.map(debtKey), ...(update.billsSent || prefs.billsSent || [])].slice(0, KEEP_KEYS);
          summary.debts += 1;
        }
      }
      const weeklyDue = !prefs.lastWeeklyAt || now - new Date(prefs.lastWeeklyAt) > WEEK_GAP;
      if (prefs.weekly && weeklyDay && weeklyDue) {
        if (await sendWeekly(user, { apiBase, now })) summary.weekly += 1;
        else summary.skipped += 1;
        // Recorded even when skipped, so a quiet week isn't retried all week.
        update.lastWeeklyAt = now;
      }
    } catch (err) {
      summary.failed += 1;
      console.error(`Daily email failed for ${user.id}:`, err.message);
    }
    if (Object.keys(update).length) {
      await prisma.emailPrefs.upsert({
        where: { userId: user.id },
        create: { userId: user.id, ...update },
        update,
      });
    }
  }
  return summary;
}
