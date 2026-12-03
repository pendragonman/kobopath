// A clean payee or merchant name from a bank narration, for display and
// reports. The original description is never changed.
//
//   "TRANSFER TO AGANYIN SPOT Moniepoint MFB *****09805/TRF|2MPTox4fy|…" → "Aganyin Spot"
//   "POS PURCHASE SHOPRITE IKEJA CITY MALL LAGOS NG REF 004412"         → "Shoprite"
//   "TRF TO TOLU ADEBAYO/ GTB/ FOR RENT CONTRIBUTION …"                  → "Tolu Adebayo"
//   "AIRTIME MTN 08031234567"                                            → "MTN"

// Well-known merchants, written the way people know them. First match wins.
const KNOWN = [
  [/\bdstv\b/i, "DStv"],
  [/\bgotv\b/i, "GOtv"],
  [/\bstartimes\b/i, "StarTimes"],
  [/\bshowmax\b/i, "Showmax"],
  [/\bnetflix\b/i, "Netflix"],
  [/\bspotify\b/i, "Spotify"],
  [/\bapple\.com|\bitunes\b/i, "Apple"],
  [/\bgoogle\b/i, "Google"],
  [/\bbolt\b/i, "Bolt"],
  [/\buber\b/i, "Uber"],
  [/\bindrive\b/i, "inDrive"],
  [/\bchowdeck\b/i, "Chowdeck"],
  [/\bglovo\b/i, "Glovo"],
  [/\bjumia\b/i, "Jumia"],
  [/\bkonga\b/i, "Konga"],
  [/\bshoprite\b/i, "Shoprite"],
  [/\bspar\b/i, "Spar"],
  [/\bchicken republic\b/i, "Chicken Republic"],
  [/\bkfc\b/i, "KFC"],
  [/\bdomino'?s\b/i, "Domino's"],
  [/\bmtn\b/i, "MTN"],
  [/\bairtel\b/i, "Airtel"],
  [/\bglo(bacom)?\b/i, "Glo"],
  [/\b9mobile\b/i, "9mobile"],
  [/\bspectranet\b/i, "Spectranet"],
  [/\bstarlink\b/i, "Starlink"],
  [/\bikedc\b|ikeja electric/i, "Ikeja Electric"],
  [/\bekedc\b|eko electric/i, "Eko Electric"],
  [/\baedc\b|abuja electric/i, "Abuja Electric"],
  [/\bphed\b|port harcourt electric/i, "PH Electric"],
  [/\bibedc\b|ibadan electric/i, "Ibadan Electric"],
  [/\bpiggyvest\b/i, "PiggyVest"],
  [/\bcowrywise\b/i, "Cowrywise"],
  [/\brisevest\b/i, "Risevest"],
];

// Words that describe the kind of transaction, not who it was with.
const LEAD =
  /^(?:(?:nip|ussd|mobile|mob|web|online|app|inward|outward|instant|interbank|intrabank|fip|nibss|pos|atm|card|bill|bills|vas)\s*)*(?:transfer|trf|trnsf|tfr|purchase|payment|pymt|pmt|withdrawal|wdl|debit|credit|sent|received|paid)?\s*(?:to|from|frm|fr|for|at|via)?\s*[:\-/]?\s*/i;

// Banks and wallets that appear after the payee's name ("… Moniepoint MFB", "… OPay").
const BANK =
  /\b(moniepoint|opay|palmpay|kuda|gtb|gtbank|gtco|guaranty|access|zenith|first ?bank|fbn|uba|fidelity|fcmb|sterling|union|wema|alat|stanbic|ecobank|polaris|keystone|providus|jaiz|vfd|vbank|carbon|fairmoney|paga|mfb|microfinance|bank|plc|ltd\.?\s*mfb)\b/i;

const NOISE_WORDS = new Set([
  "ng", "nga", "nigeria", "lagos", "abuja", "ref", "reference", "trf", "nip", "pos", "web", "ussd",
  "jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "sept", "oct", "nov", "dec",
  "january", "february", "march", "april", "june", "july", "august", "september", "october", "november", "december",
]);

function titleCase(text) {
  return text
    .toLowerCase()
    .replace(/(^|[\s\-'(])([a-z])/g, (_, before, letter) => before + letter.toUpperCase())
    .replace(/\b(Ltd|Plc|Nig|Ent|Co|Inc)\b\.?/g, (w) => w.replace(/\.$/, ""))
    .replace(/\b(Ii|Iii|Iv)\b/g, (w) => w.toUpperCase());
}

export function merchantName(description) {
  const raw = String(description || "").trim();
  if (!raw) return null;

  if (/\batm\b.*\b(wdl|withdrawal|cash)\b|\bcash withdrawal\b/i.test(raw)) return "ATM withdrawal";
  if (/\b(sms|alert)\s*(charge|fee)s?\b/i.test(raw)) return "SMS alert charges";
  if (/\b(stamp duty|vat|commission|maintenance fee|account maintenance|transfer fee|charges?)\b/i.test(raw) && raw.length < 60) {
    return "Bank charges";
  }
  for (const [pattern, name] of KNOWN) if (pattern.test(raw)) return name;

  let text = raw
    .replace(/\*+\d*/g, " ") // masked account numbers
    .replace(/[|]/g, "/") // reference separators
    .split("/")[0] // the payee comes before the first reference
    .replace(LEAD, "")
    .replace(/\b(airtime|data|recharge|topup|top-up)\b/gi, " ")
    .replace(/\b\d[\d,.:-]*\b/g, " ") // amounts, phone numbers, references, dates
    .replace(/\s+/g, " ")
    .trim();

  // Cut at a bank name that follows the payee ("AGANYIN SPOT Moniepoint MFB"),
  // or drop it when it leads ("OPAY KEMI").
  const bank = BANK.exec(text);
  if (bank) {
    if (bank.index > 0) text = text.slice(0, bank.index);
    else text = text.slice(bank[0].length);
  }
  // Stop at "for …" ("TOLU ADEBAYO FOR RENT") and trailing references.
  text = text.split(/\s+(?:for|being|ref|narration|desc|via|salary|wages|allowance|refund|reversal)\b/i)[0];

  const words = text
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-z0-9&']+|[^a-z0-9&']+$/gi, ""))
    .filter((w) => w && !NOISE_WORDS.has(w.toLowerCase()) && /[a-z]/i.test(w));
  if (!words.length) return null;
  return titleCase(words.slice(0, 5).join(" ")).slice(0, 60);
}
