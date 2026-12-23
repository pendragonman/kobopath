export const SYMBOLS = { NGN: "₦", USD: "$", EUR: "€", GBP: "£" };
export const CURRENCY_NAMES = { NGN: "Nigerian naira", USD: "US dollars", EUR: "euros", GBP: "British pounds" };

// Amounts are stored in the home currency (naira). When the user chooses to
// view another currency, CurrencyGate sets today's rate here and every
// formatMoney/formatCompact call for that currency converts. Without a rate,
// amounts are shown in the home currency rather than relabelled (₦210,000
// must never turn into "$210,000").
let fx = { base: "NGN", display: "NGN", rate: 1 };

export function setFx(next) {
  fx = { ...fx, ...next };
}

export function getFx() {
  return fx;
}

// [value, currency] as it should be shown.
function shown(amount, currency) {
  const value = Number(amount || 0);
  if (currency !== fx.display || fx.display === fx.base) return [value, currency];
  if (fx.rate) return [value * fx.rate, fx.display];
  return [value, fx.base];
}

export function formatMoney(amount, currency = "NGN") {
  const [converted, code] = shown(amount, currency);
  const symbol = SYMBOLS[code] || code + " ";
  const value = Math.abs(converted).toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  // Minus goes before the symbol: −₦1,500.00, not ₦-1,500.00. Amounts that
  // round to zero have no minus.
  const sign = Number(converted.toFixed(2)) < 0 ? "−" : "";
  return `${sign}${symbol}${value}`;
}

// The same without ".00" on whole amounts, for small print.
export function formatMoneyShort(amount, currency) {
  return formatMoney(amount, currency).replace(/[.,]00$/, "");
}

// What the accounts hold and what is owed on loans and cards, kept apart so a
// loan doesn't make someone's money look negative. A bank or wallet below zero
// still lowers `have`: that usually means its starting balance isn't set, not
// that the person owes money. Net worth is where the two are subtracted.
export function haveAndOwe(accounts) {
  let have = 0;
  let owe = 0;
  for (const { type, balance } of accounts) {
    if (balance < 0 && (type === "LOAN" || type === "CARD")) owe -= balance;
    else have += balance;
  }
  return { have, owe };
}

// Short form for chart axes: ₦1.2M, ₦450.0K, ₦900
export function formatCompact(amount, currency = "NGN") {
  const [value, code] = shown(amount, currency);
  const symbol = SYMBOLS[code] || code + " ";
  const abs = Math.abs(value);

  // Minus goes before the symbol: −₦150K, not ₦-150K. Whole numbers drop
  // the ".0" so axis labels stay short.
  const sign = value < 0 ? "−" : "";
  const short = (n) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
  if (abs >= 1_000_000_000) return `${sign}${symbol}${short(abs / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${sign}${symbol}${short(abs / 1_000_000)}M`;
  if (abs >= 1_000) return `${sign}${symbol}${short(abs / 1_000)}K`;
  return `${sign}${symbol}${abs.toFixed(0)}`;
}

export const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

// Trend charts get all 12 months from the API. For the current year, drop the
// months that haven't happened yet so the chart doesn't fall to zero at the end.
export function notInFuture(year) {
  const now = new Date();
  return (item) => year < now.getFullYear() || item.month <= now.getMonth() + 1;
}

// "Today", "Tomorrow", "In 5 days", "2 days late" for a recurring payment.
export function dueLabel(daysUntil) {
  if (daysUntil === 0) return "Today";
  if (daysUntil === 1) return "Tomorrow";
  if (daysUntil > 1) return `In ${daysUntil} days`;
  const late = Math.abs(daysUntil);
  return `${late} day${late === 1 ? "" : "s"} late`;
}

const two = (n) => String(n).padStart(2, "0");
const localKey = (d) => `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;

// Today on this device, as YYYY-MM-DD. (toISOString gives the UTC day, which
// is still yesterday just after midnight in Nigeria.)
export const todayKey = () => localKey(new Date());

// The day a transaction belongs to. Dates typed in are stored as midnight
// UTC and mean that calendar day; alerts carry the actual moment.
export function dayKey(iso) {
  const text = String(iso);
  return /T00:00:00(\.000)?Z$/.test(text) ? text.slice(0, 10) : localKey(new Date(text));
}

// "Today", "Yesterday", "Sat 12 Dec", "3 Nov 2025"
export function dayName(key) {
  const today = new Date();
  if (key === localKey(today)) return "Today";
  if (key === localKey(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 1))) return "Yesterday";
  const date = new Date(`${key}T12:00:00`);
  return date.getFullYear() === today.getFullYear()
    ? date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" })
    : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

// First and last day of a month, as YYYY-MM-DD.
export const monthRange = (month, year) => ({
  from: `${year}-${two(month)}-01`,
  to: localKey(new Date(year, month, 0)),
});

// "just now", "5 min ago", "3 hours ago", "2 days ago"
export function ago(when) {
  if (!when) return "";
  const mins = Math.round((Date.now() - new Date(when).getTime()) / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
}
