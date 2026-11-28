// Exchange rates for showing amounts in another currency.
//
// Records are stored in the home currency (naira); choosing another
// currency in Settings converts what's shown at today's rate. Rates come
// from free, keyless daily sources, cached in memory for a few hours, with
// a second source as backup and the last good rate kept if both fail.

export const BASE_CURRENCY = process.env.BASE_CURRENCY || "NGN";
export const SUPPORTED = ["NGN", "USD", "EUR", "GBP"];

const TTL_MS = 6 * 60 * 60 * 1000;
const cache = new Map(); // base → { rates, date, source, fetchedAt }

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000), headers: { accept: "application/json" } });
  if (!res.ok) throw new Error(`${url} → ${res.status}`);
  return res.json();
}

// Each source returns { rates: { USD: 0.00066, ... }, date: "YYYY-MM-DD" }
// meaning 1 unit of `base` = rate units of the other currency.
const SOURCES = [
  {
    name: "ExchangeRate-API (open.er-api.com)",
    async load(base) {
      const data = await getJson(process.env.FX_URL_PRIMARY || `https://open.er-api.com/v6/latest/${base}`);
      if (data.result !== "success" || !data.rates) throw new Error("bad response");
      return { rates: data.rates, date: new Date(data.time_last_update_unix * 1000).toISOString().slice(0, 10) };
    },
  },
  {
    name: "fawazahmed0 currency-api (jsDelivr)",
    async load(base) {
      const key = base.toLowerCase();
      const data = await getJson(
        process.env.FX_URL_BACKUP || `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${key}.json`
      );
      const raw = data[key];
      if (!raw) throw new Error("bad response");
      const rates = Object.fromEntries(Object.entries(raw).map(([code, rate]) => [code.toUpperCase(), rate]));
      return { rates, date: data.date };
    },
  },
];

export async function getRates(base = BASE_CURRENCY) {
  const hit = cache.get(base);
  if (hit && Date.now() - hit.fetchedAt < TTL_MS) return hit;

  for (const source of SOURCES) {
    try {
      const { rates, date } = await source.load(base);
      const entry = { base, rates, date, source: source.name, fetchedAt: Date.now() };
      cache.set(base, entry);
      return entry;
    } catch (err) {
      console.error(`Exchange rate source failed (${source.name}):`, err.message);
    }
  }
  // Both failed: an older rate is better than none.
  if (hit) return { ...hit, stale: true };
  return null;
}

// Rate to convert 1 unit of the home currency into `display`, or null.
export async function rateFor(display) {
  if (!display || display === BASE_CURRENCY) return { rate: 1, date: null, source: null };
  const entry = await getRates(BASE_CURRENCY);
  const rate = entry?.rates?.[display];
  if (!rate || !Number.isFinite(rate) || rate <= 0) return null;
  return { rate, date: entry.date, source: entry.source, stale: Boolean(entry.stale) };
}
