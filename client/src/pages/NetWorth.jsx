import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceLine,
} from "recharts";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney, formatCompact, MONTH_NAMES } from "../format";
import Banner from "../components/Banner";
import { IconTrend, IconWallet } from "../components/icons";
import Loader from "../components/Loader";

const TYPE_LABELS = {
  BANK: "Bank account",
  CASH: "Cash",
  CARD: "Card",
  WALLET: "Mobile wallet",
  SAVINGS: "Savings",
  INVESTMENT: "Investment",
  LOAN: "Loan or debt",
};

const monthLabel = (key) => {
  const [year, month] = key.split("-").map(Number);
  return `${MONTH_NAMES[month - 1].slice(0, 3)} ${String(year).slice(2)}`;
};

function AccountList({ title, items, total, currency, owed }) {
  return (
    <section className="panel networth-side">
      <div className="panel-head">
        <h2>{title}</h2>
        <span className={owed ? "amount-negative" : "amount-positive"}>{formatMoney(total, currency)}</span>
      </div>
      {items.length === 0 ? (
        <p className="muted-note">
          {owed ? "Nothing owed. Add a loan or credit card in Accounts to track debts." : "No accounts with money in them yet."}
        </p>
      ) : (
        <ul className="networth-list">
          {items.map((a) => {
            const share = total > 0 ? Math.abs(a.balance) / total : 0;
            return (
              <li key={a.id} className="networth-row">
                <div className="networth-row-top">
                  <span className="networth-name">
                    <strong>{a.name}</strong>
                    <span>{TYPE_LABELS[a.type] || a.type}</span>
                  </span>
                  <span className="networth-amount">{formatMoney(Math.abs(a.balance), currency)}</span>
                </div>
                <span className="networth-bar" aria-hidden="true">
                  <span
                    className={owed ? "is-owed" : ""}
                    style={{ width: `${Math.max(2, Math.round(share * 100))}%` }}
                  />
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function NetWorth() {
  const { user } = useAuth();
  const currency = user?.currency || "NGN";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .get("/reports/net-worth", { params: { months: 12 } })
      .then((res) => !cancelled && setData(res.data))
      .catch(() => !cancelled && setError("We couldn’t load your net worth. Check your connection and try again."));
    return () => {
      cancelled = true;
    };
  }, []);

  if (error) {
    return (
      <div>
        <h1 className="page-title">Net worth</h1>
        <Banner>{error}</Banner>
      </div>
    );
  }
  if (!data) return <Loader message="Adding things up…" />;

  const assets = data.accounts.filter((a) => a.side === "asset" && a.balance > 0);
  const liabilities = data.accounts.filter((a) => a.side === "liability");
  const change = data.changeSinceLastMonth;
  const chart = data.history.map((h) => ({ ...h, label: monthLabel(h.month) }));
  const crossesZero = chart.some((h) => h.netWorth < 0) && chart.some((h) => h.netWorth > 0);

  if (data.accounts.length === 0) {
    return (
      <div className="networth-page">
        <h1 className="page-title">Net worth</h1>
        <div className="panel empty-state networth-empty">
          <span className="settings-card-icon tone-accent">
            <IconWallet />
          </span>
          <p>
            Net worth is everything you own minus everything you owe. Add your bank, cash and
            wallet accounts, plus any loans, and KoboPath will track it month by month.
          </p>
          <Link className="btn btn-primary" to="/accounts">
            Set up accounts
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="networth-page">
      <h1 className="page-title">Net worth</h1>

      <section className="panel networth-hero">
        <span className="networth-eyebrow">
          <IconTrend width={16} height={16} /> What you own minus what you owe
        </span>
        <strong className={`networth-total${data.current.netWorth < 0 ? " is-negative" : ""}`}>
          {formatMoney(data.current.netWorth, currency)}
        </strong>
        {change !== null && (
          <span className={`networth-change ${change >= 0 ? "up" : "down"}`}>
            {change >= 0 ? "▲" : "▼"} {formatMoney(Math.abs(change), currency)} since last month
          </span>
        )}
        <div className="networth-split">
          <span>
            Own <strong className="amount-positive">{formatMoney(data.current.assets, currency)}</strong>
          </span>
          <span>
            Owe <strong className="amount-negative">{formatMoney(data.current.liabilities, currency)}</strong>
          </span>
        </div>
      </section>

      {chart.length >= 2 && (
        <section className="panel">
          <h2>Over time</h2>
          <div role="img" aria-label={`Net worth by month: ${chart.map((h) => `${h.label} ${formatMoney(h.netWorth, currency)}`).join(", ")}`}>
            <div aria-hidden="true">
              <ResponsiveContainer width="100%" height={260}>
                <AreaChart data={chart} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="networthFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--accent)" stopOpacity={0.4} />
                      <stop offset="100%" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
                  <XAxis dataKey="label" stroke="var(--text)" fontSize={12} minTickGap={16} />
                  <YAxis
                    stroke="var(--text)"
                    fontSize={12}
                    width={72}
                    tickFormatter={(v) => formatCompact(v, currency)}
                  />
                  {crossesZero && <ReferenceLine y={0} stroke="var(--text)" strokeDasharray="4 4" />}
                  <Tooltip
                    formatter={(value, name) => [formatMoney(value, currency), name]}
                    itemStyle={{ color: "var(--text-h)" }}
                    cursor={{ stroke: "var(--accent-border)" }}
                  />
                  <Area
                    type="monotone"
                    dataKey="netWorth"
                    name="Net worth"
                    stroke="var(--accent)"
                    strokeWidth={2.5}
                    fill="url(#networthFill)"
                    baseValue="dataMin"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>
        </section>
      )}

      <div className="networth-grid">
        <AccountList title="What you own" items={assets} total={data.current.assets} currency={currency} />
        <AccountList title="What you owe" items={liabilities} total={data.current.liabilities} currency={currency} owed />
      </div>

      <p className="muted-note networth-footnote">
        Based on your accounts’ opening balances and the transactions in them. Archived accounts
        and transactions without an account aren’t included. <Link to="/accounts">Manage accounts</Link>
      </p>
    </div>
  );
}

export default NetWorth;
