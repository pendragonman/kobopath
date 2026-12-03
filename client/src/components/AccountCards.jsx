import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import Money from "./Money";

// Swipeable account cards on the Dashboard, and the chosen account's
// details and latest activity underneath.

const PICK_KEY = "kobopath-dashboard-account";
const BANK_COLOURS = [
  [/moniepoint/i, "#2563eb"],
  [/opay/i, "#16a34a"],
  [/palmpay/i, "#7c3aed"],
  [/kuda/i, "#6d28d9"],
  [/gtb|guaranty|gtco/i, "#ea580c"],
  [/access/i, "#f97316"],
  [/zenith/i, "#dc2626"],
  [/uba/i, "#b91c1c"],
  [/first ?bank|fbn/i, "#1e3a8a"],
  [/sterling/i, "#be123c"],
  [/wema|alat/i, "#86198f"],
  [/fidelity/i, "#1d4ed8"],
  [/piggy/i, "#0369a1"],
  [/cash/i, "#65a30d"],
];
const TINTS = ["#0d9488", "#7c3aed", "#d97706", "#2563eb", "#db2777", "#65a30d"];

export function accountColour(name = "") {
  const known = BANK_COLOURS.find(([pattern]) => pattern.test(name));
  if (known) return known[1];
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

const TYPE_LABEL = { CASH: "Cash", BANK: "Bank", WALLET: "Wallet", SAVINGS: "Savings", INVESTMENT: "Investment", CARD: "Card", LOAN: "Loan" };

function readPick() {
  try {
    return localStorage.getItem(PICK_KEY);
  } catch {
    return null;
  }
}

export function useChosenAccount(accounts) {
  const [chosen, setChosen] = useState(readPick);
  const valid = accounts.find((a) => a.id === chosen);
  // Default: the everyday account with the most money in it.
  const everyday = accounts.filter((a) => ["BANK", "WALLET", "CASH"].includes(a.type));
  const fallback = [...(everyday.length ? everyday : accounts)].sort((a, b) => b.balance - a.balance)[0];
  const current = valid || fallback || null;
  function choose(id) {
    setChosen(id);
    try {
      localStorage.setItem(PICK_KEY, id);
    } catch {
      // remembered for this visit only
    }
  }
  return [current, choose];
}

export function AccountStrip({ accounts, currentId, onChoose, currency }) {
  if (!accounts.length) {
    return (
      <div className="acct-strip">
        <Link to="/accounts" className="acct-card acct-add">
          <span className="acct-add-plus">＋</span>
          <span>Add your bank, wallet or cash</span>
        </Link>
      </div>
    );
  }
  return (
    <div className="acct-strip" role="tablist" aria-label="Your accounts">
      {accounts.map((a) => (
        <button
          key={a.id}
          type="button"
          role="tab"
          aria-selected={a.id === currentId}
          className={`acct-card${a.id === currentId ? " is-on" : ""}`}
          onClick={() => onChoose(a.id)}
        >
          <span className="acct-card-name">
            <span className="acct-logo" style={{ background: accountColour(a.name) }}>
              {a.name.trim().charAt(0).toUpperCase()}
            </span>
            <span className="acct-card-title">{a.name}</span>
          </span>
          <span className="acct-card-label">{TYPE_LABEL[a.type] || "Balance"}</span>
          <span className={`acct-card-value${a.balance < 0 ? " is-neg" : ""}`}>
            <Money amount={a.balance} currency={currency} />
          </span>
        </button>
      ))}
      <Link to="/accounts" className="acct-card acct-add" aria-label="Add or manage accounts">
        <span className="acct-add-plus">＋</span>
      </Link>
    </div>
  );
}

const shortDay = (iso) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export function AccountFocus({ account, currency, version }) {
  const [items, setItems] = useState(null);

  useEffect(() => {
    if (!account) return undefined;
    let cancelled = false;
    setItems(null);
    api
      .get("/transactions", { params: { accountId: account.id, page: 1, pageSize: 5 } })
      .then((res) => !cancelled && setItems(res.data.items))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [account?.id, version]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!account) return null;
  return (
    <>
      <div className="list-group">
        <Link to="/accounts" className="list-row">
          <span className="list-icon" style={{ color: accountColour(account.name) }}>🏦</span>
          <span className="list-text">
            <strong>{account.name} details</strong>
            <span>{TYPE_LABEL[account.type] || "Account"} · edit, transfer or archive</span>
          </span>
          <span className="list-chev" aria-hidden="true">›</span>
        </Link>
        <Link to="/import" className="list-row">
          <span className="list-icon">📄</span>
          <span className="list-text">
            <strong>Statements</strong>
            <span>Import a PDF, Excel or CSV</span>
          </span>
          <span className="list-chev" aria-hidden="true">›</span>
        </Link>
      </div>

      <div className="list-head">
        <h2>{account.name} activity</h2>
        <Link to={`/transactions?account=${account.id}`}>See all ›</Link>
      </div>
      <div className="list-group">
        {items === null ? (
          <div className="list-row">
            <span className="skeleton" style={{ width: "100%", height: 40 }} />
          </div>
        ) : items.length === 0 ? (
          <p className="list-empty">Nothing in {account.name} yet. Bank alerts and imports for it will show here.</p>
        ) : (
          items.map((t) => (
            <Link key={t.id} to={`/transactions?account=${account.id}`} className="list-row">
              <span className={`list-icon ${t.type === "INCOME" ? "is-in" : "is-out"}`}>{t.type === "INCOME" ? "↙" : "↗"}</span>
              <span className="list-text">
                <strong>{t.merchant || t.description || t.category}</strong>
                <span>
                  {t.transferGroupId ? "Transfer" : t.category} · {shortDay(t.date)}
                </span>
              </span>
              <span className={`list-amount ${t.type === "INCOME" ? "amount-positive" : "amount-negative"}`}>
                <Money amount={t.amount} currency={currency} sign={t.type === "INCOME" ? "+" : "−"} />
              </span>
            </Link>
          ))
        )}
      </div>
    </>
  );
}
