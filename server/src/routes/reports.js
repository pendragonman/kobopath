import { Router } from "express";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { buildNetWorth } from "../lib/netWorth.js";
import { buildInsights } from "../lib/insights.js";
import { activeRecurringFor } from "./recurring.js";
import { debtNotes, debtsFor } from "../lib/debts.js";

const router = Router();
router.use(requireAuth);

router.get(
  "/summary",
  asyncHandler(async (req, res) => {
    const month = parseInt(req.query.month) || new Date().getMonth() + 1;
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);

    const [incomeAgg, expenseAgg, allTimeIncome, allTimeExpense, goals] = await Promise.all([
      prisma.transaction.aggregate({
        where: {
          userId: req.userId,
          type: "INCOME",
          date: { gte: start, lt: end },
          transferGroupId: null,
        },
        _sum: { amount: true },
      }),
      prisma.transaction.aggregate({
        where: { userId: req.userId, type: "EXPENSE", date: { gte: start, lt: end }, transferGroupId: null },
        _sum: { amount: true },
      }),
      prisma.transaction.aggregate({
        where: { userId: req.userId, type: "INCOME", transferGroupId: null },
        _sum: { amount: true },
      }),
      prisma.transaction.aggregate({
        where: { userId: req.userId, type: "EXPENSE", transferGroupId: null },
        _sum: { amount: true },
      }),
      prisma.savingsGoal.aggregate({
        where: { userId: req.userId },
        _sum: { currentAmount: true },
      }),
    ]);

    const income = Number(incomeAgg._sum.amount || 0);
    const expenses = Number(expenseAgg._sum.amount || 0);
    const totalBalance =
      Number(allTimeIncome._sum.amount || 0) - Number(allTimeExpense._sum.amount || 0);

    res.json({
      month,
      year,
      income,
      expenses,
      net: income - expenses,
      totalBalance,
      savingsTotal: Number(goals._sum.currentAmount || 0),
    });
  })
);

router.get(
  "/by-category",
  asyncHandler(async (req, res) => {
    const month = parseInt(req.query.month) || new Date().getMonth() + 1;
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const type = req.query.type === "INCOME" ? "INCOME" : "EXPENSE";
    const start = new Date(year, month - 1, 1);
    const end = new Date(year, month, 1);

    const rows = await prisma.transaction.groupBy({
      by: ["category"],
      where: { userId: req.userId, type, date: { gte: start, lt: end }, transferGroupId: null },
      _sum: { amount: true },
      orderBy: { _sum: { amount: "desc" } },
    });

    res.json({
      items: rows.map((r) => ({ category: r.category, total: Number(r._sum.amount || 0) })),
    });
  })
);

router.get(
  "/trend",
  asyncHandler(async (req, res) => {
    const year = parseInt(req.query.year) || new Date().getFullYear();
    const start = new Date(year, 0, 1);
    const end = new Date(year + 1, 0, 1);

    const transactions = await prisma.transaction.findMany({
      where: { userId: req.userId, date: { gte: start, lt: end }, transferGroupId: null },
      select: { type: true, amount: true, date: true },
    });

    const months = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1,
      income: 0,
      expenses: 0,
    }));

    for (const t of transactions) {
      const m = t.date.getMonth();
      if (t.type === "INCOME") months[m].income += Number(t.amount);
      else months[m].expenses += Number(t.amount);
    }

    res.json({ year, items: months });
  })
);

// Net worth now and at each past month end. Archived accounts are left out,
// matching the Accounts page total.
router.get(
  "/net-worth",
  asyncHandler(async (req, res) => {
    const months = Math.min(24, Math.max(2, parseInt(req.query.months, 10) || 12));
    const accounts = await prisma.account.findMany({
      where: { userId: req.userId, archived: false },
      select: { id: true, name: true, type: true, openingBalance: true, createdAt: true },
    });
    const transactions = accounts.length
      ? await prisma.transaction.findMany({
          where: { userId: req.userId, accountId: { in: accounts.map((a) => a.id) } },
          select: { accountId: true, type: true, amount: true, date: true },
        })
      : [];
    res.json(buildNetWorth(accounts, transactions, { months }));
  })
);

// Short notes for the dashboard (see lib/insights.js).
router.get(
  "/insights",
  asyncHandler(async (req, res) => {
    const now = new Date();
    const since = new Date(now.getFullYear(), now.getMonth() - 3, 1);
    const month = now.getMonth() + 1;
    const year = now.getFullYear();
    const [txs, budgets, recurring, debts] = await Promise.all([
      prisma.transaction.findMany({
        where: { userId: req.userId, transferGroupId: null, date: { gte: since } },
        select: { id: true, date: true, type: true, amount: true, category: true, description: true },
      }),
      prisma.budget.findMany({ where: { userId: req.userId, month, year } }),
      activeRecurringFor(req.userId).catch(() => []),
      debtsFor(req.userId, now).catch(() => []),
    ]);
    const monthStart = new Date(year, month - 1, 1);
    const spentBy = new Map();
    for (const t of txs) {
      if (t.type === "EXPENSE" && new Date(t.date) >= monthStart) {
        spentBy.set(t.category, (spentBy.get(t.category) || 0) + Number(t.amount));
      }
    }
    res.json({
      items: buildInsights({
        txs,
        budgets: budgets.map((b) => ({ category: b.category, limit: Number(b.limitAmount), spent: spentBy.get(b.category) || 0 })),
        recurring,
        notes: debtNotes(debts),
        today: now,
      }),
    });
  })
);

export default router;
