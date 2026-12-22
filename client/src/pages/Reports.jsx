import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useCategories } from "../context/CategoriesContext";
import { useAuth } from "../context/AuthContext";
import { formatCompact, formatMoney, monthRange, MONTH_NAMES } from "../format";
import Banner from "../components/Banner";
import Money from "../components/Money";
import { Bar, MonthPicker, PlanTabs, ScreenHead } from "../components/Screen";

const COLORS = ["#7c3aed", "#0d9488", "#d97706", "#a78bfa", "#3b82f6", "#fbbf24", "#db2777"];
const SHOWN = 6; // months in the chart

// One month in plain words first, then the months around it, then where the
// money went. Tap anything to see the payments behind it.
function Reports() {
  const { colorOf } = useCategories();
  const { user } = useAuth();
  const currency = user?.currency || "NGN";
  const now = new Date();

  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [type, setType] = useState("EXPENSE");
  const [years, setYears] = useState({}); // { 2026: [12 months] }
  const [byCategory, setByCategory] = useState(null);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  // The chart ends at this month while the chosen one is in view, so picking an
  // earlier column never hides the later ones.
  const monthsAgo = (now.getFullYear() - year) * 12 + now.getMonth() + 1 - month;
  const [endMonth, endYear] = monthsAgo < SHOWN ? [now.getMonth() + 1, now.getFullYear()] : [month, year];

  // The chart can reach into the year before or after.
  useEffect(() => {
    let cancelled = false;
    Promise.all([...new Set([endYear - 1, endYear, year])].map((y) => api.get("/reports/trend", { params: { year: y } })))
      .then((results) => {
        if (cancelled) return;
        setYears(Object.fromEntries(results.map((r) => [r.data.year, r.data.items])));
        setError("");
      })
      .catch(() => !cancelled && setError("We couldn’t load your reports. Check your connection and try again."));
    return () => {
      cancelled = true;
    };
  }, [year, endYear, reloadKey]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/reports/by-category", { params: { month, year, type } })
      .then((res) => !cancelled && setByCategory(res.data.items))
      .catch(() => !cancelled && setError("We couldn’t load your reports. Check your connection and try again."));
    return () => {
      cancelled = true;
    };
  }, [month, year, type, reloadKey]);

  const isExpense = type === "EXPENSE";
  const field = isExpense ? "expenses" : "income";
  const current = years[year]?.[month - 1];

  // Up to six months, from the first with records.
  const chart = useMemo(() => {
    const list = Array.from({ length: SHOWN }, (_, i) => {
      const d = new Date(endYear, endMonth - SHOWN + i, 1);
      const m = years[d.getFullYear()]?.[d.getMonth()];
      return { month: d.getMonth() + 1, year: d.getFullYear(), income: m?.income || 0, expenses: m?.expenses || 0 };
    });
    const first = list.findIndex((m) => m.income || m.expenses);
    return first === -1 ? [] : list.slice(first);
  }, [years, endMonth, endYear]);
  const tallest = Math.max(1, ...chart.map((m) => m[field]));

  const yearItems = years[year] || [];
  const yearIn = yearItems.reduce((sum, m) => sum + m.income, 0);
  const yearOut = yearItems.reduce((sum, m) => sum + m.expenses, 0);

  const catTotal = (byCategory || []).reduce((sum, c) => sum + c.total, 0);
  const kept = current ? current.income - current.expenses : 0;
  const quiet = current && !current.income && !current.expenses;
  const name = MONTH_NAMES[month - 1];
  const payments = (category) => `/transactions?${new URLSearchParams({ category, type, ...monthRange(month, year) })}`;

  return (
    <div className="screen">
      <ScreenHead title="Plan" />
      <PlanTabs />
      <MonthPicker
        month={month}
        year={year}
        latest
        onChange={(m, y) => {
          setMonth(m);
          setYear(y);
        }}
      />

      <Banner>{error}</Banner>

      {!current && !error && <div className="hero-card skeleton" aria-hidden="true" style={{ height: 120 }} />}

      {current && (
        <section className={`hero-card${kept < 0 ? " is-over" : ""}`}>
          {quiet ? (
            <>
              <strong className="hero-line">Nothing recorded in {name}</strong>
              <span>Payments from that month will show here once they’re added.</span>
            </>
          ) : (
            <>
              <span>{kept < 0 ? "You spent more than came in, by" : "You kept"}</span>
              <strong className="hero-figure">
                <Money amount={Math.abs(kept)} currency={currency} />
              </strong>
              <span>
                {formatMoney(current.income, currency)} came in, {formatMoney(current.expenses, currency)} went out
              </span>
            </>
          )}
        </section>
      )}

      <div className="pick-two" role="group" aria-label="Show">
        {[["EXPENSE", "Money out"], ["INCOME", "Money in"]].map(([value, label]) => (
          <button key={value} type="button" aria-pressed={type === value} onClick={() => setType(value)}>
            {label}
          </button>
        ))}
      </div>

      {chart.length > 1 && (
        <section className="plain-card">
          <h2>{isExpense ? "Money out" : "Money in"} by month</h2>
          <div className="columns">
            {chart.map((m) => {
              const on = m.month === month && m.year === year;
              return (
                <button
                  key={`${m.year}-${m.month}`}
                  type="button"
                  className={on ? "is-on" : ""}
                  aria-pressed={on}
                  aria-label={`${MONTH_NAMES[m.month - 1]} ${m.year}: ${formatMoney(m[field], currency)}`}
                  onClick={() => {
                    setMonth(m.month);
                    setYear(m.year);
                  }}
                >
                  <span className="column-value">{m[field] ? formatCompact(m[field], currency) : "–"}</span>
                  <span className="column-bar" style={{ height: `${Math.max(3, (m[field] / tallest) * 110)}px` }} />
                  <span>{MONTH_NAMES[m.month - 1].slice(0, 3)}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}

      <div className="list-head">
        <h2>{isExpense ? "Where it went" : "Where it came from"}</h2>
      </div>
      {byCategory?.length > 0 && (
        <div className="list-group">
          {byCategory.map((c, i) => {
            const pct = catTotal ? (c.total / catTotal) * 100 : 0;
            return (
              <Link key={c.category} to={payments(c.category)} className="meter-row meter-main">
                <span className="meter-top">
                  <strong>{c.category}</strong>
                  <strong>{formatMoney(c.total, currency)}</strong>
                </span>
                <Bar pct={pct} color={colorOf(c.category) || COLORS[i % COLORS.length]} />
                <span className="meter-note">{pct > 0 && pct < 1 ? "Under 1" : Math.round(pct)}%</span>
              </Link>
            );
          })}
        </div>
      )}
      {byCategory?.length === 0 && (
        <p className="muted">
          No money {isExpense ? "out" : "in"} recorded in {name} {year}.
        </p>
      )}

      {(yearIn > 0 || yearOut > 0) && (
        <>
          <div className="list-head">
            <h2>{year === now.getFullYear() ? `${year} so far` : `All of ${year}`}</h2>
            <Link to="/net-worth">Net worth ›</Link>
          </div>
          <div className="duo">
            <div className="duo-tile">
              <span>Money in</span>
              <strong className="is-in">{formatMoney(yearIn, currency)}</strong>
            </div>
            <div className="duo-tile">
              <span>Money out</span>
              <strong>{formatMoney(yearOut, currency)}</strong>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export default Reports;
