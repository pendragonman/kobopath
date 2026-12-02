import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import prisma from "./prisma.js";
import { DEFAULT_CATEGORIES, ensureCategories, isMissingTable } from "./categories.js";

// Changes the money assistant suggests (add, edit or delete a transaction).
// The assistant never writes anything itself: it builds a proposal, the app
// shows it as a card, and only the person's Confirm (POST /api/ai/confirm)
// applies it. Proposals are signed so they can't be altered on the way, are
// tied to the user, and expire after 30 minutes.

const EXPIRES = "30m";
const round = (n) => Math.round(Number(n) * 100) / 100;
const iso = (d) => new Date(d).toISOString().slice(0, 10);

export class ProposalError extends Error {}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function parseDay(value) {
  if (!value) return todayIso();
  const day = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(new Date(`${day}T12:00:00`).getTime())) {
    throw new ProposalError("The date must be written as YYYY-MM-DD.");
  }
  return day;
}

async function categoriesFor(userId) {
  try {
    await ensureCategories(userId);
    return await prisma.category.findMany({ where: { userId, archived: false }, select: { name: true, kind: true } });
  } catch (err) {
    if (!isMissingTable(err)) throw err;
    return DEFAULT_CATEGORIES;
  }
}

// The user's own category with this name (any case), or "Other".
async function pickCategory(userId, wanted, type) {
  const list = await categoriesFor(userId);
  const fits = list.filter((c) => c.kind === "BOTH" || c.kind === type);
  const match = fits.find((c) => c.name.toLowerCase() === String(wanted || "").trim().toLowerCase());
  return { category: match ? match.name : "Other", known: Boolean(match), options: fits.map((c) => c.name) };
}

async function pickAccount(userId, wanted) {
  if (!wanted) return null;
  const accounts = await prisma.account.findMany({ where: { userId, archived: false }, select: { id: true, name: true } });
  const key = String(wanted).trim().toLowerCase();
  const match =
    accounts.find((a) => a.name.toLowerCase() === key) || accounts.find((a) => a.name.toLowerCase().includes(key) || key.includes(a.name.toLowerCase()));
  if (!match) {
    throw new ProposalError(
      `There's no account called "${wanted}". Their accounts are: ${accounts.map((a) => a.name).join(", ") || "none yet"}.`
    );
  }
  return match;
}

const view = (t) => ({
  type: t.type,
  amount: round(t.amount),
  category: t.category,
  description: t.description || null,
  date: typeof t.date === "string" ? t.date : iso(t.date),
  account: t.account?.name ?? t.accountName ?? null,
});

async function ownTransaction(userId, id) {
  const t = id
    ? await prisma.transaction.findFirst({ where: { id: String(id), userId }, include: { account: { select: { id: true, name: true } } } })
    : null;
  if (!t) throw new ProposalError("That transaction wasn't found. Look it up with find_transactions first and use its id.");
  if (t.transferGroupId) throw new ProposalError("That's part of a transfer between their own accounts; it can only be changed on the Transactions page.");
  return t;
}

function sign(userId, payload) {
  return jwt.sign({ scope: "proposal", userId, jti: crypto.randomUUID(), p: payload }, process.env.JWT_SECRET, { expiresIn: EXPIRES });
}

// Builds a proposal from the assistant's tool input. Returns { card, forModel }.
export async function buildProposal(userId, tool, input = {}) {
  if (tool === "propose_add_transaction") {
    const type = input.type === "INCOME" ? "INCOME" : "EXPENSE";
    const amount = round(input.amount);
    if (!(amount > 0) || amount > 1e12) throw new ProposalError("The amount must be a positive number.");
    const { category, known, options } = await pickCategory(userId, input.category, type);
    const account = await pickAccount(userId, input.account);
    const after = {
      type,
      amount,
      category,
      description: String(input.description || "").trim().slice(0, 200) || null,
      date: parseDay(input.date),
      account: account?.name || null,
    };
    const token = sign(userId, { action: "add", after, accountId: account?.id || null });
    return {
      card: { token, action: "add", after },
      forModel: { shown_for_confirmation: after, ...(known ? {} : { note: `Category set to "Other"; their categories are: ${options.join(", ")}` }) },
    };
  }

  if (tool === "propose_edit_transaction") {
    const existing = await ownTransaction(userId, input.transaction_id);
    const before = view(existing);
    const after = { ...before };
    if (input.type === "INCOME" || input.type === "EXPENSE") after.type = input.type;
    if (input.amount !== undefined) {
      after.amount = round(input.amount);
      if (!(after.amount > 0)) throw new ProposalError("The amount must be a positive number.");
    }
    if (input.description !== undefined) after.description = String(input.description).trim().slice(0, 200) || null;
    if (input.date !== undefined) after.date = parseDay(input.date);
    if (input.category !== undefined || after.type !== before.type) {
      after.category = (await pickCategory(userId, input.category ?? before.category, after.type)).category;
    }
    let accountId = existing.accountId;
    if (input.account !== undefined) {
      const account = await pickAccount(userId, input.account);
      accountId = account?.id || null;
      after.account = account?.name || null;
    }
    if (JSON.stringify(before) === JSON.stringify(after)) throw new ProposalError("Nothing would change.");
    const token = sign(userId, { action: "edit", id: existing.id, after, accountId });
    return { card: { token, action: "edit", before, after }, forModel: { shown_for_confirmation: { before, after } } };
  }

  if (tool === "propose_delete_transaction") {
    const existing = await ownTransaction(userId, input.transaction_id);
    const before = view(existing);
    const token = sign(userId, { action: "delete", id: existing.id });
    return { card: { token, action: "delete", before }, forModel: { shown_for_confirmation: { delete: before } } };
  }

  throw new ProposalError("Unknown change.");
}

// One proposal, one change: a Confirm sent twice is applied once (per server instance).
const used = new Map();

// options.accountId: the account the person picked on the card (null for
// none), replacing the one the assistant suggested. Checked like any other.
export async function applyProposal(userId, token, options = {}) {
  let claims;
  try {
    claims = jwt.verify(String(token || ""), process.env.JWT_SECRET);
  } catch {
    throw new ProposalError("This suggestion has expired. Ask the assistant again.");
  }
  if (claims.scope !== "proposal" || claims.userId !== userId) throw new ProposalError("This suggestion isn't for your account.");
  const now = Date.now();
  for (const [id, at] of used) if (now - at > 60 * 60 * 1000) used.delete(id);
  if (used.has(claims.jti)) throw new ProposalError("That change was already made.");
  used.set(claims.jti, now);

  const { action, after, id } = claims.p;
  const accountId = options.accountId !== undefined && action !== "delete" ? options.accountId || null : claims.p.accountId;
  if (accountId) {
    const owns = await prisma.account.findFirst({ where: { id: accountId, userId }, select: { id: true } });
    if (!owns) throw new ProposalError("That account no longer exists.");
  }
  const data = after && {
    type: after.type,
    amount: after.amount,
    category: after.category,
    description: after.description,
    date: new Date(`${after.date}T12:00:00`),
    accountId: accountId || null,
  };

  if (action === "add") {
    const t = await prisma.transaction.create({ data: { userId, ...data } });
    return { action, id: t.id };
  }
  const existing = await prisma.transaction.findFirst({ where: { id, userId } });
  if (!existing || existing.transferGroupId) throw new ProposalError("That transaction no longer exists.");
  if (action === "edit") {
    await prisma.transaction.update({ where: { id }, data });
    return { action, id };
  }
  if (action === "delete") {
    await prisma.transaction.delete({ where: { id } });
    return { action, id };
  }
  throw new ProposalError("Unknown change.");
}
