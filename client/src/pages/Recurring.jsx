import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { useCategories } from "../context/CategoriesContext";
import { formatMoney, dueLabel } from "../format";
import Banner from "../components/Banner";
import { useToast } from "../components/Toast";
import { IconRepeat, IconArrowUp, IconArrowDown } from "../components/icons";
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
            {item.status === "suggested" && <span className="badge recurring-suggested">Suggested</span>}
          </span>
          <span className="recurring-meta">
            <span className="category-dot small" style={{ background: colorOf(item.category) || "#64748b" }} />
            {item.category} · {item.cadenceLabel} · <span className={item.overdue ? "recurring-late" : ""}>{dueLabel(item.daysUntil)}</span>
          </span>
          {item.status === "suggested" && data.editable && (
            <span className="recurring-actions">
              <button
                type="button"
                className="btn btn-primary btn-small"
                disabled={busyId === item.id}
                onClick={() => decide(item, "CONFIRMED")}
              >
                Confirm
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-small"
                disabled={busyId === item.id}
                onClick={() => decide(item, "DISMISSED")}
              >
                Not recurring
              </button>
            </span>
          )}
        </div>
        <span className={`recurring-amount ${income ? "amount-positive" : "amount-negative"}`}>
          {income ? "+" : "−"}
          {formatMoney(item.amount, currency)}
        </span>
      </li>
    );
  }

  return (
    <div className="recurring-page">
      <h1 className="page-title">Recurring</h1>
      <p className="page-intro">
        Bills, subscriptions and income that repeat, spotted from your transactions. Confirm the
        ones that are right and hide the rest.
      </p>

      <Banner>{error}</Banner>

      {data && !data.editable && (
        <Banner tone="info">
          Confirming and hiding will be available after the next update. Detected payments are
          shown below in the meantime.
        </Banner>
      )}

      {!data && !error && <Loader message="Looking for recurring payments…" />}

      {data && items.length === 0 && (
        <div className="panel empty-state">
          <span className="settings-card-icon tone-accent">
            <IconRepeat />
          </span>
          <p>
            No recurring payments yet. Once a bill or income has repeated a few times at a steady
            rhythm, it will show up here with its next due date.
          </p>
          <Link className="btn btn-primary" to="/import">
            Import a bank statement
          </Link>
        </div>
      )}

      {items.length > 0 && (
        <>
          <div className="recurring-stats">
            <div className="stat-card-lg stat-negative">
              <span className="stat-card-icon">
                <IconArrowDown width={18} height={18} />
              </span>
              <span className="stat-card-label">Bills per month</span>
              <span className="stat-card-value">{formatMoney(data.totals.monthlyExpenses, currency)}</span>
            </div>
            <div className="stat-card-lg">
              <span className="stat-card-icon">
                <IconRepeat width={18} height={18} />
              </span>
              <span className="stat-card-label">Due in the next 30 days</span>
              <span className="stat-card-value">{formatMoney(data.totals.dueNext30Days, currency)}</span>
            </div>
            <div className="stat-card-lg stat-positive">
              <span className="stat-card-icon">
                <IconArrowUp width={18} height={18} />
              </span>
              <span className="stat-card-label">Regular income per month</span>
              <span className="stat-card-value">{formatMoney(data.totals.monthlyIncome, currency)}</span>
            </div>
          </div>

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
