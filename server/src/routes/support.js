import { Router } from "express";
import { z } from "zod";
import jwt from "jsonwebtoken";
import prisma from "../lib/prisma.js";
import asyncHandler from "../lib/asyncHandler.js";
import { rateLimit } from "../lib/rateLimit.js";
import { sendSupportMessage } from "../lib/mailer.js";

// The Support page's contact form. Works signed in or not; signed-in
// messages carry the account id so replies can find the account.
const router = Router();

const limiter = rateLimit({
  keyPrefix: "support",
  windowMs: 60 * 60 * 1000,
  max: 5,
  message: "You’ve sent a few messages already. Try again in an hour, or email us directly.",
});

const TOPICS = ["Bank alerts & the Android app", "Importing statements", "My account", "The money assistant", "Something isn’t working", "An idea", "Something else"];
const schema = z.object({
  name: z.string().trim().min(1, "Tell us your name").max(80),
  email: z.string().trim().email("Enter a valid email address so we can reply"),
  topic: z.enum(TOPICS),
  message: z.string().trim().min(10, "Tell us a little more").max(3000),
});

function signedInUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  try {
    const payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
    return payload.scope ? null : payload.userId;
  } catch {
    return null;
  }
}

router.get("/topics", (req, res) => res.json({ topics: TOPICS }));

router.post(
  "/",
  limiter,
  asyncHandler(async (req, res) => {
    const parsed = schema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const userId = signedInUser(req);
    if (userId && !(await prisma.user.findUnique({ where: { id: userId }, select: { id: true } }))) {
      return res.status(401).json({ error: "Please sign in again." });
    }
    try {
      await sendSupportMessage({ ...parsed.data, userId });
    } catch (err) {
      console.error("Support message not sent:", err.message);
      return res.status(502).json({ error: "We couldn’t send that just now. Please email us instead." });
    }
    res.json({ ok: true });
  })
);

export default router;
