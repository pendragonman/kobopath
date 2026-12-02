import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { rateLimit } from "../lib/rateLimit.js";
import { orderRules, categorize } from "../lib/categorize.js";
import { DEFAULT_CATEGORIES, ensureCategories, isMissingTable } from "../lib/categories.js";
import { isDemoEmail } from "../lib/demo.js";
import { aiEnabled, aiModel, suggestCategories, suggestMapping, maskDigits, AiError } from "../lib/ai.js";
import { askAssistant } from "../lib/assistant.js";
import { applyProposal, ProposalError } from "../lib/proposals.js";

const router = Router();
router.use(requireAuth);

// Per-IP backstop on top of the per-user limit below.
const ipLimiter = rateLimit({
  keyPrefix: "ai",
  windowMs: 60 * 60 * 1000,
  max: 60,
  message: "Too many AI requests from this device. Try again later.",
});

// Per-user hourly cap, so one account can't run up the API bill.
const USER_LIMIT = 30;
const userCalls = new Map();
function userAllowed(userId) {
  const now = Date.now();
  const entry = userCalls.get(userId);
  if (!entry || entry.resetAt <= now) {
    userCalls.set(userId, { count: 1, resetAt: now + 60 * 60 * 1000 });
    return true;
  }
  entry.count += 1;
  return entry.count <= USER_LIMIT;
}

// Who may use AI right now: configured, not a demo account, under the limit.
async function gate(req, res) {
  if (!aiEnabled()) {
    res.status(503).json({ error: "The AI assistant isn’t switched on for this app yet.", code: "AI_NOT_CONFIGURED" });
    return false;
  }
  const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true } });
  if (!user || isDemoEmail(user.email)) {
    res.status(403).json({ error: "The AI assistant isn’t available in the demo. Create a free account to use it." });
    return false;
  }
  if (!userAllowed(req.userId)) {
    res.status(429).json({ error: "You’ve used the AI assistant a lot this hour. Try again later." });
    return false;
  }
  return true;
}

function sendAiError(res, err) {
  if (err instanceof AiError) return res.status(err.status).json({ error: err.message });
  throw err;
}

router.get(
  "/status",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true } });
    const demo = !user || isDemoEmail(user.email);
    res.json({ enabled: aiEnabled() && !demo, configured: aiEnabled(), demo, model: aiEnabled() ? aiModel() : null });
  })
);

const categorizeSchema = z.object({
  rows: z
    .array(
      z.object({
        description: z.string().max(200).nullish(),
        type: z.enum(["INCOME", "EXPENSE"]),
        amount: z.number().finite().nonnegative(),
      })
    )
    .min(1)
    .max(500, "Send at most 500 rows at a time"),
  fallbackCategory: z.string().trim().min(1).max(40).default("Other"),
});

// Your own keyword rules always win; AI is only asked about the rest, and
// only the narration, direction and amount are sent.
router.post(
  "/categorize",
  ipLimiter,
  asyncHandler(async (req, res) => {
    const parsed = categorizeSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    if (!(await gate(req, res))) return;

    const { rows, fallbackCategory } = parsed.data;
    let categories;
    try {
      await ensureCategories(req.userId);
      categories = await prisma.category.findMany({
        where: { userId: req.userId, archived: false },
        select: { name: true, kind: true },
      });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      categories = DEFAULT_CATEGORIES;
    }

    const rules = orderRules(await prisma.categoryRule.findMany({ where: { userId: req.userId } }));
    const results = rows.map((row) => {
      const rule = categorize(rules, row);
      return rule ? { category: rule.category, source: "rule" } : null;
    });

    const pending = rows
      .map((row, i) => ({ i, description: row.description || "", type: row.type, amount: row.amount }))
      .filter((row) => !results[row.i] && row.description.trim());

    let suggested = new Map();
    if (pending.length) {
      try {
        suggested = await suggestCategories(pending, categories, fallbackCategory);
      } catch (err) {
        return sendAiError(res, err);
      }
    }

    res.json({
      items: rows.map((_, i) =>
        results[i] ||
        (suggested.has(i) ? { category: suggested.get(i), source: "ai" } : { category: fallbackCategory, source: "fallback" })
      ),
      asked: pending.length,
    });
  })
);

const mapSchema = z.object({
  rows: z.array(z.array(z.union([z.string(), z.number(), z.null()])).max(40)).min(2).max(40),
});

// Works out where the headings are and which columns hold the date,
// description and amounts. Only the first rows go, with digit runs masked.
router.post(
  "/map",
  ipLimiter,
  asyncHandler(async (req, res) => {
    const parsed = mapSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Send the first rows of the file" });
    if (!(await gate(req, res))) return;

    const table = parsed.data.rows.slice(0, 25).map((cells) => cells.slice(0, 20).map((c) => maskDigits(c ?? "").slice(0, 60)));
    try {
      res.json(await suggestMapping(table));
    } catch (err) {
      return sendAiError(res, err);
    }
  })
);

const chatSchema = z.object({
  messages: z
    .array(z.object({ role: z.enum(["user", "assistant"]), content: z.string().trim().min(1).max(2000) }))
    .min(1)
    .max(20),
});

// The money assistant. The client keeps the conversation and sends the last
// few turns as plain text; the server looks up the user's data via tools.
router.post(
  "/chat",
  ipLimiter,
  asyncHandler(async (req, res) => {
    const parsed = chatSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Type a question first" });
    const history = parsed.data.messages;
    if (history[0].role !== "user" || history[history.length - 1].role !== "user") {
      return res.status(400).json({ error: "The conversation must start and end with your message" });
    }
    if (history.some((m, i) => i > 0 && m.role === history[i - 1].role)) {
      return res.status(400).json({ error: "Messages must alternate between you and the assistant" });
    }
    if (!(await gate(req, res))) return;

    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { id: true, name: true, currency: true } });
    try {
      res.json(await askAssistant(user, history));
    } catch (err) {
      return sendAiError(res, err);
    }
  })
);

// Applies a change the assistant proposed, once the person taps Confirm.
router.post(
  "/confirm",
  asyncHandler(async (req, res) => {
    const token = typeof req.body?.token === "string" ? req.body.token : "";
    if (!token) return res.status(400).json({ error: "Nothing to confirm" });
    try {
      const picked = req.body?.accountId;
      const options = picked === undefined ? {} : { accountId: typeof picked === "string" && picked ? picked : null };
      res.json(await applyProposal(req.userId, token, options));
    } catch (err) {
      if (err instanceof ProposalError) return res.status(409).json({ error: err.message });
      throw err;
    }
  })
);

export default router;
