import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { formatMoney } from "../format";

// Short notes about the person's own money, under Safe to spend.
// Worked out on the server from their numbers (no AI). Each can be dismissed.

const HIDDEN_KEY = "kobopath-hidden-insights";
const ICON = { bad: "!", warn: "↑", info: "•", good: "✓" };

function hiddenIds() {
  try {
    return new Set(JSON.parse(localStorage.getItem(HIDDEN_KEY)) || []);
  } catch {
    return new Set();
  }
}

const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function words(item, money) {
  switch (item.kind) {
    case "budget_over":
      return {
        title: `Over budget: ${item.category}`,
        text: `${money(item.spent)} spent of ${money(item.limit)}, ${money(item.over)} over.`,
        to: "/budgets",
      };
    case "budget_near":
      return {
        title: `${item.category} budget ${item.pct}% used`,
        text: `${money(item.left)} left for the next ${item.daysLeft} day${item.daysLeft === 1 ? "" : "s"}.`,
        to: "/budgets",
      };
    case "bill_due":
      return {
        title: item.overdue ? `${item.name} looks overdue` : `${item.name} due ${item.daysUntil === 0 ? "today" : item.daysUntil === 1 ? "tomorrow" : `in ${item.daysUntil} days`}`,
        text: `${money(item.amount)}. Make sure it’s in the account it’s paid from.`,
        to: "/recurring",
      };
    case "category_up":
      return {
        title: `${item.category} spending is up ${item.pct}%`,
        text: `${money(item.spent)} so far this month; usually about ${money(item.usual)} by now.`,
        to: `/transactions?category=${encodeURIComponent(item.category)}`,
      };
    case "category_down":
      return {
        title: `${item.pct}% less on ${item.category} 👏`,
        text: `${money(item.spent)} so far, against about ${money(item.usual)} by now usually.`,
        to: `/transactions?category=${encodeURIComponent(item.category)}`,
      };
    case "big_spend":
      return {
        title: `Big payment: ${money(item.amount)}`,
        text: `To ${item.payee} on ${shortDay(item.date)}${item.times > 2 ? `, about ${item.times}× your usual payment` : ""}.`,
        to: "/transactions",
      };
    case "income_in":
      return {
        title: `Money in: ${money(item.amount)}`,
        text: `From ${item.name} on ${shortDay(item.date)}.`,
        to: "/transactions",
      };
    default:
      return null;
  }
}

function Insights({ currency }) {
  const [items, setItems] = useState([]);
  const [hidden, setHidden] = useState(hiddenIds);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/reports/insights")
      .then((res) => !cancelled && setItems(res.data.items || []))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  function hide(id) {
    const next = new Set(hidden);
    next.add(id);
    setHidden(next);
    try {
      localStorage.setItem(HIDDEN_KEY, JSON.stringify([...next].slice(-100)));
    } catch {
      // the note just comes back next time
    }
  }

  const money = (n) => formatMoney(n, currency);
  const visible = items.filter((i) => !hidden.has(i.id)).map((i) => ({ ...i, words: words(i, money) })).filter((i) => i.words);
  if (!visible.length) return null;

  return (
    <section className="insights" aria-label="Insights">
      {visible.map((item) => (
        <article key={item.id} className={`insight tone-${item.tone}`}>
          <span className="insight-icon" aria-hidden="true">
            {ICON[item.tone] || "•"}
          </span>
          <Link to={item.words.to} className="insight-body">
            <strong>{item.words.title}</strong>
            <span>{item.words.text}</span>
          </Link>
          <button type="button" className="insight-close" onClick={() => hide(item.id)} aria-label="Dismiss">
            ✕
          </button>
        </article>
      ))}
    </section>
  );
}

export default Insights;
