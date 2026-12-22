import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { useCategories } from "../context/CategoriesContext";
import { formatMoney, dueLabel } from "../format";
import Banner from "../components/Banner";
import { useToast } from "../components/Toast";
import Money from "../components/Money";
import { PlanTabs, ScreenHead } from "../components/Screen";
import Loader from "../components/Loader";

function DateBadge({ date }) {
  const d = new Date(date);
  return (
    <span className="date-badge" aria-hidden="true">
      <span className="date-badge-day">{d.getDate()}</span>
      <span className="date-badge-month">{d.toLocaleDateString("en-GB", { month: "short" })}</span>
    </span>
  );
}

function Recurring() {
  const { user } = useAuth();
  const { colorOf } = useCategories();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState(null);

  const load = useCallback(async () => {
    try {
      const res = await api.get("/recurring");
      setData(res.data);
      setError("");
    } catch {
      setError("We couldn’t load your recurring payments. Check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("kobopath:transactions-changed", load);
    return () => window.removeEventListener("kobopath:transactions-changed", load);
  }, [load]);

  async function decide(item, status) {
    setBusyId(item.id);
    try {
      await api.put(`/recurring/${item.id}`, { status });
      await load();
      notify(status === "CONFIRMED" ? `“${item.name}” confirmed` : `“${item.name}” hidden`);
    } catch (err) {
      notify(err.response?.data?.error || "Something went wrong", "error");
    } finally {
      setBusyId(null);
    }
  }

  async function restoreHidden() {
    try {
      await api.delete("/recurring/dismissed");
      await load();
      notify("Hidden payments are back");
    } catch {
      notify("Something went wrong", "error");
    }
  }

  const items = data?.items || [];
  const soon = items.filter((i) => i.daysUntil <= 30);
  const later = items.filter((i) => i.daysUntil > 30);

  function Item({ item }) {
    const income = item.type === "INCOME";
    return (
      <li className={`recurring-item${item.overdue ? " is-late" : ""}`}>
        <DateBadge date={item.nextDate} />
        <div className="recurring-main">
          <span className="recurring-name">
            {item.name}
          </span>
          <span className="recurring-meta">
            <span className="category-dot small" style={{ background: colorOf(item.category) || "#64748b" }} />
            {item.cadenceLabel} · <span className={item.overdue ? "recurring-late" : ""}>{dueLabel(item.daysUntil)}</span>
          </span>
          {item.status === "suggested" && data.editable && (
            <span className="recurring-actions">
              <span className="recurring-meta">Repeats?</span>
              <button type="button" className="chip is-on" disabled={busyId === item.id} onClick={() => decide(item, "CONFIRMED")} aria-label={`Yes, ${item.name} repeats`}>
                Yes
              </button>
              <button type="button" className="chip" disabled={busyId === item.id} onClick={() => decide(item, "DISMISSED")} aria-label={`No, ${item.name} doesn’t repeat`}>
                No
              </button>
            </span>
          )}
        </div>
        <span className={`recurring-amount${income ? " amount-positive" : ""}`}>
          {income ? "+" : "−"}
          {formatMoney(item.amount, currency)}
        </span>
      </li>
    );
  }

  return (
    <div className="screen recurring-page">
      <ScreenHead title="Plan" />
      <PlanTabs />

      <Banner>{error}</Banner>

      {data && !data.editable && (
        <Banner tone="info">
          Confirming and hiding will be available after the next update. Detected payments are
          shown below in the meantime.
        </Banner>
      )}

      {!data && !error && <Loader message="Looking for recurring payments…" />}

      {data && items.length === 0 && (
        <div className="empty-card">
          <strong>No repeating bills yet</strong>
          <p>
            Once a bill or income has come round a few times, it shows up here by itself with its next date. A
            statement gives KoboPath more to go on.
          </p>
          <Link className="btn btn-primary" to="/import">
            Import a bank statement
          </Link>
        </div>
      )}

      {items.length > 0 && (
        <>
          <section className="hero-card">
            <span>Bills due in the next 30 days</span>
            <strong className="hero-figure">
              <Money amount={data.totals.dueNext30Days} currency={currency} />
            </strong>
            <span>
              Usually {formatMoney(data.totals.monthlyExpenses, currency)} a month in bills
              {data.totals.monthlyIncome > 0 ? ` and ${formatMoney(data.totals.monthlyIncome, currency)} in regular income` : ""}
            </span>
          </section>
          <p className="muted bills-note">KoboPath spotted these in your payments.</p>

          {soon.length > 0 && (
            <section className="panel recurring-group">
              <h2 className="panel-title">Next 30 days</h2>
              <ul className="recurring-list">
                {soon.map((item) => (
                  <Item key={item.id} item={item} />
                ))}
              </ul>
            </section>
          )}

          {later.length > 0 && (
            <section className="panel recurring-group">
              <h2 className="panel-title">Later</h2>
              <ul className="recurring-list">
                {later.map((item) => (
                  <Item key={item.id} item={item} />
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {data?.dismissed > 0 && (
        <p className="recurring-hidden">
          {data.dismissed} hidden as not recurring.{" "}
          <button type="button" className="link-inline" onClick={restoreHidden}>
            Show them again
          </button>
        </p>
      )}
    </div>
  );
}

export default Recurring;
