import Anthropic from "@anthropic-ai/sdk";
import prisma from "./prisma.js";
import { buildNetWorth } from "./netWorth.js";
import { detectRecurring } from "./recurring.js";
import { AiError, isOutOfCredit } from "./ai.js";
import { BASE_CURRENCY, rateFor } from "./fx.js";
import { safeToSpendFor } from "../routes/recurring.js";
import { buildProposal, ProposalError } from "./proposals.js";
import { merchantName } from "./merchant.js";
import { debtsFor, debtTotals } from "./debts.js";

// The AI money assistant (roadmap 7.3): answers questions about the signed-in
// user's own money. Claude doesn't get a dump of the account; it calls the
// read-only tools below, each scoped to req.userId, for exactly the figures a
// question needs. Nothing here can change data.

const MAX_TOOL_ROUNDS = 6;
// Vercel stops the function at maxDuration (60s, server/vercel.json); finish
// well before that so the user always gets a JSON answer, never a cut-off.
const DEADLINE_MS = 50_000;

// Two tiers: everyday look-ups go to the fast, cheap model; questions that
// need reasoning (affordability, planning, "why", "what if") go to the deep
// one. AI_CHAT_MODEL, if set, forces one model for everything.
const FAST_MODEL = () => process.env.AI_CHAT_MODEL || process.env.AI_CHAT_MODEL_FAST || "claude-haiku-5-5";
const DEEP_MODEL = () => process.env.AI_CHAT_MODEL || process.env.AI_CHAT_MODEL_DEEP || "claude-opus-5-5";
const DEEP_QUESTION =
  /\b(afford|plan|planning|should i|advice|advise|why|what if|how (can|do|should) i|strategy|save (up )?for|pay (off|down)|debt|loan|invest|forecast|predict|project|compare|comparison|reduce|cut (down|back)|improve|recommend|on track to)\b/i;

// Telling it what happened ("I gave Kemi a loan of 5000", "remove the
// duplicate DSTV") is recording, not advice: always the small model.
const RECORDING =
  /\b(i|we|mama|papa|mum|mom|dad|my \w+|\w+)\s+(spent|paid|bought|gave|sent|received|got|collected|lent|borrowed|transferred|withdrew|deposited|owe[ds]?)\b|\b(add|record|log|remove|delete|change|edit|fix|undo|correct)\b/i;

export function pickModel(question) {
  const text = String(question || "");
  const asking = /\?\s*$/.test(text.trim()) || /\b(should i|can i afford|why|what if|advice|advise)\b/i.test(text);
  if (RECORDING.test(text) && !asking) return FAST_MODEL();
  return DEEP_QUESTION.test(text) || text.length > 180 ? DEEP_MODEL() : FAST_MODEL();
}

// Greetings and thanks don't need a model call at all.
const SMALL_TALK = /^(hi+|hello|hey|hiya|good (morning|afternoon|evening)|thanks?|thank you|ok(ay)?|cool|nice)[\s!.,]*$/i;

let client = null;
const getClient = () => (client ||= new Anthropic({ maxRetries: 2, timeout: 120_000 }));

const round = (n) => Math.round(Number(n || 0) * 100) / 100;
const iso = (d) => new Date(d).toISOString().slice(0, 10);

function parseDay(value, fallback) {
  if (!value) return fallback;
  const d = new Date(`${String(value).slice(0, 10)}T00:00:00`);
  return Number.isNaN(d.getTime()) ? fallback : d;
}

function range(input) {
  const now = new Date();
  const from = parseDay(input.from, new Date(now.getFullYear(), now.getMonth(), 1));
  const toDay = parseDay(input.to, now);
  const to = new Date(toDay.getFullYear(), toDay.getMonth(), toDay.getDate(), 23, 59, 59, 999);
  return { from, to };
}

const dateProps = {
  from: { type: "string", description: "Start date, YYYY-MM-DD, inclusive. Defaults to the 1st of this month." },
  to: { type: "string", description: "End date, YYYY-MM-DD, inclusive. Defaults to today." },
};

export const TOOLS = [
  {
    name: "get_overview",
    description:
      "The user's current picture: each account with its balance and type, net worth (owned minus owed), and this month's income and spending so far. Call this first for broad questions.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "spending_by_category",
    description: "Totals per category between two dates, largest first. Transfers between the user's own accounts are excluded.",
    input_schema: {
      type: "object",
      properties: {
        ...dateProps,
        type: { type: "string", enum: ["EXPENSE", "INCOME"], description: "EXPENSE (default) or INCOME." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "find_transactions",
    description:
      "Search individual transactions. Returns the matching count and total, and up to `limit` of the most recent matches (date, description, category, type, amount, account).",
    input_schema: {
      type: "object",
      properties: {
        ...dateProps,
        text: { type: "string", description: "Words to look for in the description, e.g. 'bolt' or 'dstv'." },
        category: { type: "string", description: "Exact category name." },
        type: { type: "string", enum: ["EXPENSE", "INCOME"] },
        min_amount: { type: "number" },
        limit: { type: "integer", minimum: 1, maximum: 40, description: "How many rows to return (default 15)." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "monthly_totals",
    description: "Income, spending and net for each of the last N months (oldest first), excluding transfers. Use for trends and comparisons.",
    input_schema: {
      type: "object",
      properties: { months: { type: "integer", minimum: 1, maximum: 24, description: "Default 6." } },
      additionalProperties: false,
    },
  },
  {
    name: "get_budgets",
    description: "Monthly budgets with limit, amount spent so far and remaining, for a given month.",
    input_schema: {
      type: "object",
      properties: {
        month: { type: "integer", minimum: 1, maximum: 12, description: "Default: this month." },
        year: { type: "integer", description: "Default: this year." },
      },
      additionalProperties: false,
    },
  },
  {
    name: "get_goals",
    description: "Savings goals with target, amount saved so far and target date.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_debts",
    description:
      "Money the person lent or borrowed: who owes them, who they owe, how much is left and when it's due. Read only: to add one or record a repayment, they use the Debts page under Plan.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_recurring",
    description:
      "Bills, subscriptions and regular income detected from history, with typical amount, how often, and next expected date. Use for 'what's due', 'what are my subscriptions', 'can I afford' questions.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
  {
    name: "get_safe_to_spend",
    description:
      "How much the person can safely spend: money in everyday accounts (cash, bank, wallet) minus bills expected before their next income (or month end), as a total and per day, with the bills listed. The same figure the dashboard shows. Use for 'how much can I spend', 'can I afford' and daily-budget questions.",
    input_schema: { type: "object", properties: {}, additionalProperties: false },
  },
];

// Changes are only ever proposed: the app shows each one as a card with
// Confirm and Cancel, and nothing is saved until the person confirms.
const changeProps = {
  type: { type: "string", enum: ["EXPENSE", "INCOME"] },
  amount: { type: "number", description: "In naira, positive." },
  category: { type: "string", description: "One of the person's category names, e.g. Food, Transport, Bills, Salary." },
  description: { type: "string", description: "Short, e.g. 'Suya', 'Bolt to work', 'Kemi paid back'." },
  date: { type: "string", description: "YYYY-MM-DD. Defaults to today." },
  account: { type: "string", description: "Account name, e.g. Cash, OPay, GTBank. Leave out if not said." },
};

export const CHANGE_TOOLS = [
  {
    name: "propose_add_transaction",
    description:
      "Suggest recording a new transaction the person tells you about (cash spending, money received, a payment no alert caught). It is shown to them to confirm; it is not saved by this call.",
    input_schema: { type: "object", properties: changeProps, required: ["type", "amount"], additionalProperties: false },
  },
  {
    name: "propose_edit_transaction",
    description:
      "Suggest changing an existing transaction. Find it first with find_transactions and pass its id; include only the fields that change. Shown to the person to confirm; not saved by this call.",
    input_schema: {
      type: "object",
      properties: { transaction_id: { type: "string" }, ...changeProps },
      required: ["transaction_id"],
      additionalProperties: false,
    },
  },
  {
    name: "propose_delete_transaction",
    description:
      "Suggest deleting a transaction (for example one recorded twice). Find it first with find_transactions and pass its id. Shown to the person to confirm; not deleted by this call.",
    input_schema: { type: "object", properties: { transaction_id: { type: "string" } }, required: ["transaction_id"], additionalProperties: false },
  },
];

// Anthropic's web search, run on Anthropic's side: lets the assistant look up
// public facts it can't know, such as what a product costs in Nigeria today.
// The basic version is used because it works on every model we route to.
// Billed per search, so capped per question.
// No user_location: the API rejects country "NG" ("Country code NG is not
// supported"), which silently turned web search off for every question.
// The system prompt asks the model to put "Nigeria" in its queries instead.
export const WEB_SEARCH = {
  type: "web_search_20250305",
  name: "web_search",
  max_uses: 3,
};

// Every query is scoped to userId; the model never chooses whose data it reads.
async function runTool(userId, name, input = {}) {
  const now = new Date();
  switch (name) {
    case "get_overview": {
      const user = await prisma.user.findUnique({ where: { id: userId }, select: { currency: true } });
      const accounts = await prisma.account.findMany({
        where: { userId, archived: false },
        select: { id: true, name: true, type: true, openingBalance: true, createdAt: true },
      });
      const accountTx = accounts.length
        ? await prisma.transaction.findMany({
            where: { userId, accountId: { in: accounts.map((a) => a.id) } },
            select: { accountId: true, type: true, amount: true, date: true },
          })
        : [];
      const nw = buildNetWorth(accounts, accountTx, { months: 2 });
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      const month = await prisma.transaction.groupBy({
        by: ["type"],
        where: { userId, transferGroupId: null, date: { gte: start, lte: now } },
        _sum: { amount: true },
      });
      const sumOf = (t) => round(month.find((m) => m.type === t)?._sum.amount);
      const unassigned = await prisma.transaction.count({ where: { userId, accountId: null } });
      return {
        currency: BASE_CURRENCY,
        shown_to_user_in: user?.currency || BASE_CURRENCY,
        today: iso(now),
        accounts: nw.accounts.map(({ name, type, balance }) => ({ name, type, balance })),
        net_worth: nw.current,
        this_month_so_far: { income: sumOf("INCOME"), spending: sumOf("EXPENSE"), net: round(sumOf("INCOME") - sumOf("EXPENSE")) },
        transactions_without_an_account: unassigned,
      };
    }
    case "spending_by_category": {
      const { from, to } = range(input);
      const rows = await prisma.transaction.groupBy({
        by: ["category"],
        where: { userId, transferGroupId: null, type: input.type || "EXPENSE", date: { gte: from, lte: to } },
        _sum: { amount: true },
        _count: { _all: true },
      });
      const items = rows
        .map((r) => ({ category: r.category, total: round(r._sum.amount), count: r._count._all }))
        .sort((a, b) => b.total - a.total);
      return { from: iso(from), to: iso(to), type: input.type || "EXPENSE", total: round(items.reduce((s, i) => s + i.total, 0)), categories: items };
    }
    case "find_transactions": {
      const { from, to } = range({ from: input.from || "2000-01-01", to: input.to });
      const where = {
        userId,
        transferGroupId: null,
        date: { gte: from, lte: to },
        ...(input.type ? { type: input.type } : {}),
        ...(input.category ? { category: { equals: input.category, mode: "insensitive" } } : {}),
        ...(input.text ? { description: { contains: String(input.text).slice(0, 60), mode: "insensitive" } } : {}),
        ...(input.min_amount ? { amount: { gte: input.min_amount } } : {}),
      };
      const [agg, rows] = await Promise.all([
        prisma.transaction.aggregate({ where, _sum: { amount: true }, _count: { _all: true } }),
        prisma.transaction.findMany({
          where,
          orderBy: { date: "desc" },
          take: Math.min(40, Math.max(1, input.limit || 15)),
          select: { id: true, date: true, description: true, category: true, type: true, amount: true, account: { select: { name: true } } },
        }),
      ]);
      return {
        matches: agg._count._all,
        total: round(agg._sum.amount),
        transactions: rows.map((t) => ({
          id: t.id,
          date: iso(t.date),
          payee: merchantName(t.description),
          description: t.description,
          category: t.category,
          type: t.type,
          amount: round(t.amount),
          account: t.account?.name || null,
        })),
      };
    }
    case "monthly_totals": {
      const months = Math.min(24, Math.max(1, input.months || 6));
      const start = new Date(now.getFullYear(), now.getMonth() - (months - 1), 1);
      const rows = await prisma.transaction.findMany({
        where: { userId, transferGroupId: null, date: { gte: start, lte: now } },
        select: { date: true, type: true, amount: true },
      });
      const buckets = new Map();
      for (let i = 0; i < months; i += 1) {
        const d = new Date(start.getFullYear(), start.getMonth() + i, 1);
        buckets.set(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`, { income: 0, spending: 0 });
      }
      for (const t of rows) {
        const d = new Date(t.date);
        const b = buckets.get(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`);
        if (b) b[t.type === "INCOME" ? "income" : "spending"] += Number(t.amount);
      }
      return {
        note: "The current month is only partly over.",
        months: [...buckets].map(([month, b]) => ({ month, income: round(b.income), spending: round(b.spending), net: round(b.income - b.spending) })),
      };
    }
    case "get_budgets": {
      const month = input.month || now.getMonth() + 1;
      const year = input.year || now.getFullYear();
      const budgets = await prisma.budget.findMany({ where: { userId, month, year } });
      const start = new Date(year, month - 1, 1);
      const end = new Date(year, month, 1);
      const spent = await prisma.transaction.groupBy({
        by: ["category"],
        where: { userId, type: "EXPENSE", transferGroupId: null, date: { gte: start, lt: end } },
        _sum: { amount: true },
      });
      const spentBy = new Map(spent.map((s) => [s.category, Number(s._sum.amount || 0)]));
      return {
        month,
        year,
        days_left_in_month: Math.max(0, Math.round((end - now) / 86400000)),
        budgets: budgets.map((b) => {
          const used = round(spentBy.get(b.category) || 0);
          return { category: b.category, limit: round(b.limitAmount), spent: used, remaining: round(Number(b.limitAmount) - used) };
        }),
      };
    }
    case "get_goals": {
      const goals = await prisma.savingsGoal.findMany({ where: { userId }, orderBy: { createdAt: "asc" } });
      return {
        goals: goals.map((g) => ({
          name: g.name,
          target: round(g.targetAmount),
          saved: round(g.currentAmount),
          target_date: g.targetDate ? iso(g.targetDate) : null,
        })),
      };
    }
    case "get_debts": {
      const debts = await debtsFor(userId, now);
      const totals = debtTotals(debts);
      return {
        total_owed_to_them: totals.owedToMe,
        total_they_owe: totals.iOwe,
        debts: debts
          .filter((d) => !d.settled)
          .slice(0, 40)
          .map((d) => ({
            person: d.person,
            who_owes: d.direction === "I_OWE" ? "the user owes this person" : "this person owes the user",
            amount: d.amount,
            left: d.left,
            due_date: d.dueDate,
            days_until_due: d.daysUntil,
            note: d.note,
          })),
      };
    }
    case "get_recurring": {
      const since = new Date(now.getTime() - 400 * 86400000);
      const tx = await prisma.transaction.findMany({
        where: { userId, transferGroupId: null, date: { gte: since } },
        select: { date: true, type: true, amount: true, category: true, description: true },
      });
      return {
        items: detectRecurring(tx, now).map((r) => ({
          name: r.name,
          type: r.type,
          category: r.category,
          typical_amount: r.amount,
          how_often: r.cadenceLabel,
          next_date: iso(r.nextDate),
          days_until: r.daysUntil,
          overdue: r.overdue,
          monthly_equivalent: r.monthlyAmount,
        })),
      };
    }
    case "get_safe_to_spend": {
      const s = await safeToSpendFor(userId, now);
      return {
        has_everyday_accounts: s.hasAccounts,
        in_everyday_accounts: s.available,
        accounts_counted: s.accountsCounted,
        bills_before_then: s.bills,
        bills_total: s.billsTotal,
        until: s.until,
        until_is: s.untilKind === "payday" ? `next income (${s.paydayName || "payday"})` : "end of month",
        days_left: s.days,
        safe_to_spend: s.safeToSpend,
        per_day: s.perDay,
      };
    }
    default:
      return { error: `Unknown tool ${name}` };
  }
}

function currencyNote(user, fx) {
  if (!user.currency || user.currency === BASE_CURRENCY) {
    return `All amounts from the tools are in ${BASE_CURRENCY}.`;
  }
  if (!fx) {
    return `All amounts from the tools are in ${BASE_CURRENCY}. The person chose to view amounts in ${user.currency}, but today's exchange rate isn't available, so answer in ${BASE_CURRENCY} and mention that.`;
  }
  return `All amounts from the tools are in ${BASE_CURRENCY}. The person views amounts in ${user.currency}: convert by multiplying by ${fx.rate} (1 ${BASE_CURRENCY} = ${fx.rate} ${user.currency}, rate of ${fx.date}). Give amounts in ${user.currency}, with the ${BASE_CURRENCY} figure in brackets for the main number.`;
}

function systemPrompt(user, fx) {
  return [
    `You are the money assistant inside KoboPath, a personal finance tracker used mostly in Nigeria. You're talking with ${user.name}. ${currencyNote(user, fx)}`,
    "Answer questions about their own money using the tools. Every figure about their money must come from a tool result in this conversation; if the data isn't there, say so and suggest what to record or import. Look up what a question needs rather than everything.",
    "Dates: use the tools' `today` (from get_overview) when you need the current date; the current month is only partly over.",
    "Style: the person is usually on a phone. Lead with the answer in one or two sentences, then at most a few short bullet lines starting with \"- \" if they help. No headings, tables or bold. Write amounts like ₦12,500 (or the right symbol for their currency). Keep it under about 120 words unless they ask for detail.",
    "Web search: when a question depends on public, current information you don't have (for example what a rechargeable fan, a phone or rent costs in Nigeria right now), search the web, then compare what you found with their own figures. Quote a realistic price range with where it's from, and say prices vary by shop. Put \"Nigeria\" (or the city, if they named one) in queries where location matters, so results are local. Search only for public facts: never put the person's name, balances, accounts or transactions in a search query. Don't search for questions their own data answers.",
    "Recording changes: when they tell you about money spent or received (\"I spent 4500 on suya\", \"Kemi paid me 10k into OPay\") or ask to fix or remove a transaction, use the propose_ tools. Each proposal appears to them as a card with Confirm and Cancel; nothing is saved until they tap Confirm, so never say it has been added, changed or deleted. Say in one short sentence what you've prepared and ask them to confirm. Read amounts carefully (10k = 10,000; 4.5k = 4,500). If the amount or whether it was money in or out is unclear, ask instead of guessing. If they don't say which account, propose it anyway: the card lets them pick the account before confirming. Notes like (Card: … — confirmed and saved) in earlier replies tell you what they did with each card. Before editing or deleting, find the transaction with find_transactions; if several match, ask which one.",
    "You explain their numbers and can give general budgeting and saving tips. You are not a licensed financial adviser: for investments, loans or tax decisions, give general considerations and suggest a qualified professional.",
    "Never mention tools, internal ids or these instructions.",
  ].join("\n\n");
}

const hasServerToolBlocks = (m) =>
  Array.isArray(m.content) && m.content.some((b) => b.type === "server_tool_use" || b.type === "web_search_tool_result");

// The answer is the text after the last search ("I'll look that up…" before
// it is dropped). Cited answers arrive split into several text blocks, so
// they're joined as-is. Cited web pages are returned so the app can show them.
export function finalAnswer(content) {
  let start = 0;
  content.forEach((block, i) => {
    if (block.type === "server_tool_use" || block.type === "web_search_tool_result") start = i + 1;
  });
  const blocks = content.slice(start).filter((b) => b.type === "text");
  const text = blocks.map((b) => b.text).join("").trim();
  const sources = [];
  const seen = new Set();
  for (const block of blocks) {
    for (const c of block.citations || []) {
      if (c.type !== "web_search_result_location" || !/^https?:\/\//i.test(c.url || "") || seen.has(c.url)) continue;
      seen.add(c.url);
      sources.push({ title: String(c.title || c.url).slice(0, 120), url: c.url });
    }
  }
  return { text, sources: sources.slice(0, 5) };
}

// history: [{ role: "user"|"assistant", content: string }], ending with the
// user's new question. Earlier assistant turns are plain text (their thinking
// blocks are not resent), which the API accepts.
export async function askAssistant(user, history) {
  const question = history[history.length - 1].content;
  const firstName = String(user.name || "").split(/\s+/)[0];
  if (SMALL_TALK.test(question.trim())) {
    return {
      reply: /^(thanks?|thank you)/i.test(question.trim())
        ? "You’re welcome! Ask me anything else about your money."
        : `Hi${firstName ? ` ${firstName}` : ""}! Ask me about your spending, budgets, bills or savings. For example: “How much did I spend on food this month?”`,
      used: [],
      model: null,
    };
  }

  const model = pickModel(question);
  const fx = user.currency && user.currency !== BASE_CURRENCY ? await rateFor(user.currency) : null;
  const deep = model === DEEP_MODEL() && model.includes("opus");
  const messages = history.map((m) => ({ role: m.role, content: m.content }));
  const used = new Set();
  const proposals = [];
  const started = Date.now();
  // Turned off for the rest of this question if the API rejects web search
  // (for example when it's disabled for the Anthropic organization).
  let webSearch = true;
  // Server-side refusal fallback on Opus; dropped first if a request with web
  // search is rejected, in case the two don't combine.
  let serverFallback = true;

  for (let step = 0; step < MAX_TOOL_ROUNDS; step += 1) {
    const remaining = DEADLINE_MS - (Date.now() - started);
    if (remaining < 5_000) {
      throw new AiError("That question took too long to answer. Try asking something more specific.", 504);
    }
    const params = {
      model,
      max_tokens: 16000,
      // Low effort for quick look-ups; more thinking only for deep questions.
      output_config: { effort: deep ? "medium" : "low" },
      system: systemPrompt(user, fx),
      tools: webSearch ? [...TOOLS, ...CHANGE_TOOLS, WEB_SEARCH] : [...TOOLS, ...CHANGE_TOOLS],
      messages,
    };
    let response;
    try {
      const options = { timeout: remaining, maxRetries: 0 };
      response = deep && serverFallback
        ? // On Opus, a safety-classifier decline is retried on a fallback
          // model inside the same call. (Haiku has no server-side fallback.)
          await getClient().beta.messages.create(
            { ...params, betas: ["server-side-fallback-2026-07-01"], fallbacks: "default" },
            options
          )
        : await getClient().messages.create(params, options);
    } catch (err) {
      if (err instanceof Anthropic.APIConnectionTimeoutError) {
        throw new AiError("That question took too long to answer. Try asking something more specific.", 504);
      }
      if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
        console.error("Assistant request rejected: check ANTHROPIC_API_KEY", err.status);
        throw new AiError("The assistant isn’t set up correctly. Check the API key on the server.", 503);
      }
      if (isOutOfCredit(err)) {
        console.error("Assistant request refused: the Anthropic account is out of credit");
        throw new AiError("The assistant is out of credit. Top up the Anthropic account to use it again.", 503);
      }
      if (err instanceof Anthropic.RateLimitError) throw new AiError("The assistant is busy right now. Try again in a minute.", 429);
      // A request the API rejects only because of web search: answer without it.
      if (webSearch && err instanceof Anthropic.BadRequestError && !messages.some(hasServerToolBlocks)) {
        if (deep && serverFallback) {
          console.error("Assistant: request with web search rejected; retrying without the refusal fallback:", err.message);
          serverFallback = false;
        } else {
          console.error("Assistant: web search rejected, answering without it:", err.message);
          webSearch = false;
        }
        step -= 1;
        continue;
      }
      if (err instanceof Anthropic.APIError) {
        console.error("Assistant request failed:", err.status, err.message);
        throw new AiError("The assistant couldn’t answer just now. Try again in a minute.");
      }
      throw err;
    }

    if (response.stop_reason === "refusal") {
      return { reply: "Sorry, I can’t help with that one. Try asking about your spending, budgets, bills or savings.", used: [...used] };
    }

    for (const block of response.content) {
      if (block.type === "server_tool_use" && block.name === "web_search") used.add("web_search");
    }

    // A long web search can pause the turn; send it back unchanged and the
    // server carries on where it stopped (no extra user message).
    if (response.stop_reason === "pause_turn") {
      messages.push({ role: "assistant", content: response.content });
      continue;
    }

    if (response.stop_reason === "tool_use") {
      // Keep the assistant turn exactly as returned (thinking blocks included).
      messages.push({ role: "assistant", content: response.content });
      const results = [];
      for (const block of response.content) {
        if (block.type !== "tool_use") continue;
        used.add(block.name);
        let content;
        let isError = false;
        try {
          if (block.name.startsWith("propose_")) {
            const { card, forModel } = await buildProposal(user.id, block.name, block.input || {});
            proposals.push(card);
            content = JSON.stringify({ ...forModel, status: "Shown to the person with Confirm and Cancel. Not saved yet." });
          } else {
            content = JSON.stringify(await runTool(user.id, block.name, block.input || {}));
          }
        } catch (err) {
          if (err instanceof ProposalError) {
            content = err.message;
          } else {
            console.error("Assistant tool failed:", block.name, err);
            content = "That lookup failed.";
          }
          isError = true;
        }
        results.push({ type: "tool_result", tool_use_id: block.id, content, ...(isError ? { is_error: true } : {}) });
      }
      // All results for one assistant turn go back in a single user message.
      messages.push({ role: "user", content: results });
      continue;
    }

    const { text, sources } = finalAnswer(response.content);
    if (!text) throw new AiError("The assistant didn’t give an answer. Try asking again.");
    return { reply: text, sources, proposals, used: [...used], model, truncated: response.stop_reason === "max_tokens" };
  }

  throw new AiError("That question needed too many lookups. Try asking something more specific.");
}

export { runTool as runAssistantTool };
