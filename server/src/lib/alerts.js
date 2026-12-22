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

const MONEY_OUT =
  /\b(debit|dr|debited|withdrawal|withdrew|withdrawn|purchased?|bought|spent|charged|payment made|you(?:[’']ve| have)? paid|sent(?! you\b)|transfer to|money out)\b/i;
const MONEY_IN =
  /\b(credit|cr|credited|received|deposit(?:ed)?|incoming|transfer from(?! your\b)|money in|(?:sent|paid) you|you(?:[’']ve| have) got|added to your|revers(?:al|ed)|refund(?:ed)?)\b/i;

function findType(text, subject) {
  const labelled = field(text, "txn type|transaction type|type");
  for (const source of [labelled, subject, text]) {
    if (!source) continue;
    const s = String(source);
    const debit = MONEY_OUT.exec(s);
    const credit = MONEY_IN.exec(s);
    if (debit && !credit) return "EXPENSE";
    if (credit && !debit) return "INCOME";
    if (debit && credit) return debit.index < credit.index ? "EXPENSE" : "INCOME";
  }
  // "+₦5,000.00" / "-₦700.00"
  const signed = /([-−+])\s?(?:NGN|₦|N)\s?\d/i.exec(text);
  if (signed) return signed[1] === "+" ? "INCOME" : "EXPENSE";
  // "Your transfer of ₦2,000 to TOLU was successful", "Payment of ₦3,000 successful"
  if (/\b(transfer|payment)\b[\s\S]{0,120}\b(successful(ly)?|completed)\b|\bsuccessful\b[\s\S]{0,20}\b(transfer|payment)\b/i.test(text)) return "EXPENSE";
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
  // "5,000.00 naira sent to JOHN"
  const naira = /([\d,]+(?:\.\d{1,2})?)\s?naira\b/i.exec(text);
  return naira ? money(naira[1]) : null;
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
  // "Your transfer of ₦2,000.00 to TOLU ADEBAYO was successful", "You paid ₦1,000 for MTN Airtime",
  // "You spent ₦4,500 at SHOPRITE", "You’ve got ₦5,000 from ADA OKAFOR"
  const after = /(?:NGN|₦|\bN)\s?[\d,]+(?:\.\d{1,2})?\s+(to|for|at|from)\s+(?!your\b)([^.\n]+?)(?=\s+(?:was|is|has|on|via|successful)\b|[.\n]|$)/i.exec(text);
  if (after && /[a-z]/i.test(after[2])) {
    const link = after[1].toLowerCase();
    const who = after[2].trim();
    return (link === "to" ? `To ${who}` : link === "from" ? `From ${who}` : who).slice(0, 200);
  }
  // "ADA OKAFOR has sent you ₦5,000.00"
  const sender = /(?:^|[.\n])\s*([^.\n]{2,60}?)\s+(?:has\s+|just\s+)?(?:sent|paid)\s+you\b/i.exec(text);
  if (sender) return `From ${sender[1].trim()}`;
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

// Real alerts often carry an extra line: "You earned ₦10 cashback.", "Never
// share your PIN or OTP with anyone.". Those lines are left out before the
// alert is read, so they neither hide the payment nor supply the amount.
const EXTRA_LINE =
  /\b(cash ?back|bonus(es)?|rewards?|points|referral|earn(ed)?)\b|\b(never|don[’']?t|do not)\b[^\n]*\b(share|disclose|reveal|give)\b/i;
const PROMO = /\b(coupons?|vouchers?|promo(tion)?s?|offers?|discounts?|giveaways?|win|won|congratulations|spin)\b/i;
const MONEY_MOVED =
  /\b(debit(ed)?|credit(ed)?|dr|cr|received|sent|transfer(red)?|paid|payment|withdraw(al|n)?|withdrew|deposit(ed)?|purchased?|bought|spent|charged|added to your|you(?:[’']ve| have) got|money (in|out)|reversal|reversed|refund(ed)?)\b/i;
const DID_NOT_HAPPEN =
  /\b(failed|unsuccessful|declined|not successful|could ?n[o’']t be|insufficient (funds|balance)|will be (debited|charged)|is due|reminder)\b/i;
const ASKED_FOR = /\brequest(ed|ing|s)?\b/i;
const DONE = /\b(successful(ly)?|completed)\b/i;
const CAME_BACK = /\b(reversed|reversal|refund(ed)?)\b/i;
const HAS_ACCOUNT = /\b(acct|a\/c|account no|bal|balance|avail)\b/i;

const parts = (text) => String(text || "").split(/\n+|(?<=[.!?])\s+|\s+(?=and (?:you )?(?:have )?earned\b)/);
export const withoutExtras = (text) => parts(text).filter((line) => !EXTRA_LINE.test(line)).join("\n").trim();

// Returns a reason when a message isn't a real debit or credit.
export function notAPayment({ source, text }) {
  const body = String(text || "");
  if (source === "notification") {
    const rest = withoutExtras(body);
    // A heading about a bonus or cashback makes the whole message about it.
    const heading = body.trim().split("\n")[0];
    if (PROMO.test(body) || (EXTRA_LINE.test(heading) && !MONEY_MOVED.test(withoutExtras(heading)))) return "Looks like a promotion, not a payment.";
    const undone = DID_NOT_HAPPEN.test(rest) || (ASKED_FOR.test(rest) && !DONE.test(rest));
    if (undone && !CAME_BACK.test(rest)) return "This payment didn’t go through.";
    if (!rest || !MONEY_MOVED.test(rest)) return EXTRA_LINE.test(body) ? "Looks like a promotion, not a payment." : "Not a debit or credit.";
    return null;
  }
  // Bank SMS and emails: a promotion without account or balance details.
  if ((PROMO.test(body) || /\b(cash ?back|bonus(es)?|rewards?|points|referral)\b/i.test(body)) && !HAS_ACCOUNT.test(body)) {
    return "Looks like a promotion, not a payment.";
  }
  return null;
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
