import crypto from "node:crypto";
import prisma from "./prisma.js";
import { parseAlert, parseAlertDate } from "./alerts.js";
import { orderRules, categorize } from "./categorize.js";
import { aiEnabled, readAlertWithAI, suggestCategories } from "./ai.js";
import { ensureCategories, isMissingTable, DEFAULT_CATEGORIES } from "./categories.js";
import { isDemoEmail } from "./demo.js";
import { identifyBank, accountForBank } from "./banks.js";

const DAY = 86400000;

// "TRANSFER TO AGANYIN SPOT Moniepoint MFB *****09805/TRF|…" and "TRANSFER TO
// AGANYIN SPOT Moniepoint MFB" name the same payee: compare the first words.
const payeeWords = (text) =>
  String(text || "")
    .toLowerCase()
    .replace(/[^a-z ]+/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 1 && !["to", "from", "trf", "transfer", "nip", "the", "for"].includes(w))
    .slice(0, 3)
    .join(" ");
function samePayee(a, b) {
  const x = payeeWords(a);
  return x.length >= 4 && x === payeeWords(b);
}

const PROMO = /\b(coupons?|bonus(es)?|cash ?back|rewards?|vouchers?|promo(tion)?s?|offers?|discounts?|giveaways?|points|win|won|congratulations|referral|spin)\b/i;
const MONEY_MOVED = /\b(debit(ed)?|credit(ed)?|dr|cr|received|sent|transfer(red)?|paid|payment|withdraw(al|n)?|deposit(ed)?|purchase|reversal|reversed)\b/i;
const HAS_ACCOUNT = /\b(acct|a\/c|account no|bal|balance|avail)\b/i;

// Returns a reason when the message isn't a real debit or credit.
export function notAPayment({ source, text }) {
  const body = String(text || "");
  if (source === "notification") {
    if (PROMO.test(body)) return "Looks like a promotion, not a payment.";
    if (!MONEY_MOVED.test(body)) return "Not a debit or credit.";
    return null;
  }
  // Bank SMS and emails: a promotion without account or balance details.
  if (PROMO.test(body) && !HAS_ACCOUNT.test(body)) return "Looks like a promotion, not a payment.";
  return null;
}

export const pasteId = (text) => "paste:" + crypto.createHash("sha256").update(String(text).trim()).digest("hex").slice(0, 32);

async function pickCategory(userId, tx, useAi) {
  const rules = orderRules(await prisma.categoryRule.findMany({ where: { userId } }));
  const rule = categorize(rules, tx);
  if (rule) return rule.category;
  if (useAi && tx.description) {
    try {
      let categories;
      try {
        await ensureCategories(userId);
        categories = await prisma.category.findMany({ where: { userId, archived: false }, select: { name: true, kind: true } });
      } catch (err) {
        if (!isMissingTable(err)) throw err;
        categories = DEFAULT_CATEGORIES;
      }
      const picked = await suggestCategories([{ i: 0, ...tx }], categories, "Other");
      if (picked.has(0)) return picked.get(0);
    } catch (err) {
      console.error("Alert categorisation by AI failed:", err.message);
    }
  }
  return "Other";
}

// Turns one alert into a transaction (or records why it didn't) and returns
// the BankAlert row. Safe to call twice with the same messageId.
// sender: the SMS sender ID or email From, used to put the transaction in
// that bank's account (created if needed). accountId is the fallback when the
// bank can't be told.
export async function processAlert(userId, { messageId, source, sender, subject, text, html, emailDate, accountId, dryRun = false }) {
  const existing = dryRun ? null : await prisma.bankAlert.findUnique({ where: { userId_messageId: { userId, messageId } } });
  if (existing) return { alert: existing, repeat: true };

  const user = await prisma.user.findUnique({ where: { id: userId }, select: { email: true } });
  const useAi = aiEnabled() && user && !isDemoEmail(user.email);

  // Promotions (coupons, bonuses, cashback…) and app notifications that
  // aren't a debit or credit are recorded as "not a transaction".
  const notMoney = notAPayment({ source, text: `${subject || ""}\n${text || ""}\n${html ? html.replace(/<[^>]+>/g, " ") : ""}` });
  if (notMoney) {
    if (dryRun) return { preview: null, reason: notMoney };
    const alert = await prisma.bankAlert.create({
      data: { userId, messageId, source, subject: subject?.slice(0, 200) || null, status: "ignored", reason: notMoney },
    });
    return { alert };
  }

  let parsed = parseAlert({ text, html, subject });
  let tx = parsed.ok ? parsed.transaction : null;
  let reason = parsed.ok ? null : parsed.reason;
  let readBy = "rules";

  // Not readable by rules, or no description: let the AI have a go.
  if (useAi && (!parsed.ok || !parsed.confident) && reason !== "This doesn’t look like a transaction alert.") {
    try {
      const ai = await readAlertWithAI(`${subject || ""}\n${text || ""}\n${html ? html.replace(/<[^>]+>/g, " ") : ""}`);
      if (ai) {
        tx = { ...ai, date: parseAlertDate(ai.date) || tx?.date || null, description: tx?.description || ai.description, balance: tx?.balance ?? null };
        readBy = "ai";
        reason = null;
      }
    } catch (err) {
      console.error("Alert reading by AI failed:", err.message);
    }
  }

  const base = { userId, messageId, source, subject: subject?.slice(0, 200) || null };
  if (!tx) {
    if (dryRun) return { preview: null, reason };
    const alert = await prisma.bankAlert.create({ data: { ...base, status: "ignored", reason: reason || "Couldn’t read this alert." } });
    return { alert };
  }

  const date = tx.date || (emailDate ? new Date(emailDate) : new Date());
  const category = await pickCategory(userId, tx, useAi);
  const bank = identifyBank({ sender, subject });
  const preview = { ...tx, date, category, readBy, bank: bank?.name || null };
  if (dryRun) return { preview };

  // Same day (±1), same direction and amount, already recorded → duplicate.
  // (Alerts and statements describe the same payment differently, so the
  // description isn't compared.)
  // Other alerts mostly don't count: two genuine ₦2,000 transfers on one day
  // are two alerts with different message ids, and both should be recorded.
  // The exception is the same payment reported through two different
  // channels (email and app notification, SMS and email, a shared copy…):
  // it counts as one when the other report arrived within a few hours or
  // describes the same payee.
  const candidates = await prisma.transaction.findMany({
    where: {
      userId,
      type: tx.type,
      amount: tx.amount,
      transferGroupId: null,
      date: { gte: new Date(date.getTime() - DAY), lte: new Date(date.getTime() + DAY) },
    },
    select: { id: true },
    take: 20,
  });
  const alertRows = await prisma.bankAlert.findMany({
    where: { userId, transactionId: { in: candidates.map((c) => c.id) } },
    select: { transactionId: true, source: true, createdAt: true, description: true },
  });
  const fromAlerts = new Map(alertRows.map((a) => [a.transactionId, a]));
  const now = Date.now();
  const twin = candidates.find((c) => {
    const alert = fromAlerts.get(c.id);
    if (!alert) return true;
    if (alert.source === source) return false;
    const close = Math.abs(now - new Date(alert.createdAt).getTime()) <= 6 * 60 * 60 * 1000;
    return close || samePayee(alert.description, tx.description);
  });

  if (twin) {
    const alert = await prisma.bankAlert.create({
      data: { ...base, status: "duplicate", reason: "Already recorded", transactionId: twin.id, amount: tx.amount, type: tx.type, description: tx.description, date },
    });
    return { alert };
  }

  let account = await accountForBank(userId, bank, tx);
  if (!account && accountId) {
    account = await prisma.account.findFirst({ where: { id: accountId, userId, archived: false }, select: { id: true, name: true } });
  }
  const created = await prisma.transaction.create({
    data: { userId, type: tx.type, amount: tx.amount, category, description: tx.description, date, accountId: account?.id || null },
  });
  const alert = await prisma.bankAlert.create({
    data: { ...base, status: "imported", reason: readBy === "ai" ? "Read by AI" : null, transactionId: created.id, amount: tx.amount, type: tx.type, description: tx.description, date },
  });
  return { alert, transaction: created, account: account ? { name: account.name, created: Boolean(account.created) } : null };
}
