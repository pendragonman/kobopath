import { Router } from "express";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { isMissingTable } from "../lib/categories.js";
import { debtSchema, debtsFor, debtTotals, describeDebt, paymentSchema, withPayments } from "../lib/debts.js";

// Who owes the person, who they owe, and the payments made so far.

const router = Router();
router.use(requireAuth);

class Refused extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
const notFound = () => new Refused("That debt no longer exists.", 404);

// The table may not exist for a few minutes after an update.
const handle = (fn) =>
  asyncHandler(async (req, res) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err instanceof Refused) return res.status(err.status).json({ error: err.message });
      if (isMissingTable(err)) return res.status(503).json({ error: "Debts aren’t available yet. Try again in a few minutes." });
      throw err;
    }
  });

function read(schema, body) {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new Refused(parsed.error.issues[0].message);
  return parsed.data;
}

// Runs a change while holding the debt, so two taps at once can't both pay
// off the same amount.
const changeDebt = (userId, id, change) =>
  prisma.$transaction(async (tx) => {
    const held = await tx.$queryRaw`SELECT id FROM "Debt" WHERE id = ${id} AND "userId" = ${userId} FOR UPDATE`;
    if (!held.length) throw notFound();
    await change(tx, describeDebt(await tx.debt.findUnique({ where: { id }, include: withPayments })));
    return describeDebt(await tx.debt.findUnique({ where: { id }, include: withPayments }));
  });

router.get(
  "/",
  handle(async (req, res) => {
    const items = await debtsFor(req.userId);
    res.json({ items, totals: debtTotals(items) });
  })
);

router.post(
  "/",
  handle(async (req, res) => {
    const data = read(debtSchema, req.body);
    const row = await prisma.debt.create({ data: { ...data, userId: req.userId }, include: withPayments });
    res.status(201).json({ debt: describeDebt(row) });
  })
);

router.put(
  "/:id",
  handle(async (req, res) => {
    const data = read(debtSchema, req.body);
    const debt = await changeDebt(req.userId, req.params.id, async (tx, current) => {
      if (data.amount < current.paid) throw new Refused("The amount can’t be less than what’s already been paid back.");
      await tx.debt.update({ where: { id: current.id }, data });
    });
    res.json({ debt });
  })
);

router.delete(
  "/:id",
  handle(async (req, res) => {
    const { count } = await prisma.debt.deleteMany({ where: { id: req.params.id, userId: req.userId } });
    if (!count) throw notFound();
    res.status(204).end();
  })
);

router.post(
  "/:id/payments",
  handle(async (req, res) => {
    const data = read(paymentSchema, req.body);
    const debt = await changeDebt(req.userId, req.params.id, async (tx, current) => {
      if (current.settled) throw new Refused("This one is already fully paid.");
      if (data.amount > current.left) throw new Refused("That’s more than what’s left to pay.");
      await tx.debtPayment.create({ data: { ...data, debtId: current.id } });
    });
    res.status(201).json({ debt });
  })
);

router.delete(
  "/:id/payments/:paymentId",
  handle(async (req, res) => {
    const debt = await changeDebt(req.userId, req.params.id, async (tx, current) => {
      const { count } = await tx.debtPayment.deleteMany({ where: { id: req.params.paymentId, debtId: current.id } });
      if (!count) throw new Refused("That payment was already removed.", 404);
    });
    res.json({ debt });
  })
);

export default router;
