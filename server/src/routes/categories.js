import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import {
  DEFAULT_CATEGORIES,
  KINDS,
  RESERVED_NAMES,
  ensureCategories,
  isMissingTable,
  isProtected,
} from "../lib/categories.js";

const router = Router();
router.use(requireAuth);

const color = z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour");
const name = z
  .string()
  .trim()
  .min(1, "Give the category a name")
  .max(40, "Keep the name under 40 characters")
  .refine((value) => !RESERVED_NAMES.includes(value.toLowerCase()), "That name is reserved");

const createSchema = z.object({ name, kind: z.enum(KINDS).default("EXPENSE"), color });
const updateSchema = z.object({
  name: name.optional(),
  kind: z.enum(KINDS).optional(),
  color: color.optional(),
  archived: z.boolean().optional(),
});

// How many transactions, budgets and rules use each category name.
async function usageFor(userId) {
  const [tx, budgets, rules] = await Promise.all([
    prisma.transaction.groupBy({
      by: ["category"],
      where: { userId, transferGroupId: null },
      _count: { _all: true },
    }),
    prisma.budget.groupBy({ by: ["category"], where: { userId }, _count: { _all: true } }),
    prisma.categoryRule.groupBy({ by: ["category"], where: { userId }, _count: { _all: true } }),
  ]);
  const usage = new Map();
  const bump = (rows, field) => {
    for (const row of rows) {
      const entry = usage.get(row.category) || { transactions: 0, budgets: 0, rules: 0 };
      entry[field] = row._count._all;
      usage.set(row.category, entry);
    }
  };
  bump(tx, "transactions");
  bump(budgets, "budgets");
  bump(rules, "rules");
  return usage;
}

const empty = { transactions: 0, budgets: 0, rules: 0 };

async function nameTaken(userId, value, exceptId) {
  const clash = await prisma.category.findFirst({
    where: { userId, name: { equals: value, mode: "insensitive" }, ...(exceptId ? { NOT: { id: exceptId } } : {}) },
    select: { id: true },
  });
  return Boolean(clash);
}

router.get(
  "/",
  asyncHandler(async (req, res) => {
    try {
      await ensureCategories(req.userId);
      const [items, usage] = await Promise.all([
        prisma.category.findMany({
          where: { userId: req.userId },
          orderBy: [{ archived: "asc" }, { name: "asc" }],
        }),
        usageFor(req.userId),
      ]);
      res.json({
        items: items.map((c) => ({ ...c, usage: usage.get(c.name) || empty })),
        editable: true,
      });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      // Database not updated yet: serve the defaults read-only so every
      // category picker keeps working.
      res.json({
        items: DEFAULT_CATEGORIES.map((c) => ({ ...c, id: c.name, archived: false, usage: empty })),
        editable: false,
      });
    }
  })
);

router.post(
  "/",
  asyncHandler(async (req, res) => {
    const parsed = createSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });

    await ensureCategories(req.userId);
    if (await nameTaken(req.userId, parsed.data.name)) {
      return res.status(409).json({ error: "You already have a category with that name" });
    }
    const category = await prisma.category.create({ data: { ...parsed.data, userId: req.userId } });
    res.status(201).json({ ...category, usage: empty });
  })
);

router.put(
  "/:id",
  asyncHandler(async (req, res) => {
    const parsed = updateSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });

    const category = await prisma.category.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!category) return res.status(404).json({ error: "Category not found" });

    const next = parsed.data;
    const renaming = next.name !== undefined && next.name !== category.name;
    if (isProtected(category) && (renaming || next.archived || (next.kind && next.kind !== "BOTH"))) {
      return res.status(400).json({
        error: "“Other” is the catch-all for imports and rules. You can change its colour only.",
      });
    }
    if (renaming && (await nameTaken(req.userId, next.name, category.id))) {
      return res.status(409).json({ error: "You already have a category with that name" });
    }

    const where = { userId: req.userId, category: category.name };
    try {
      const [updated] = await prisma.$transaction([
        prisma.category.update({ where: { id: category.id }, data: next }),
        // Renaming carries every record that used the old name with it.
        ...(renaming
          ? [
              prisma.transaction.updateMany({ where: { ...where, transferGroupId: null }, data: { category: next.name } }),
              prisma.budget.updateMany({ where, data: { category: next.name } }),
              prisma.categoryRule.updateMany({ where, data: { category: next.name } }),
            ]
          : []),
      ]);
      const usage = await usageFor(req.userId);
      res.json({ ...updated, usage: usage.get(updated.name) || empty });
    } catch (err) {
      if (err?.code === "P2002") {
        return res.status(409).json({
          error: "A budget for that name already exists in the same month. Remove it first, then rename.",
        });
      }
      throw err;
    }
  })
);

router.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    const category = await prisma.category.findFirst({ where: { id: req.params.id, userId: req.userId } });
    if (!category) return res.status(404).json({ error: "Category not found" });
    if (isProtected(category)) {
      return res.status(400).json({ error: "“Other” is the catch-all for imports and rules, so it can’t be deleted." });
    }

    const usage = (await usageFor(req.userId)).get(category.name) || empty;
    if (usage.transactions + usage.budgets + usage.rules > 0) {
      return res.status(409).json({
        error: "This category is in use. Archive it instead to hide it from new entries.",
        usage,
      });
    }
    await prisma.category.delete({ where: { id: category.id } });
    res.status(204).end();
  })
);

export default router;
