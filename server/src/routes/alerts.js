import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import express, { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import asyncHandler from "../lib/asyncHandler.js";
import { rateLimit } from "../lib/rateLimit.js";
import { isDemoEmail } from "../lib/demo.js";
import { isMissingTable } from "../lib/categories.js";
import PostalMime from "postal-mime";
import { processAlert, pasteId } from "../lib/alertImport.js";
import { merchantName } from "../lib/merchant.js";

// Bank alerts (roadmap 1.8): forward your bank's alert emails to a private
// address and each one becomes a transaction; or paste an alert (SMS/email).
//
// Receiving email needs an inbound-email service (Postmark by default) that
// POSTs each message to /api/inbound/email. Configure on the API:
//   INBOUND_ADDRESS         the service's address, e.g. abc123@inbound.postmarkapp.com
//   INBOUND_WEBHOOK_SECRET  shared secret the service sends (Basic auth password or ?key=)

const inboundAddress = () => process.env.INBOUND_ADDRESS || "";
const emailConfigured = () => Boolean(inboundAddress() && process.env.INBOUND_WEBHOOK_SECRET);

function addressFor(token) {
  const [local, domain] = inboundAddress().split("@");
  return local && domain ? `${local}+${token}@${domain}` : null;
}

const newToken = () => crypto.randomBytes(12).toString("hex");

async function getOrCreateInbound(userId) {
  const found = await prisma.inboundAddress.findUnique({ where: { userId } });
  if (found) return found;
  return prisma.inboundAddress.create({ data: { userId, token: newToken() } });
}

function notReady(res, err) {
  if (isMissingTable(err)) {
    return res.status(503).json({ error: "Bank alerts are still being set up. Try again after the next update." });
  }
  throw err;
}

const present = (a) => ({
  id: a.id,
  source: a.source,
  subject: a.subject,
  status: a.status,
  reason: a.reason,
  amount: a.amount === null ? null : Number(a.amount),
  type: a.type,
  description: a.description,
  merchant: merchantName(a.description),
  date: a.date,
  createdAt: a.createdAt,
  transactionId: a.transactionId,
});

// ---- Signed-in routes --------------------------------------------------

export const alertsRouter = Router();
alertsRouter.use(requireAuth);

alertsRouter.get(
  "/",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { email: true } });
    const demo = isDemoEmail(user?.email);
    try {
      const inbound = demo ? null : await getOrCreateInbound(req.userId);
      const recent = await prisma.bankAlert.findMany({
        where: { userId: req.userId },
        orderBy: { createdAt: "desc" },
        take: 30,
      });
      const fresh = inbound?.gmailCodeAt && Date.now() - inbound.gmailCodeAt.getTime() < 48 * 3600 * 1000;
      res.json({
        emailConfigured: emailConfigured(),
        demo,
        address: emailConfigured() && inbound ? addressFor(inbound.token) : null,
        accountId: inbound?.accountId || null,
        // gmailCode holds either Gmail's numeric code or its confirmation link.
        gmailCode: fresh && !isLink(inbound.gmailCode) ? inbound.gmailCode : null,
        gmailLink: fresh && isLink(inbound.gmailCode) ? inbound.gmailCode : null,
        device: demo ? { connected: false } : presentDevice(await deviceLinkFor(req.userId)),
        // A forwarded alert has arrived, so Gmail forwarding is set up.
        emailWorking: demo ? false : (await prisma.bankAlert.count({ where: { userId: req.userId, source: "email" } })) > 0,
        recent: recent.map(present),
      });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

// What alerts added since a moment: open pages ask every so often, so new
// transactions appear by themselves. Without ?since, just the server's time.
alertsRouter.get(
  "/new",
  asyncHandler(async (req, res) => {
    const now = new Date();
    const since = new Date(String(req.query.since || ""));
    if (Number.isNaN(since.getTime())) return res.json({ now, items: [] });
    try {
      const items = await prisma.bankAlert.findMany({
        where: { userId: req.userId, status: "imported", source: { not: "paste" }, createdAt: { gt: since, lte: now } },
        orderBy: { createdAt: "desc" },
        take: 20,
      });
      res.json({ now, items: items.map(present) });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

alertsRouter.post(
  "/address/regenerate",
  asyncHandler(async (req, res) => {
    try {
      const inbound = await getOrCreateInbound(req.userId);
      const updated = await prisma.inboundAddress.update({
        where: { id: inbound.id },
        data: { token: newToken(), gmailCode: null, gmailCodeAt: null },
      });
      res.json({ address: emailConfigured() ? addressFor(updated.token) : null });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

alertsRouter.put(
  "/settings",
  asyncHandler(async (req, res) => {
    const parsed = z.object({ accountId: z.string().min(1).nullable() }).safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Choose an account" });
    const { accountId } = parsed.data;
    if (accountId) {
      const account = await prisma.account.findFirst({ where: { id: accountId, userId: req.userId }, select: { id: true } });
      if (!account) return res.status(404).json({ error: "Account not found" });
    }
    try {
      const inbound = await getOrCreateInbound(req.userId);
      await prisma.inboundAddress.update({ where: { id: inbound.id }, data: { accountId } });
      res.json({ accountId });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

// Undo: removes an alert and the transaction it created, so the same
// message can be shared again later if needed.
alertsRouter.delete(
  "/:id",
  asyncHandler(async (req, res) => {
    try {
      const alert = await prisma.bankAlert.findFirst({ where: { id: req.params.id, userId: req.userId } });
      if (!alert) return res.status(404).json({ error: "Alert not found" });
      const createdHere = alert.status === "imported" && alert.transactionId;
      await prisma.$transaction([
        ...(createdHere ? [prisma.transaction.deleteMany({ where: { id: alert.transactionId, userId: req.userId } })] : []),
        // Remembered, not deleted: the phone may send the same message again,
        // and a removed payment must not come back.
        prisma.bankAlert.update({ where: { id: alert.id }, data: { status: "removed", reason: null, transactionId: null } }),
      ]);
      res.status(204).end();
    } catch (err) {
      return notReady(res, err);
    }
  })
);

const pasteLimiter = rateLimit({
  keyPrefix: "alert-paste",
  windowMs: 15 * 60 * 1000,
  max: 60,
  message: "Too many alerts at once. Try again in a few minutes.",
});

const pasteSchema = z.object({
  text: z.string().trim().min(10, "Paste the whole alert").max(5000),
  accountId: z.string().min(1).nullish(),
  dryRun: z.boolean().optional(),
});

alertsRouter.post(
  "/paste",
  pasteLimiter,
  asyncHandler(async (req, res) => {
    const parsed = pasteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const { text, accountId, dryRun } = parsed.data;
    try {
      const inbound = await prisma.inboundAddress.findUnique({ where: { userId: req.userId } }).catch(() => null);
      const result = await processAlert(req.userId, {
        messageId: pasteId(text),
        source: "paste",
        text,
        accountId: accountId ?? inbound?.accountId ?? null,
        dryRun,
      });
      if (dryRun) {
        return result.preview
          ? res.json({ preview: { ...result.preview, date: result.preview.date } })
          : res.status(422).json({ error: result.reason || "Couldn’t read that alert." });
      }
      if (result.repeat) return res.json({ alert: present(result.alert), repeat: true });
      res.status(201).json({ alert: present(result.alert) });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

// ---- The phone's connection status ----------------------------------------

const STALE_MS = 48 * 60 * 60 * 1000;

async function deviceLinkFor(userId) {
  try {
    return await prisma.deviceLink.findUnique({ where: { userId } });
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

// Disconnects the current phone (its key stops working) and returns the link.
async function bumpDevice(userId) {
  try {
    return await prisma.deviceLink.upsert({
      where: { userId },
      create: { userId, version: 1 },
      update: { version: { increment: 1 }, connected: false, disconnectedAt: new Date() },
    });
  } catch (err) {
    if (isMissingTable(err)) return null;
    throw err;
  }
}

function presentDevice(link) {
  if (!link) return { connected: false };
  const seen = link.lastSeenAt ? new Date(link.lastSeenAt).getTime() : 0;
  return {
    connected: link.connected,
    // Connected, but the app hasn't checked in for two days (uninstalled, phone off…).
    quiet: link.connected && Date.now() - seen > STALE_MS,
    model: link.model,
    appVersion: link.appVersion,
    smsAllowed: link.smsAllowed,
    notificationsAllowed: link.notificationsAllowed,
    batteryFree: link.batteryFree ?? null,
    connectedAt: link.connectedAt,
    lastSeenAt: link.lastSeenAt,
    disconnectedAt: link.disconnectedAt,
  };
}

alertsRouter.post(
  "/device/disconnect",
  asyncHandler(async (req, res) => {
    const link = await bumpDevice(req.userId);
    res.json({ device: presentDevice(link) });
  })
);

// The Android app's token: it can only send SMS alerts (POST /api/inbound/sms),
// lasts a year, and stops working when the user makes a new alerts address
// ("Disconnect"), because it carries that address's token.
alertsRouter.post(
  "/device-token",
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId }, select: { name: true, email: true } });
    if (isDemoEmail(user?.email)) return res.status(403).json({ error: "The Android app works with your own account, not the demo." });
    try {
      const inbound = await getOrCreateInbound(req.userId);
      // A new key replaces any phone connected before (one phone at a time).
      const link = await bumpDevice(req.userId);
      const claims = { userId: req.userId, scope: "sms", a: inbound.token, ...(link ? { v: link.version } : {}) };
      const token = jwt.sign(claims, process.env.JWT_SECRET, { expiresIn: "365d" });
      const api = `${req.protocol}://${req.get("host")}/api`;
      res.json({ token, api, name: String(user?.name || "").split(/\s+/)[0] || "you" });
    } catch (err) {
      return notReady(res, err);
    }
  })
);

// ---- Inbound email webhook (called by the email service) ----------------

export const inboundRouter = Router();

function authorised(req) {
  const secret = process.env.INBOUND_WEBHOOK_SECRET;
  if (!secret) return false;
  const given =
    req.query.key ||
    (() => {
      const header = req.headers.authorization || "";
      if (!header.startsWith("Basic ")) return "";
      const decoded = Buffer.from(header.slice(6), "base64").toString();
      return decoded.slice(decoded.indexOf(":") + 1);
    })();
  const a = Buffer.from(String(given));
  const b = Buffer.from(secret);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

// Accepts Postmark's inbound JSON, or a generic { to, from, subject, text,
// html, messageId, date } shape from other services.
function normalise(body) {
  const recipients = [
    body.OriginalRecipient,
    body.To,
    ...(Array.isArray(body.ToFull) ? body.ToFull.map((t) => t.Email) : []),
    body.to,
    body.recipient,
  ]
    .filter(Boolean)
    .join(",");
  const hash = body.MailboxHash || (Array.isArray(body.ToFull) && body.ToFull.find((t) => t.MailboxHash)?.MailboxHash);
  const token = hash || /\+([a-f0-9]{24})@/i.exec(recipients)?.[1] || null;
  return {
    token: token ? String(token).toLowerCase() : null,
    from: String(body.From || body.FromFull?.Email || body.from || ""),
    subject: String(body.Subject || body.subject || ""),
    text: body.TextBody || body["stripped-text"] || body.text || "",
    html: body.HtmlBody || body.html || "",
    messageId: String(body.MessageID || body.messageId || body["Message-Id"] || ""),
    date: body.Date || body.date || null,
  };
}

const isLink = (value) => typeof value === "string" && value.startsWith("https://");

// Gmail's forwarding confirmation: older emails carry a numeric code (also in
// the subject as "(#123456789)"), newer ones only a confirmation link. Only
// links on Google's own domains are kept.
export function gmailConfirmation(mail) {
  const code = /\(#(\d{6,})\)/.exec(mail.subject)?.[1] || /confirmation code:\s*(\d{6,})/i.exec(mail.text)?.[1];
  if (code) return code;
  const body = `${mail.text || ""}\n${String(mail.html || "").replace(/&amp;/gi, "&")}`;
  const links = [...body.matchAll(/https:\/\/[a-z0-9.-]+\/[^\s"'<>)\]]+/gi)]
    .map((m) => m[0].replace(/[.,;]+$/, ""))
    .filter((url) => {
      try {
        const host = new URL(url).hostname;
        return host === "google.com" || host.endsWith(".google.com");
      } catch {
        return false;
      }
    });
  return links.find((url) => /\/vf-|confirm|verif/i.test(url)) || null;
}

// Shared by both inbound routes: find the user from the +token, keep Gmail's
// forwarding confirmation code, or turn the message into a transaction.
async function handleMail(mail, res) {
  if (!mail.token) return res.json({ ok: true, ignored: "no recipient token" });

  let inbound;
  try {
    inbound = await prisma.inboundAddress.findUnique({ where: { token: mail.token } });
  } catch (err) {
    if (isMissingTable(err)) return res.status(503).json({ error: "not ready" });
    throw err;
  }
  // Unknown address: accept so the sender doesn't retry forever.
  if (!inbound) return res.json({ ok: true, ignored: "unknown address" });

  if (/forwarding-noreply@google\.com/i.test(mail.from) || /gmail forwarding confirmation/i.test(mail.subject)) {
    const confirmation = gmailConfirmation(mail);
    if (confirmation) {
      await prisma.inboundAddress.update({ where: { id: inbound.id }, data: { gmailCode: confirmation, gmailCodeAt: new Date() } });
    } else {
      console.error("Gmail confirmation email had no code or link; subject:", mail.subject);
    }
    return res.json({ ok: true, gmailCode: Boolean(confirmation) });
  }

  const messageId =
    mail.messageId || "mail:" + crypto.createHash("sha256").update(mail.subject + mail.text + mail.html).digest("hex").slice(0, 32);
  const result = await processAlert(inbound.userId, {
    messageId,
    source: "email",
    sender: mail.from,
    subject: mail.subject,
    text: mail.text,
    html: mail.html,
    emailDate: mail.date,
    accountId: inbound.accountId,
  });
  return res.json({ ok: true, status: result.alert?.status });
}

// ---- SMS from the Android app ------------------------------------------

const smsLimiter = rateLimit({
  keyPrefix: "alert-sms",
  windowMs: 15 * 60 * 1000,
  max: 120,
  message: "Too many messages at once. Try again in a few minutes.",
});

const smsSchema = z.object({
  messages: z
    .array(
      z.object({
        text: z.string().trim().min(10).max(2000),
        sender: z.string().trim().max(40).optional(),
        receivedAt: z.number().int().positive().optional(),
        // "notification": read from a bank app's notification, not an SMS.
        source: z.enum(["sms", "notification"]).optional(),
      })
    )
    .min(1)
    .max(20),
});

async function deviceUser(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Bearer ")) return null;
  let payload;
  try {
    payload = jwt.verify(header.slice(7), process.env.JWT_SECRET);
  } catch {
    return null;
  }
  if (payload.scope !== "sms" || !payload.userId || !payload.a) return null;
  const inbound = await prisma.inboundAddress.findUnique({ where: { userId: payload.userId } });
  if (!inbound || inbound.token !== payload.a) return null;
  // Keys made after phone status existed carry a version; an older version
  // means this phone was disconnected or replaced.
  if (payload.v !== undefined) {
    const link = await deviceLinkFor(payload.userId);
    if (link && link.version !== payload.v) return null;
  }
  return inbound;
}

async function touchDevice(userId, data = {}) {
  try {
    const now = new Date();
    const link = await prisma.deviceLink.findUnique({ where: { userId } });
    await prisma.deviceLink.upsert({
      where: { userId },
      create: { userId, connected: true, connectedAt: now, lastSeenAt: now, ...data },
      update: { connected: true, lastSeenAt: now, ...(link?.connected ? {} : { connectedAt: now }), ...data },
    });
  } catch (err) {
    if (!isMissingTable(err)) console.error("Phone status not saved:", err.message);
  }
}

const helloSchema = z.object({
  model: z.string().trim().max(60).optional(),
  appVersion: z.string().trim().max(20).optional(),
  smsAllowed: z.boolean().optional(),
  notificationsAllowed: z.boolean().optional(),
  batteryFree: z.boolean().optional(),
});

// The app checks in: on connecting, when opened, and twice a day.
inboundRouter.post(
  "/device/hello",
  smsLimiter,
  express.json({ limit: "10kb" }),
  asyncHandler(async (req, res) => {
    let inbound;
    try {
      inbound = await deviceUser(req);
    } catch (err) {
      return notReady(res, err);
    }
    if (!inbound) return res.status(401).json({ error: "This phone is no longer connected. Connect it again from KoboPath." });
    const parsed = helloSchema.safeParse(req.body || {});
    await touchDevice(inbound.userId, parsed.success ? parsed.data : {});
    res.json({ ok: true });
  })
);

// The app was disconnected on the phone.
inboundRouter.post(
  "/device/bye",
  asyncHandler(async (req, res) => {
    let inbound;
    try {
      inbound = await deviceUser(req);
    } catch (err) {
      return notReady(res, err);
    }
    if (inbound) await bumpDevice(inbound.userId);
    res.json({ ok: true });
  })
);

inboundRouter.post(
  "/sms",
  smsLimiter,
  express.json({ limit: "200kb" }),
  asyncHandler(async (req, res) => {
    let inbound;
    try {
      inbound = await deviceUser(req);
    } catch (err) {
      return notReady(res, err);
    }
    if (!inbound) return res.status(401).json({ error: "This phone is no longer connected. Connect it again from KoboPath." });
    const parsed = smsSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Nothing to add" });
    await touchDevice(inbound.userId);

    const results = [];
    for (const message of parsed.data.messages) {
      const result = await processAlert(inbound.userId, {
        messageId: pasteId(message.text), // same id as sharing it, so the two never double up
        source: message.source || "sms",
        sender: message.sender || null,
        subject: message.sender || null,
        text: message.text,
        emailDate: message.receivedAt ? new Date(message.receivedAt) : null,
        accountId: inbound.accountId,
      });
      const a = result.alert;
      results.push({
        status: a.status,
        repeat: Boolean(result.repeat),
        type: a.type,
        amount: a.amount === null ? null : Number(a.amount),
        description: a.description,
        account: result.account?.name || null,
        newAccount: Boolean(result.account?.created),
      });
    }
    res.json({ results });
  })
);

const tokenFrom = (addresses) => /\+([a-f0-9]{24})@/i.exec(addresses)?.[1]?.toLowerCase() || null;

// Postmark-style JSON, or a generic { to, from, subject, text, html, ... }.
inboundRouter.post(
  "/email",
  express.json({ limit: "10mb" }),
  asyncHandler(async (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "Unauthorised" });
    return handleMail(normalise(req.body || {}), res);
  })
);

// Raw email (as received), e.g. from the Cloudflare Email Worker in
// cloudflare/email-worker.js: { to, from, raw }.
inboundRouter.post(
  "/raw",
  express.json({ limit: "10mb" }),
  asyncHandler(async (req, res) => {
    if (!authorised(req)) return res.status(401).json({ error: "Unauthorised" });
    const { to = "", from = "", raw = "" } = req.body || {};
    if (!raw) return res.status(400).json({ error: "raw email missing" });
    const email = await PostalMime.parse(String(raw));
    const recipients = [to, ...(email.to || []).map((t) => t.address), ...(email.deliveredTo ? [email.deliveredTo] : [])].join(",");
    return handleMail(
      {
        token: tokenFrom(recipients),
        from: String(email.from?.address || from),
        subject: String(email.subject || ""),
        text: email.text || "",
        html: email.html || "",
        messageId: String(email.messageId || ""),
        date: email.date || null,
      },
      res
    );
  })
);
