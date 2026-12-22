import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { rateLimit } from "../lib/rateLimit.js";
import { isMissingTable } from "../lib/categories.js";
import { isDemoEmail } from "../lib/demo.js";
import { DEFAULT_PREFS, prefsFor, runDaily, sendWeekly, readUnsubscribeToken, appUrl } from "../lib/notify.js";

// Email settings, the "send me one now" button, one-click unsubscribe, and
// the daily job Vercel Cron calls.

export const notificationsRouter = Router();
export const cronRouter = Router();

const apiBase = (req) => `${req.protocol}://${req.get("host")}`;
const unavailable = { error: "Email settings aren’t available yet. Try again in a few minutes." };

notificationsRouter.get(
  "/prefs",
  requireAuth,
  asyncHandler(async (req, res) => {
    try {
      const p = await prefsFor(req.userId);
      res.json({ weekly: p.weekly, bills: p.bills, lastWeeklyAt: p.lastWeeklyAt, available: true });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      res.json({ ...DEFAULT_PREFS, available: false });
    }
  })
);

const prefsSchema = z.object({ weekly: z.boolean().optional(), bills: z.boolean().optional() });

notificationsRouter.put(
  "/prefs",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = prefsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    try {
      const row = await prisma.emailPrefs.upsert({
        where: { userId: req.userId },
        create: { userId: req.userId, ...parsed.data },
        update: parsed.data,
      });
      res.json({ weekly: row.weekly, bills: row.bills, lastWeeklyAt: row.lastWeeklyAt, available: true });
    } catch (err) {
      if (!isMissingTable(err)) throw err;
      res.status(503).json(unavailable);
    }
  })
);

// "Send me this week's summary now", so people can see what it looks like.
notificationsRouter.post(
  "/preview",
  requireAuth,
  rateLimit({ keyPrefix: "email-preview", windowMs: 60 * 60 * 1000, max: 3, message: "You can send 3 previews an hour. Try again later." }),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.userId },
      select: { id: true, email: true, name: true, currency: true, emailVerified: true },
    });
    if (!user || isDemoEmail(user.email)) return res.status(400).json({ error: "Demo accounts can’t receive emails." });
    if (!user.emailVerified) return res.status(400).json({ error: "Verify your email address first." });
    try {
      await sendWeekly(user, { apiBase: apiBase(req), force: true });
    } catch (err) {
      console.error("Preview email failed:", err.message);
      return res.status(502).json({ error: "We couldn’t send the email just now. Try again in a minute." });
    }
    res.json({ sent: true, to: user.email });
  })
);

// Unsubscribe links. GET shows a page with a button (so link scanners that
// open emails can't unsubscribe anyone); POST does it, which is also what
// Gmail's own "Unsubscribe" button sends.
const page = (title, body) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#f2f3f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#111827;">
<div style="max-width:420px;margin:12vh auto;padding:24px;background:#fff;border-radius:18px;border:1px solid #e5e7eb;text-align:center;">
<p style="font-size:20px;font-weight:800;margin:0 0 12px;">KoboPath</p>${body}</div></body></html>`;
const label = (kind) => (kind === "weekly" ? "weekly summaries" : "bill and debt reminders");

notificationsRouter.get("/unsubscribe", (req, res) => {
  let claims;
  try {
    claims = readUnsubscribeToken(req.query.t);
  } catch {
    return res.status(400).type("html").send(page("Link not valid", `<p>This unsubscribe link isn’t valid. You can turn emails off in <a href="${appUrl()}/settings?open=emails">Settings</a>.</p>`));
  }
  const t = String(req.query.t).replace(/"/g, "&quot;");
  res.type("html").send(
    page(
      "Unsubscribe",
      `<p style="margin:0 0 18px;">Stop getting KoboPath ${label(claims.kind)}?</p>
      <form method="post"><input type="hidden" name="t" value="${t}">
      <button style="background:#0f766e;color:#fff;border:0;border-radius:999px;padding:12px 22px;font-size:15px;font-weight:700;cursor:pointer;">Unsubscribe</button></form>`
    )
  );
});

notificationsRouter.post(
  "/unsubscribe",
  // Forms and Gmail's one-click both send form-encoded bodies.
  (req, res, next) => {
    let raw = "";
    req.setEncoding("utf8");
    req.on("data", (chunk) => {
      raw += chunk;
      if (raw.length > 8192) req.destroy();
    });
    req.on("end", () => {
      req.form = new URLSearchParams(raw);
      next();
    });
  },
  asyncHandler(async (req, res) => {
    let claims;
    try {
      claims = readUnsubscribeToken(req.query.t || req.form.get("t"));
    } catch {
      return res.status(400).type("html").send(page("Link not valid", "<p>This unsubscribe link isn’t valid.</p>"));
    }
    const data = { [claims.kind]: false };
    await prisma.emailPrefs.upsert({ where: { userId: claims.userId }, create: { userId: claims.userId, ...data }, update: data }).catch((err) => {
      if (err.code !== "P2003") throw err; // account already deleted: nothing to stop
    });
    res
      .type("html")
      .send(page("Unsubscribed", `<p>Done. You won’t get ${label(claims.kind)} any more.</p><p style="font-size:14px;color:#6b7280;">Changed your mind? Turn them back on in <a href="${appUrl()}/settings?open=emails">Settings</a>.</p>`));
  })
);

// Called by Vercel Cron (see vercel.json). With CRON_SECRET set in Vercel,
// only Vercel can trigger it; without it, a stranger could only make it run
// early, since nothing is ever sent twice.
cronRouter.get(
  "/daily",
  asyncHandler(async (req, res) => {
    const secret = process.env.CRON_SECRET;
    if (secret && req.get("authorization") !== `Bearer ${secret}`) return res.status(401).json({ error: "Not allowed" });
    const result = await runDaily({ apiBase: apiBase(req) });
    console.log("Daily emails:", JSON.stringify(result));
    res.json(result);
  })
);
