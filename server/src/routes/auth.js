import { Router } from "express";
import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import { OAuth2Client } from "google-auth-library";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import requireAuth from "../middleware/auth.js";
import { generateCode, sendVerificationEmail, sendPasswordResetEmail } from "../lib/mailer.js";
import { rateLimit } from "../lib/rateLimit.js";
import asyncHandler from "../lib/asyncHandler.js";
import { createDemoUser, isDemoEmail, DEMO_TTL_HOURS } from "../lib/demo.js";
import { isMissingTable } from "../lib/categories.js";
import { BASE_CURRENCY, SUPPORTED } from "../lib/fx.js";

const router = Router();
const googleClient = new OAuth2Client(process.env.GOOGLE_CLIENT_ID);

const RESET_TTL_MINUTES = 30;
const MAX_FAILED_ATTEMPTS = 8;
const LOCK_MINUTES = 15;

const loginLimiter = rateLimit({
  keyPrefix: "login",
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: "Too many login attempts from this device. Try again in a few minutes.",
});
const signupLimiter = rateLimit({
  keyPrefix: "signup",
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many sign-up attempts from this device. Try again later.",
});
const resendLimiter = rateLimit({
  keyPrefix: "resend",
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many code requests. Wait a few minutes before trying again.",
});
const forgotLimiter = rateLimit({
  keyPrefix: "forgot",
  windowMs: 15 * 60 * 1000,
  max: 5,
  message: "Too many reset requests. Wait a few minutes before trying again.",
});
const demoLimiter = rateLimit({
  keyPrefix: "demo",
  windowMs: 60 * 60 * 1000,
  max: 10,
  message: "Too many demo sessions from this device. Try again later.",
});
const resetLimiter = rateLimit({
  keyPrefix: "reset",
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many attempts. Try again in a few minutes.",
});

// Emails are case-insensitive. Normalize (and trim) at the edge so signup,
// login, verification and password resets all agree on the stored form.
const emailField = z
  .string()
  .trim()
  .email()
  .transform((value) => value.toLowerCase());

const signupSchema = z.object({
  name: z.string().min(1).max(80),
  email: emailField,
  password: z.string().min(8).max(100),
});

const loginSchema = z.object({
  email: emailField,
  password: z.string().min(1),
});

const verifySchema = z.object({
  email: emailField,
  code: z.string().min(6).max(6),
});

const resendSchema = z.object({
  email: emailField,
});

const googleSchema = z.object({
  idToken: z.string().min(1),
});

const forgotSchema = z.object({
  email: emailField,
  // The browser sends its own origin so reset links come back to the right host
  // (production vs. localhost). Anything not on the allow-list is ignored.
  origin: z.string().url().optional(),
});

const resetSchema = z.object({
  token: z.string().min(20).max(200),
  password: z.string().min(8).max(100),
});

function hashToken(token) {
  return crypto.createHash("sha256").update(token).digest("hex");
}

function allowedOrigins() {
  return (process.env.CLIENT_ORIGIN || "http://localhost:5173")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}

function issueToken(userId, expiresIn = "30d") {
  return jwt.sign({ userId }, process.env.JWT_SECRET, { expiresIn });
}

function toPublicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    currency: user.currency,
    // Amounts are stored in this currency; `currency` is how they're shown.
    baseCurrency: BASE_CURRENCY,
    demo: isDemoEmail(user.email),
    createdAt: user.createdAt,
    // Which sign-in methods the account has, for the Settings profile card.
    // Never exposes the hash or Google id themselves.
    signIn: { password: Boolean(user.passwordHash), google: Boolean(user.googleId) },
  };
}

// Emails must be awaited before responding: on Vercel the function can be
// frozen as soon as the response is sent, which silently kills an in-flight
// SMTP send. Returns whether the email actually went out.
async function issueAndSendCode(user) {
  const code = generateCode();
  const expiry = new Date(Date.now() + 15 * 60 * 1000);
  await prisma.user.update({
    where: { id: user.id },
    data: { verificationCode: code, verificationCodeExpiry: expiry },
  });
  try {
    await sendVerificationEmail(user.email, user.name, code);
    return true;
  } catch (err) {
    console.error("Failed to send verification email:", err);
    return false;
  }
}

router.post(
  "/signup",
  signupLimiter,
  asyncHandler(async (req, res) => {
    const parsed = signupSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const { name, email, password } = parsed.data;

    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      const error = existing.googleId
        ? "This email is registered via Google. Use \"Continue with Google\" to log in."
        : "An account with this email already exists";
      return res.status(409).json({ error });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const user = await prisma.user.create({
      data: { name, email, passwordHash, emailVerified: false },
    });

    const emailSent = await issueAndSendCode(user);
    res.status(201).json({ needsVerification: true, email: user.email, emailSent });
  })
);

router.post(
  "/login",
  loginLimiter,
  asyncHandler(async (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const { email, password } = parsed.data;

    // Match case-insensitively: older rows may have been stored with mixed
    // case before emails were normalized at signup.
    const user = await prisma.user.findFirst({
      where: { email: { equals: email, mode: "insensitive" } },
    });
    if (!user || !user.passwordHash) {
      return res.status(401).json({ error: "Invalid email or password" });
    }

    // Durable lockout, so a targeted attack cannot just rotate IPs.
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutes = Math.max(
        1,
        Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000)
      );
      return res.status(429).json({
        error: `Too many failed attempts. Try again in ${minutes} minute${minutes === 1 ? "" : "s"}.`,
      });
    }

    const valid = await bcrypt.compare(password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= MAX_FAILED_ATTEMPTS;

      await prisma.user.update({
        where: { id: user.id },
        data: {
          // Once the threshold is hit the lock is what protects the account, so
          // the counter restarts from zero for the next window.
          failedLoginAttempts: shouldLock ? 0 : attempts,
          lockedUntil: shouldLock
            ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000)
            : null,
        },
      });

      if (shouldLock) {
        return res.status(429).json({
          error: `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`,
        });
      }
      return res.status(401).json({ error: "Invalid email or password" });
    }

    if (user.failedLoginAttempts > 0 || user.lockedUntil) {
      await prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null },
      });
    }

    if (!user.emailVerified) {
      const emailSent = await issueAndSendCode(user);
      return res.status(403).json({ needsVerification: true, email: user.email, emailSent });
    }

    const token = issueToken(user.id);
    res.json({ token, user: toPublicUser(user) });
  })
);

router.post(
  "/verify-email",
  asyncHandler(async (req, res) => {
    const parsed = verifySchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const { email, code } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.verificationCode || !user.verificationCodeExpiry) {
      return res.status(400).json({ error: "Invalid or expired code" });
    }
    if (user.verificationCodeExpiry < new Date()) {
      return res.status(400).json({ error: "This code has expired. Request a new one." });
    }
    if (user.verificationCode !== code) {
      return res.status(400).json({ error: "Incorrect code" });
    }

    const updated = await prisma.user.update({
      where: { id: user.id },
      data: { emailVerified: true, verificationCode: null, verificationCodeExpiry: null },
    });

    const token = issueToken(updated.id);
    res.json({ token, user: toPublicUser(updated) });
  })
);

router.post(
  "/resend-code",
  resendLimiter,
  asyncHandler(async (req, res) => {
    const parsed = resendSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
    if (!user || user.emailVerified) {
      return res.json({ ok: true });
    }

    const emailSent = await issueAndSendCode(user);
    if (!emailSent) {
      return res.status(502).json({
        error: "We couldn’t send the email just now. Please try again in a minute.",
      });
    }
    res.json({ ok: true });
  })
);

router.post(
  "/forgot-password",
  forgotLimiter,
  asyncHandler(async (req, res) => {
    const parsed = forgotSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const { email, origin } = parsed.data;

    const user = await prisma.user.findUnique({ where: { email } });

    // Always answer identically so this endpoint cannot be used to discover
    // which email addresses have accounts.
    if (!user || !user.passwordHash) {
      return res.json({ ok: true });
    }

    const token = crypto.randomBytes(32).toString("base64url");
    await prisma.user.update({
      where: { id: user.id },
      data: {
        resetTokenHash: hashToken(token),
        resetTokenExpiry: new Date(Date.now() + RESET_TTL_MINUTES * 60 * 1000),
      },
    });

    const origins = allowedOrigins();
    const base = origin && origins.includes(origin) ? origin : origins[0];
    const link = `${base}/reset-password?token=${encodeURIComponent(token)}`;

    // Awaited for the same reason as verification codes. A failure is logged
    // but not reported, so the response stays identical either way.
    try {
      await sendPasswordResetEmail(user.email, user.name, link);
    } catch (err) {
      console.error("Failed to send password reset email:", err);
    }

    res.json({ ok: true });
  })
);

router.post(
  "/reset-password",
  resetLimiter,
  asyncHandler(async (req, res) => {
    const parsed = resetSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }
    const { token, password } = parsed.data;

    const user = await prisma.user.findFirst({
      where: { resetTokenHash: hashToken(token) },
    });
    if (!user || !user.resetTokenExpiry || user.resetTokenExpiry < new Date()) {
      return res.status(400).json({
        error: "This reset link is invalid or has expired. Request a new one.",
      });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const updated = await prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        resetTokenHash: null,
        resetTokenExpiry: null,
        // Following the emailed link proves control of the address.
        emailVerified: true,
        failedLoginAttempts: 0,
        lockedUntil: null,
      },
    });

    res.json({ token: issueToken(updated.id), user: toPublicUser(updated) });
  })
);

router.post(
  "/google",
  asyncHandler(async (req, res) => {
    const parsed = googleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    let payload;
    try {
      const ticket = await googleClient.verifyIdToken({
        idToken: parsed.data.idToken,
        audience: process.env.GOOGLE_CLIENT_ID,
      });
      payload = ticket.getPayload();
    } catch {
      return res.status(401).json({ error: "Invalid Google credential" });
    }

    const { sub: googleId, email, name } = payload;
    if (!email) {
      return res.status(400).json({ error: "Google account has no email" });
    }

    let user = await prisma.user.findFirst({
      where: { OR: [{ googleId }, { email }] },
    });

    if (user) {
      if (!user.googleId) {
        return res.status(409).json({
          error: "This email already has a password-based account. Log in with your password instead.",
        });
      }
    } else {
      user = await prisma.user.create({
        data: {
          email,
          name: name || email.split("@")[0],
          googleId,
          emailVerified: true,
        },
      });
    }

    const token = issueToken(user.id);
    res.json({ token, user: toPublicUser(user) });
  })
);

// Start a throwaway demo session populated with sample data. The demo user and
// everything it owns is deleted after DEMO_TTL_HOURS; the token expires with it.
router.post(
  "/demo",
  demoLimiter,
  asyncHandler(async (req, res) => {
    const user = await createDemoUser();
    const token = issueToken(user.id, `${DEMO_TTL_HOURS}h`);
    res.status(201).json({ token, user: toPublicUser(user) });
  })
);

router.get(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ user: toPublicUser(user) });
  })
);

// Counts of what the user has stored, for the "Your data" panel in Settings.
router.get(
  "/me/stats",
  requireAuth,
  asyncHandler(async (req, res) => {
    const where = { userId: req.userId };
    const [accounts, transactions, budgets, goals, rules] = await Promise.all([
      prisma.account.count({ where }),
      // A transfer is two rows but one thing the user did.
      prisma.transaction.count({ where: { ...where, transferGroupId: null } }),
      prisma.budget.count({ where }),
      prisma.savingsGoal.count({ where }),
      prisma.categoryRule.count({ where }),
    ]);
    const debts = await prisma.debt.count({ where }).catch((err) => {
      if (isMissingTable(err)) return 0;
      throw err;
    });
    res.json({ accounts, transactions, budgets, goals, debts, rules });
  })
);

// Everything the user has stored, as one JSON download (roadmap 0.4).
// Deliberately leaves out secrets: password hash, Google id, verification
// codes, reset tokens and lockout state.
const money = (value) => (value === null || value === undefined ? null : Number(value));

router.get(
  "/me/export",
  requireAuth,
  asyncHandler(async (req, res) => {
    const where = { userId: req.userId };
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: "User not found" });

    const [accounts, transactions, budgets, goals, rules] = await Promise.all([
      prisma.account.findMany({ where, orderBy: { createdAt: "asc" } }),
      prisma.transaction.findMany({ where, orderBy: { date: "asc" } }),
      prisma.budget.findMany({ where, orderBy: [{ year: "asc" }, { month: "asc" }] }),
      prisma.savingsGoal.findMany({ where, orderBy: { createdAt: "asc" } }),
      prisma.categoryRule.findMany({ where, orderBy: { createdAt: "asc" } }),
    ]);
    const categories = await prisma.category
      .findMany({ where, orderBy: { name: "asc" } })
      .catch((err) => {
        if (isMissingTable(err)) return [];
        throw err;
      });
    const debts = await prisma.debt.findMany({ where, orderBy: { createdAt: "asc" }, include: { payments: { orderBy: { date: "asc" } } } }).catch((err) => {
      if (isMissingTable(err)) return [];
      throw err;
    });

    const payload = {
      format: "kobopath-export",
      version: 1,
      exportedAt: new Date().toISOString(),
      profile: {
        name: user.name,
        email: user.email,
        currency: user.currency,
        createdAt: user.createdAt,
        signIn: { password: Boolean(user.passwordHash), google: Boolean(user.googleId) },
      },
      categories: categories.map((c) => ({
        id: c.id,
        name: c.name,
        kind: c.kind,
        color: c.color,
        archived: c.archived,
      })),
      accounts: accounts.map((a) => ({
        id: a.id,
        name: a.name,
        type: a.type,
        openingBalance: money(a.openingBalance),
        archived: a.archived,
        createdAt: a.createdAt,
      })),
      transactions: transactions.map((t) => ({
        id: t.id,
        date: t.date,
        type: t.type,
        amount: money(t.amount),
        category: t.category,
        description: t.description,
        accountId: t.accountId,
        transferGroupId: t.transferGroupId,
        createdAt: t.createdAt,
      })),
      budgets: budgets.map((b) => ({
        id: b.id,
        category: b.category,
        limitAmount: money(b.limitAmount),
        month: b.month,
        year: b.year,
        createdAt: b.createdAt,
      })),
      goals: goals.map((g) => ({
        id: g.id,
        name: g.name,
        targetAmount: money(g.targetAmount),
        currentAmount: money(g.currentAmount),
        targetDate: g.targetDate,
        createdAt: g.createdAt,
      })),
      debts: debts.map((d) => ({
        id: d.id,
        person: d.person,
        direction: d.direction,
        amount: money(d.amount),
        note: d.note,
        dueDate: d.dueDate,
        createdAt: d.createdAt,
        payments: d.payments.map((p) => ({ amount: money(p.amount), date: p.date })),
      })),
      rules: rules.map((r) => ({
        id: r.id,
        match: r.match,
        category: r.category,
        type: r.type,
        priority: r.priority,
        createdAt: r.createdAt,
      })),
    };

    const day = new Date().toISOString().slice(0, 10);
    res.setHeader("Content-Disposition", `attachment; filename="kobopath-export-${day}.json"`);
    res.json(payload);
  })
);

const updateMeSchema = z.object({
  name: z.string().min(1).max(80).optional(),
  currency: z.enum(SUPPORTED, { message: "Choose a supported currency" }).optional(),
});

router.patch(
  "/me",
  requireAuth,
  asyncHandler(async (req, res) => {
    const parsed = updateMeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0].message });
    }

    const user = await prisma.user.update({
      where: { id: req.userId },
      data: parsed.data,
    });
    res.json({ user: toPublicUser(user) });
  })
);

// Deleting an account needs a reason, the account's email typed out, and
// the password when the account has one, so it can't happen by accident or
// by someone who just picked up an unlocked phone.
export const DELETE_REASONS = ["not_using", "missing_features", "hard_to_use", "privacy", "other_app", "duplicate", "other"];
const deleteSchema = z.object({
  reason: z.enum(DELETE_REASONS),
  details: z.string().trim().max(500).optional(),
  email: z.string().trim().min(1, "Type your email to confirm"),
  password: z.string().optional(),
});

const deleteLimiter = rateLimit({
  keyPrefix: "delete-account",
  windowMs: 15 * 60 * 1000,
  max: 10,
  message: "Too many attempts. Try again in a few minutes.",
});

router.delete(
  "/me",
  requireAuth,
  deleteLimiter,
  asyncHandler(async (req, res) => {
    const parsed = deleteSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: "Choose a reason and type your email to confirm." });
    const { reason, details, email, password } = parsed.data;
    if (reason === "other" && !details) return res.status(400).json({ error: "Tell us a little about why you’re leaving." });

    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user) return res.status(404).json({ error: "Account not found" });
    if (email.toLowerCase() !== user.email.toLowerCase()) {
      return res.status(400).json({ error: "That email doesn’t match this account." });
    }
    if (user.passwordHash && !isDemoEmail(user.email)) {
      if (!password || !(await bcrypt.compare(password, user.passwordHash))) {
        return res.status(400).json({ error: "That password isn’t right." });
      }
    }

    try {
      await prisma.deletionFeedback.create({
        data: {
          reason,
          details: details || null,
          daysActive: Math.max(0, Math.round((Date.now() - new Date(user.createdAt).getTime()) / 86400000)),
        },
      });
    } catch (err) {
      if (!isMissingTable(err)) console.error("Deletion feedback not saved:", err.message);
    }
    await prisma.user.delete({ where: { id: req.userId } });
    res.status(204).end();
  })
);

// Change the password (or add one to a Google sign-in account).
const passwordSchema = z.object({
  current: z.string().optional(),
  next: z.string().min(8, "Use at least 8 characters").max(100),
});

router.post(
  "/me/password",
  requireAuth,
  deleteLimiter,
  asyncHandler(async (req, res) => {
    const parsed = passwordSchema.safeParse(req.body || {});
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    const user = await prisma.user.findUnique({ where: { id: req.userId } });
    if (!user || isDemoEmail(user.email)) return res.status(403).json({ error: "The demo account’s password can’t be changed." });
    if (user.passwordHash) {
      if (!parsed.data.current || !(await bcrypt.compare(parsed.data.current, user.passwordHash))) {
        return res.status(400).json({ error: "Your current password isn’t right." });
      }
    }
    await prisma.user.update({ where: { id: user.id }, data: { passwordHash: await bcrypt.hash(parsed.data.next, 10) } });
    res.json({ ok: true, added: !user.passwordHash });
  })
);

export default router;
