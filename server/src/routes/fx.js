import { Router } from "express";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { BASE_CURRENCY, rateFor } from "../lib/fx.js";

const router = Router();
router.use(requireAuth);

// Today's rate from the home currency to the user's chosen display currency.
router.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { currency: true } });
    const display = user?.currency || BASE_CURRENCY;
    const found = await rateFor(display);
    if (!found) {
      return res.status(503).json({ error: "Couldn’t get today’s exchange rate.", base: BASE_CURRENCY, display });
    }
    res.json({ base: BASE_CURRENCY, display, ...found });
  })
);

export default router;
