// Reads Nigerian bank and wallet alerts (email or SMS text) into a
// transaction: { type, amount, description, date }.
//
// Formats vary by bank, so this looks for labelled fields first ("Amount:",
// "Description:", "Txn Type: Debit", "Amt: NGN5,000.00", "Des: ..."), then
// falls back to looser patterns. Anything it can't read confidently can be
// passed to the AI reader (lib/ai.js) by the caller.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

// The labels that start a new field, used to know where a value ends.
const LABELS =
  "amount|amt|txn amount|transaction amount|description|desc|des|narration|narrative|remarks?|details|" +
  "date|time|txn date|transaction date|value date|balance|bal|avail(?:able)? bal(?:ance)?|cleared bal(?:ance)?|" +
  "acct|account|account number|a\\/c|reference|ref|txn type|transaction type|type|location|branch|currency|channel|sender|receiver|beneficiary";

export function htmlToText(html) {
  return String(html || "")
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    // Two cells side by side in a row are "Label | Value": join with a colon.
    .replace(/<\/t[dh]>\s*<t[dh][^>]*>/gi, ": ")
    .replace(/<\/t[dh]>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&#8358;|&#x20a6;/gi, "₦")
    .replace(/&[a-z]+;/gi, " ");
}

const clean = (text) =>
  String(text || "")
    .replace(/\r/g, "")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*/g, "\n")
    .trim();

function money(raw) {
  const value = Number(String(raw).replace(/,/g, ""));
  return Number.isFinite(value) && value > 0 ? Math.round(value * 100) / 100 : null;
}

const pad = (n) => String(n).padStart(2, "0");
function validDate(y, m, d, hh = 12, mm = 0) {
  if (!y || !m || !d || m > 12 || d > 31) return null;
  const date = new Date(y, m - 1, d, hh, mm);
  return date.getMonth() === m - 1 ? date : null;
}

// "28-Nov-2026 14:03", "28/11/2026", "2026-11-28", "Nov 28, 2026", "28 November 2026"
export function parseAlertDate(raw) {
  // "26th Nov 2026" → "26 Nov 2026"
  const v = String(raw || "").trim().replace(/(\d{1,2})(st|nd|rd|th)\b/gi, "$1");
  let m = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/.exec(v);
  if (m) return validDate(+m[1], +m[2], +m[3], +(m[4] || 12), +(m[5] || 0));
  m = /(\d{1,2})[-/. ]([A-Za-z]{3,9})[-/., ]+(\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(v);
  if (m && MONTHS[m[2].slice(0, 3).toLowerCase()]) {
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return validDate(y, MONTHS[m[2].slice(0, 3).toLowerCase()], +m[1], +(m[4] || 12), +(m[5] || 0));
  }
  m = /([A-Za-z]{3,9})[ -](\d{1,2}),?[ -](\d{4})/.exec(v);
  if (m && MONTHS[m[1].slice(0, 3).toLowerCase()]) return validDate(+m[3], MONTHS[m[1].slice(0, 3).toLowerCase()], +m[2]);
  m = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})(?:[ ,]+(\d{1,2}):(\d{2}))?/.exec(v);
  if (m) {
    // Day first, as Nigerian banks write dates.
    const y = m[3].length === 2 ? 2000 + +m[3] : +m[3];
    return validDate(y, +m[2], +m[1], +(m[4] || 12), +(m[5] || 0));
  }
  return null;
}

function field(text, labels) {
  const re = new RegExp(`(?:^|\\n|\\s)(?:${labels})\\s*[:\\-=]\\s*(.+?)(?=\\s+(?:${LABELS})\\s*[:\\-=]|\\n|$)`, "i");
  const m = re.exec(text);
  // "Narration:</td><td>…" becomes "Narration:: …"; drop the extra colon.
  return m ? m[1].replace(/^[\s:=-]+/, "").trim() || null : null;
}

function findType(text, subject) {
  const labelled = field(text, "txn type|transaction type|type");
  for (const source of [labelled, subject, text]) {
    if (!source) continue;
    const s = String(source);
    const debit = /\b(debit|dr|debited|withdrawal|sent|purchase|payment made|you paid|transfer to)\b/i.exec(s);
    const credit = /\b(credit|cr|credited|received|deposit|incoming|transfer from|you received)\b/i.exec(s);
    if (debit && !credit) return "EXPENSE";
    if (credit && !debit) return "INCOME";
    if (debit && credit) return debit.index < credit.index ? "EXPENSE" : "INCOME";
  }
  return null;
}

function findAmount(text) {
  const labelled = field(text, "amount|amt|txn amount|transaction amount");
  if (labelled) {
    const m = /([\d,]+(?:\.\d{1,2})?)/.exec(labelled.replace(/(NGN|N|₦)\s*/i, ""));
    if (m && money(m[1])) return money(m[1]);
  }
  // First currency-marked amount that isn't a balance.
  const re = /(bal(?:ance)?[^\d₦]{0,25})?(?:NGN|₦|\bN)\s?([\d,]+(?:\.\d{1,2})?)/gi;
  let m;
  while ((m = re.exec(text))) {
    if (!m[1] && money(m[2])) return money(m[2]);
  }
  return null;
}

// The balance after the transaction ("Bal: NGN11,294.88", "Avail Bal …").
function findBalance(text) {
  const labelled = field(text, "avail(?:able)? bal(?:ance)?|cleared bal(?:ance)?|balance|bal");
  const m = labelled && /([\d,]+(?:\.\d{1,2})?)/.exec(labelled.replace(/(NGN|N|₦)\s*/i, ""));
  if (m && money(m[1]) !== null) return money(m[1]);
  const loose = /\bbal(?:ance)?\b[^\d₦]{0,25}(?:NGN|₦|\bN)?\s?([\d,]+(?:\.\d{1,2})?)/i.exec(text);
  return loose ? money(loose[1]) : null;
}

function findDescription(text) {
  const labelled = field(text, "description|desc|des|narration|narrative|remarks?|details");
  if (labelled) return labelled.replace(/\s+/g, " ").slice(0, 200);
  // Sentence-style wallet alerts: "you sent ₦2,700 to BOLT …", "received NGN 5,000 from TOLU …"
  const sentence =
    /\b(?:sent|paid|transferred)\s+(?:NGN|₦|N)?\s?[\d,]+(?:\.\d{1,2})?\s+to\s+(.+?)(?=\s+(?:from|on|via|at)\b|[.\n]|$)/i.exec(text) ||
    /\breceived\s+(?:NGN|₦|N)?\s?[\d,]+(?:\.\d{1,2})?\s+from\s+(.+?)(?=\s+(?:on|via|at|into|to)\b|[.\n]|$)/i.exec(text);
  if (sentence) {
    const verb = /\breceived\b/i.test(sentence[0]) ? "From" : "To";
    return `${verb} ${sentence[1].trim()}`.slice(0, 200);
  }
  // "₦1,800.00 transfer to AGANYIN SPOT was successful", "Payment to DSTV of ₦…"
  const toWhom = /\b(?:transfer|payment|sent|paid)\s+(to|from)\s+(.+?)(?=\s+(?:was|is|has|of|on|via|successful)\b|[.\n]|$)/i.exec(text);
  if (toWhom && /[a-z]/i.test(toWhom[2])) return `${toWhom[1][0].toUpperCase()}${toWhom[1].slice(1).toLowerCase()} ${toWhom[2].trim()}`.slice(0, 200);
  // "Your account has been debited with NGN2,700.00 for transfer to BOLT."
  const purpose = /\b(?:debited|credited)\b[^\n]{0,60}?\bfor\s+(.+?)(?=\s*(?:[.\n]|\bavail|\bbal(?:ance)?\b|\bon\s+\d|$))/i.exec(text);
  if (purpose) return purpose[1].trim().replace(/^the\s+/i, "").slice(0, 200);
  return null;
}

function findDate(text) {
  const labelled = field(text, "date|txn date|transaction date|value date|time");
  return parseAlertDate(labelled) || parseAlertDate(text);
}

// Messages that look like alerts but aren't money movements.
const NOT_A_TRANSACTION = /\b(otp|one[- ]time password|verification code|login|log-in|sign[- ]in|password reset|newsletter|unsubscribe from our|statement of account is attached)\b/i;

export function parseAlert({ text, html, subject } = {}) {
  const body = clean(text || htmlToText(html));
  const all = `${subject || ""}\n${body}`;
  if (!body) return { ok: false, reason: "The message was empty." };
  if (NOT_A_TRANSACTION.test(all) && !/\b(debit|credit)\b/i.test(all)) {
    return { ok: false, reason: "This doesn’t look like a transaction alert." };
  }

  const type = findType(body, subject);
  const amount = findAmount(body) || findAmount(subject || "");
  const description = findDescription(body);
  const date = findDate(body);

  if (!type || !amount) {
    return { ok: false, partial: { type, amount, description, date }, reason: "Couldn’t find the amount and whether it was a debit or credit." };
  }
  return {
    ok: true,
    confident: Boolean(description),
    transaction: { type, amount, description: description || null, date, balance: findBalance(body) },
  };
}
