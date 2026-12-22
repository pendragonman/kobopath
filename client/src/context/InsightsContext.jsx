import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { useLocation } from "react-router-dom";
import api from "../api";
import { useAuth } from "./AuthContext";
import { formatMoney } from "../format";

// Dashboard insights (GET /api/reports/insights), shared by the ticker in the
// Safe to spend card, the bell in the header and the pop-up list.

const HIDDEN_KEY = "kobopath-hidden-insights";
const SEEN_KEY = "kobopath-seen-insights";
const InsightsContext = createContext(null);

const readSet = (key) => {
  try {
    return new Set(JSON.parse(localStorage.getItem(key)) || []);
  } catch {
    return new Set();
  }
};
const saveSet = (key, set) => {
  try {
    localStorage.setItem(key, JSON.stringify([...set].slice(-200)));
  } catch {
    // remembered for this visit only
  }
};

const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
// Narrations that say what it was rather than who it was to.
const GENERIC = /^(bill|bills|payment|bill payment|transfer|purchase|pos|withdrawal|debit)$/i;

// The sentence for each note, in the person's currency.
export function insightWords(item, money) {
  switch (item.kind) {
    case "budget_over":
      return { short: `Over budget on ${item.category} by ${money(item.over)}`, title: `Over budget: ${item.category}`, text: `${money(item.spent)} spent of ${money(item.limit)}, ${money(item.over)} over.`, to: "/budgets" };
    case "budget_near":
      return { short: `${item.category} budget ${item.pct}% used`, title: `${item.category} budget ${item.pct}% used`, text: `${money(item.left)} left for the next ${item.daysLeft} day${item.daysLeft === 1 ? "" : "s"}.`, to: "/budgets" };
    case "bill_due": {
      const when = item.overdue ? "looks overdue" : `due ${item.daysUntil === 0 ? "today" : item.daysUntil === 1 ? "tomorrow" : `in ${item.daysUntil} days`}`;
      return { short: `${item.name} ${when}: ${money(item.amount)}`, title: `${item.name} ${when}`, text: `${money(item.amount)}. Make sure it’s in the account it’s paid from.`, to: "/recurring" };
    }
    case "debt_due": {
      const days = item.daysUntil;
      const when = days < 0 ? `${-days} day${days === -1 ? "" : "s"} late` : days === 0 ? "due today" : days === 1 ? "due tomorrow" : `due in ${days} days`;
      const mine = item.direction === "I_OWE";
      return {
        short: `${mine ? `You owe ${item.person}` : `${item.person} owes you`} ${money(item.amount)}, ${when}`,
        title: mine ? `You owe ${item.person}, ${when}` : `${item.person} owes you, ${when}`,
        text: `${money(item.amount)} left to ${mine ? "pay" : "collect"}. Record it when it’s paid.`,
        to: "/debts",
      };
    }
    case "category_up":
      return { short: `${item.category} spending up ${item.pct}% this month`, title: `${item.category} spending is up ${item.pct}%`, text: `${money(item.spent)} so far this month; usually about ${money(item.usual)} by now.`, to: `/transactions?category=${encodeURIComponent(item.category)}` };
    case "category_down":
      return { short: `${item.pct}% less on ${item.category} 👏`, title: `${item.pct}% less on ${item.category} 👏`, text: `${money(item.spent)} so far, against about ${money(item.usual)} by now usually.`, to: `/transactions?category=${encodeURIComponent(item.category)}` };
    case "big_spend": {
      const generic = GENERIC.test(String(item.payee || "").trim());
      const what = generic ? item.payee : `To ${item.payee}`;
      return { short: `Big payment: ${money(item.amount)}`, title: `Big payment: ${money(item.amount)}`, text: `${what} on ${shortDay(item.date)}. Much more than you usually spend in one go.`, to: "/transactions" };
    }
    case "income_in":
      return { short: `Money in: ${money(item.amount)} from ${item.name}`, title: `Money in: ${money(item.amount)}`, text: `From ${item.name} on ${shortDay(item.date)}.`, to: "/transactions" };
    default:
      return null;
  }
}

export function InsightsProvider({ children }) {
  const { user } = useAuth();
  const location = useLocation();
  const currency = user?.currency || "NGN";
  const [raw, setRaw] = useState([]);
  const [hidden, setHidden] = useState(() => readSet(HIDDEN_KEY));
  const [seen, setSeen] = useState(() => readSet(SEEN_KEY));
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    api
      .get("/reports/insights")
      .then((res) => setRaw(res.data.items || []))
      .catch(() => {});
  }, []);

  // On sign-in, when coming back to the Dashboard, and after the assistant changes something.
  useEffect(() => {
    if (user && !user.demo) load();
  }, [user, load, location.pathname === "/"]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    window.addEventListener("kobopath:transactions-changed", load);
    return () => window.removeEventListener("kobopath:transactions-changed", load);
  }, [load]);

  const money = useCallback((n) => formatMoney(n, currency), [currency]);
  const items = useMemo(
    () => raw.filter((i) => !hidden.has(i.id)).map((i) => ({ ...i, words: insightWords(i, money) })).filter((i) => i.words),
    [raw, hidden, money]
  );
  const unseen = items.filter((i) => !seen.has(i.id)).length;

  const hide = useCallback((id) => {
    setHidden((current) => {
      const next = new Set(current).add(id);
      saveSet(HIDDEN_KEY, next);
      return next;
    });
  }, []);

  const openList = useCallback(() => {
    setOpen(true);
    setSeen((current) => {
      const next = new Set(current);
      raw.forEach((i) => next.add(i.id));
      saveSet(SEEN_KEY, next);
      return next;
    });
  }, [raw]);

  // Settings → "Show dismissed notes again".
  const resetHidden = useCallback(() => {
    const empty = new Set();
    saveSet(HIDDEN_KEY, empty);
    setHidden(empty);
    load();
  }, [load]);

  const value = useMemo(
    () => ({ items, unseen, hide, open, openList, close: () => setOpen(false), resetHidden, hiddenCount: hidden.size }),
    [items, unseen, hide, open, openList, resetHidden, hidden.size]
  );
  return <InsightsContext.Provider value={value}>{children}</InsightsContext.Provider>;
}

export function useInsights() {
  return (
    useContext(InsightsContext) || { items: [], unseen: 0, hide() {}, open: false, openList() {}, close() {}, resetHidden() {}, hiddenCount: 0 }
  );
}
