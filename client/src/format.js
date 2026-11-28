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
  const value = converted.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${symbol}${value}`;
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
