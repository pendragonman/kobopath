import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import * as z from "zod/v4";

// AI helpers for statement import (roadmap 1.7).
//
// Everything here is optional: without ANTHROPIC_API_KEY the app works as
// before and the client hides the AI buttons. The model is configurable with
// AI_MODEL; Claude Haiku 5.5 is the default because import work is simple and
// high-volume.

const DEFAULT_MODEL = "claude-haiku-5-5";

let client = null;

export function aiEnabled() {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

export function aiModel() {
  return process.env.AI_MODEL || DEFAULT_MODEL;
}

function getClient() {
  if (!client) client = new Anthropic({ maxRetries: 2, timeout: 60_000 });
  return client;
}

// Out of API credit: a 402, or a 400 whose message mentions the credit balance.
export function isOutOfCredit(err) {
  return (
    err instanceof Anthropic.PaymentRequiredError ||
    (err instanceof Anthropic.BadRequestError && /credit balance/i.test(err.message || ""))
  );
}

export class AiError extends Error {
  constructor(message, status = 502) {
    super(message);
    this.status = status;
  }
}

// Long digit runs are account numbers, phone numbers or references. Mask them
// before anything leaves the server; categories and column layout don't need
// them.
export const maskDigits = (text) => String(text ?? "").replace(/\d{6,}/g, (run) => "#".repeat(run.length));

async function ask({ system, user, schema, maxTokens = 16000, timeout }) {
  let response;
  try {
    response = await getClient().messages.parse({
      model: aiModel(),
      max_tokens: maxTokens,
      // Low effort: these are classification and layout questions, not puzzles.
      output_config: { effort: "low", format: zodOutputFormat(schema) },
      system,
      messages: [{ role: "user", content: user }],
    }, timeout ? { timeout, maxRetries: 1 } : undefined);
  } catch (err) {
    if (err instanceof Anthropic.AuthenticationError || err instanceof Anthropic.PermissionDeniedError) {
      console.error("AI request rejected: check ANTHROPIC_API_KEY", err.status);
      throw new AiError("The AI assistant isn’t set up correctly. Check the API key on the server.", 503);
    }
    if (isOutOfCredit(err)) {
      console.error("AI request refused: the Anthropic account is out of credit");
      throw new AiError("The AI assistant is out of credit. Top up the Anthropic account to use it again.", 503);
    }
    if (err instanceof Anthropic.RateLimitError) {
      throw new AiError("The AI assistant is busy right now. Try again in a minute.", 429);
    }
    if (err instanceof Anthropic.APIError) {
      console.error("AI request failed:", err.status, err.message);
      throw new AiError("The AI assistant couldn’t answer just now. Try again in a minute.");
    }
    throw err;
  }

  if (response.stop_reason === "refusal") {
    throw new AiError("The AI assistant declined this request.", 422);
  }
  if (response.stop_reason === "max_tokens" || !response.parsed_output) {
    throw new AiError("The AI assistant’s answer was incomplete. Try fewer rows at a time.");
  }
  return response.parsed_output;
}

const CategoriesOut = z.object({
  items: z.array(z.object({ i: z.number().int(), category: z.string() })),
});

// rows: [{ i, description, type, amount }]; categories: [{ name, kind }].
// Returns Map<i, categoryName>, only for names that exist in `categories`.
export async function suggestCategories(rows, categories, fallback) {
  const list = categories
    .map((c) => `- ${c.name} (${c.kind === "BOTH" ? "income or expense" : c.kind.toLowerCase()})`)
    .join("\n");
  const lines = rows
    .map((r) => `${r.i}\t${r.type === "INCOME" ? "IN" : "OUT"}\t${r.amount}\t${maskDigits(r.description).slice(0, 140)}`)
    .join("\n");

  const out = await ask({
    system:
      "You sort bank and mobile-wallet transactions into a person's budgeting categories. " +
      "The statements are mostly Nigerian (GTBank, Access, Zenith, Opay, Kuda, Moniepoint and similar), " +
      "so expect narrations like POS, TRF, NIP, USSD, airtime, data, DSTV, IKEDC/EKEDC, Bolt, Uber and Jumia. " +
      `Use only the category names given. Respect direction: money IN goes to an income or "income or expense" category, money OUT to an expense or "income or expense" category. ` +
      `When a line is too vague to tell, use "${fallback}". Return one item per input line, keeping its number i.`,
    user: `Categories:\n${list}\n\nTransactions (i, direction, amount, narration):\n${lines}`,
    schema: CategoriesOut,
    timeout: rows.length === 1 ? 12_000 : undefined, // one live alert: don't keep the phone waiting
  });

  const byName = new Map(categories.map((c) => [c.name.toLowerCase(), c]));
  const result = new Map();
  for (const item of out.items) {
    const match = byName.get(String(item.category).trim().toLowerCase());
    if (match) result.set(item.i, match.name);
  }
  return result;
}

const column = z.number().int().nullable();
const MappingOut = z.object({
  headerRow: z.number().int(),
  date: column,
  description: column,
  amount: column,
  debit: column,
  credit: column,
  type: column,
  unsigned: z.enum(["EXPENSE", "INCOME"]),
});

// table: the first rows of the file as arrays of cells (already masked and
// trimmed by the caller). Returns 0-based indexes, validated against the
// table's shape.
export async function suggestMapping(table) {
  const text = table.map((cells, r) => `${r}: ${cells.map((c, i) => `[${i}] ${c}`).join(" | ")}`).join("\n");
  const out = await ask({
    system:
      "You read the first rows of a bank statement export and identify its layout. " +
      "Rows are numbered from 0 and cells are shown as [column index] value. Long digit runs are masked with #. " +
      "Find the row that holds the column headings (statements often start with account details), then the column " +
      "indexes for: transaction date, description/narration, and either a single amount column or separate debit " +
      "(money out) and credit (money in) columns. type is a column that says debit/credit or DR/CR, if any. " +
      "Use null for anything that isn't there. If there is a single amount column whose values are never negative " +
      'and no type column, set unsigned to the direction those amounts most likely are, otherwise "EXPENSE". ' +
      "Never pick a running balance column as the amount.",
    user: text,
    schema: MappingOut,
    maxTokens: 4000,
  });

  const width = Math.max(...table.map((r) => r.length));
  const valid = (index) => (Number.isInteger(index) && index >= 0 && index < width ? index : null);
  return {
    headerRow: Number.isInteger(out.headerRow) && out.headerRow >= 0 && out.headerRow < table.length ? out.headerRow : 0,
    date: valid(out.date),
    description: valid(out.description),
    amount: valid(out.amount),
    debit: valid(out.debit),
    credit: valid(out.credit),
    type: valid(out.type),
    unsigned: out.unsigned,
  };
}

const AlertOut = z.object({
  is_transaction: z.boolean(),
  type: z.enum(["EXPENSE", "INCOME"]).nullable(),
  amount: z.number().nullable(),
  description: z.string().nullable(),
  date: z.string().nullable(),
});

// For alerts the rule-based reader (lib/alerts.js) couldn't read. Account
// numbers (8+ digit runs) are masked; amounts have separators so they stay.
export async function readAlertWithAI(text) {
  const masked = String(text).replace(/\d{8,}/g, (run) => "#".repeat(run.length)).slice(0, 4000);
  const out = await ask({
    system:
      "You read one bank or mobile-wallet notification (email or SMS, usually Nigerian) and extract the money movement. " +
      "type is EXPENSE for money out (debit, sent, paid, withdrawal) and INCOME for money in (credit, received, deposit). " +
      "amount is the transaction amount, never the balance. description is the narration or who it was to/from. " +
      "date is YYYY-MM-DD if stated. If it isn't a transaction (OTP, promotion, statement notice), set is_transaction false.",
    user: masked,
    schema: AlertOut,
    maxTokens: 2000,
    timeout: 15_000, // a phone is waiting for the answer
  });
  if (!out.is_transaction || !out.type || !out.amount || out.amount <= 0) return null;
  return { type: out.type, amount: Math.round(out.amount * 100) / 100, description: out.description?.slice(0, 200) || null, date: out.date };
}
