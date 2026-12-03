import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { detectRecurring } from "../lib/recurring.js";
import { isMissingTable } from "../lib/categories.js";
import { computeSafeToSpend } from "../lib/safeToSpend.js";

const router = Router();
router.use(requireAuth);

// 13 months of history is enough to see yearly payments recur.
const HISTORY_DAYS = 400;

async function decisionsFor(userId) {
  try {
    const rows = await prisma.recurringDecision.findMany({ where: { userId } });
    return { map: new Map(rows.map((r) => [r.recurringId, r.status])), editable: true };
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    return { map: new Map(), editable: false };
  }
}

async function detectFor(userId) {
  const since = new Date(Date.now() - HISTORY_DAYS * 24 * 60 * 60 * 1000);
  const transactions = await prisma.transaction.findMany({
    where: { userId, transferGroupId: null, date: { gte: since } },
    select: { date: true, type: true, amount: true, category: true, description: true },
  });
  return detectRecurring(transactions);
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    const [found, decisions] = await Promise.all([detectFor(req.userId), decisionsFor(req.userId)]);

    const items = [];
    let dismissed = 0;
    for (const item of found) {
      const status = decisions.map.get(item.id);
      if (status === "DISMISSED") {
        dismissed += 1;
        continue;
      }
      // eslint-disable-next-line no-unused-vars
      const { key, ...rest } = item;
      items.push({ ...rest, status: status === "CONFIRMED" ? "confirmed" : "suggested" });
    }

    const sum = (list, field) => Math.round(list.reduce((total, i) => total + i[field], 0) * 100) / 100;
    const expenses = items.filter((i) => i.type === "EXPENSE");
    const income = items.filter((i) => i.type === "INCOME");
    const next30 = expenses.filter((i) => i.daysUntil <= 30);

    res.json({
      items,
      dismissed,
      editable: decisions.editable,
      totals: {
        monthlyExpenses: sum(expenses, "monthlyAmount"),
        monthlyIncome: sum(income, "monthlyAmount"),
        dueNext30Days: sum(next30, "amount"),
      },
    });
  })
);

// Account balances: opening balance plus every transaction (transfers too).
async function balancesFor(userId) {
  const [accounts, rows] = await Promise.all([
    prisma.account.findMany({ where: { userId }, select: { id: true, name: true, type: true, openingBalance: true, archived: true } }),
    prisma.transaction.groupBy({ by: ["accountId", "type"], where: { userId, accountId: { not: null } }, _sum: { amount: true } }),
  ]);
  const movement = new Map();
  for (const row of rows) {
    const value = Number(row._sum.amount || 0);
    movement.set(row.accountId, (movement.get(row.accountId) || 0) + (row.type === "INCOME" ? value : -value));
  }
  return accounts.map((a) => ({ ...a, balance: Number(a.openingBalance) + (movement.get(a.id) || 0) }));
}

// Detected recurring payments the person hasn't dismissed (dashboard insights).
export async function activeRecurringFor(userId) {
  const [found, decisions] = await Promise.all([detectFor(userId), decisionsFor(userId)]);
  return found.filter((item) => decisions.map.get(item.id) !== "DISMISSED");
}

// Exported so the money assistant can use the same figure.
export async function safeToSpendFor(userId, today = new Date()) {
  const [accounts, found, decisions] = await Promise.all([balancesFor(userId), detectFor(userId), decisionsFor(userId)]);
  const recurring = found.filter((item) => decisions.map.get(item.id) !== "DISMISSED");
  return computeSafeToSpend(accounts, recurring, today);
}

router.get(
  "/safe-to-spend",
  asyncHandler(async (req, res) => {
    res.json(await safeToSpendFor(req.userId));
  })
);

const decisionSchema = z.object({ status: z.enum(["CONFIRMED", "DISMISSED"]) });

router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const parsed = decisionSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Choose confirm or dismiss" });
    if (!/^[0-9a-f]{24}$/.test(req.params.id)) return res.status(404).json({ error: "Not found" });

    // Only allow decisions about payments actually detected for this user.
    const found = await detectFor(req.userId);
    if (!found.some((item) => item.id === req.params.id)) {
      return res.status(404).json({ error: "That recurring payment wasn’t found" });
    }

    try {
      await prisma.recurringDecision.upsert({
        where: { userId_recurringId: { userId: req.userId, recurringId: req.params.id } },
        create: { userId: req.userId, recurringId: req.params.id, status: parsed.data.status },
        update: { status: parsed.data.status },
      });
    } catch (err) {
      if (isMissingTable(err)) {
        return res.status(503).json({ error: "This feature is still being set up. Try again after the next update." });
      }
      throw err;
    }
    res.json({ ok: true });
  })
);

// Clears every dismissal so hidden payments show up as suggestions again.
router.delete(
  "/dismissed",
  asyncHandler(async (req, res) => {
    try {
      await prisma.recurringDecision.deleteMany({ where: { userId: req.userId, status: "DISMISSED" } });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
    }
    res.status(204).end();
  })
);

export default router;
