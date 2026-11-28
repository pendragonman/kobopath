import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { orderRules, categorize } from "../lib/categorize.js";

const router = Router();
router.use(requireAuth);

const rowSchema = z.object({
  date: z.string().min(1),
  description: z.string().max(200).optional().nullable(),
  amount: z.number().finite().positive().max(1e12),
  type: z.enum(["INCOME", "EXPENSE"]),
  // Chosen in the preview (by hand or by the AI assistant); beats the rules.
  category: z.string().trim().min(1).max(40).optional(),
});

const importSchema = z.object({
  rows: z.array(rowSchema).min(1, "Nothing to import").max(2000, "Send at most 2000 rows at a time"),
  accountId: z.string().min(1).nullish(),
  fallbackCategory: z.string().trim().min(1).max(40).default("Other"),
  dryRun: z.boolean().optional(),
});

const day = (date) => date.toISOString().slice(0, 10);

// What counts as "the same transaction" when re-importing an overlapping file.
const fingerprint = (type, amount, description, dateKey) =>
  `${dateKey}|${type}|${Number(amount).toFixed(2)}|${String(description || "").trim().toLowerCase()}`;

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = importSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const { rows, accountId, fallbackCategory, dryRun } = parsed.data;

    if (accountId) {
      const account = await prisma.account.findFirst({
        where: { id: accountId, userId: req.userId },
        select: { id: true },
      });
      if (!account) return res.status(404).json({ error: "Account not found" });
    }

    const normalised = [];
    for (const [index, row] of rows.entries()) {
      const date = new Date(row.date);
      if (Number.isNaN(date.getTime())) {
        return res.status(400).json({ error: `Row ${index + 1} has an unrecognised date` });
      }
      normalised.push({
        date,
        description: row.description?.trim() || null,
        amount: row.amount,
        type: row.type,
        chosen: row.category || null,
      });
    }

    const rules = orderRules(await prisma.categoryRule.findMany({ where: { userId: req.userId } }));

    // Anything already recorded with the same type, amount, description and day
    // is a repeat of the same money movement, so it is skipped.
    const dates = normalised.map((row) => row.date.getTime());
    const existing = await prisma.transaction.findMany({
      where: {
        userId: req.userId,
        date: { gte: new Date(Math.min(...dates)), lte: new Date(Math.max(...dates)) },
      },
      select: { type: true, amount: true, description: true, date: true },
    });

    const seen = new Set(
      existing.map((t) => fingerprint(t.type, t.amount, t.description, day(t.date)))
    );

    // Transactions recorded from bank alerts describe a payment differently
    // from the statement, so match those on direction, amount and day (±1),
    // each alert transaction standing in for one statement row.
    const alertTx = await prisma.bankAlert
      .findMany({
        where: {
          userId: req.userId,
          status: "imported",
          date: { gte: new Date(Math.min(...dates) - 86400000), lte: new Date(Math.max(...dates) + 86400000) },
        },
        select: { type: true, amount: true, date: true },
      })
      .catch(() => []); // table not created yet
    const alertSlots = alertTx.map((a) => ({ type: a.type, amount: Number(a.amount), time: a.date.getTime(), used: false }));
    const matchesAlert = (row) => {
      const slot = alertSlots.find(
        (s) => !s.used && s.type === row.type && Math.abs(s.amount - row.amount) < 0.005 && Math.abs(s.time - row.date.getTime()) <= 1.5 * 86400000
      );
      if (slot) slot.used = true;
      return Boolean(slot);
    };

    const accepted = [];
    const preview = [];
    let duplicates = 0;

    for (const row of normalised) {
      const key = fingerprint(row.type, row.amount, row.description, day(row.date));
      const rule = row.chosen ? null : categorize(rules, row);
      const category = row.chosen || rule?.category || fallbackCategory;

      if (seen.has(key) || matchesAlert(row)) {
        duplicates += 1;
        preview.push({ ...row, date: day(row.date), category, duplicate: true, matchedBy: rule?.match || null });
        continue;
      }

      seen.add(key);
      accepted.push({ ...row, category });
      preview.push({ ...row, date: day(row.date), category, duplicate: false, matchedBy: rule?.match || null });
    }

    if (dryRun) {
      return res.json({
        preview,
        total: normalised.length,
        ready: accepted.length,
        duplicates,
      });
    }

    if (accepted.length > 0) {
      await prisma.transaction.createMany({
        data: accepted.map((row) => ({
          userId: req.userId,
          type: row.type,
          amount: row.amount,
          category: row.category,
          description: row.description,
          date: row.date,
          accountId: accountId || null,
        })),
      });
    }

    const byCategory = new Map();
    for (const row of accepted) {
      byCategory.set(row.category, (byCategory.get(row.category) || 0) + 1);
    }

    res.status(201).json({
      imported: accepted.length,
      duplicates,
      total: normalised.length,
      byCategory: [...byCategory.entries()]
        .map(([category, count]) => ({ category, count }))
        .sort((a, b) => b.count - a.count),
    });
  })
);

export default router;
