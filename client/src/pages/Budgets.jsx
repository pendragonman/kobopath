import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney, monthRange, MONTH_NAMES } from "../format";
import { useCategories } from "../context/CategoriesContext";
import Banner from "../components/Banner";
import HomeCurrencyTag from "../components/HomeCurrencyTag";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import Money from "../components/Money";
import { Bar, MonthPicker, PlanTabs, ScreenHead } from "../components/Screen";
import { IconPlus } from "../components/icons";

// A tidy limit a little above what's been spent: 26,900 → 27,000.
function roundUp(n) {
  const step = n >= 100000 ? 5000 : n >= 10000 ? 1000 : n >= 1000 ? 100 : 10;
  return Math.ceil(n / step) * step;
}

const previous = (month, year) => (month === 1 ? { month: 12, year: year - 1 } : { month: month - 1, year });

function Budgets() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";
  const { namesFor } = useCategories();

  const now = new Date();
  const [month, setMonth] = useState(now.getMonth() + 1);
  const [year, setYear] = useState(now.getFullYear());
  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ category: "", limitAmount: "" });
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [editing, setEditing] = useState(null); // the budget being changed
  const [lastMonth, setLastMonth] = useState([]); // offered when this month has none
  const [copying, setCopying] = useState(false);
  const [goals, setGoals] = useState([]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/goals")
      .then((res) => !cancelled && setGoals(res.data.items.slice(0, 2)))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const reload = () => setReloadKey((k) => k + 1);
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  // Budgets are set per month: a new month starts empty, so offer last month's.
  useEffect(() => {
    let cancelled = false;
    setLastMonth([]);
    api
      .get("/budgets", { params: previous(month, year) })
      .then((res) => !cancelled && setLastMonth(res.data.items))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [month, year]);

  async function copyLastMonth() {
    setCopying(true);
    try {
      for (const b of lastMonth) {
        await api.post("/budgets", { category: b.category, limitAmount: Number(b.limitAmount), month, year });
      }
      notify(`Copied ${lastMonth.length} budget${lastMonth.length === 1 ? "" : "s"}`);
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t copy them all. Try again.", "error");
    } finally {
      setCopying(false);
      setReloadKey((k) => k + 1);
    }
  }

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    api
      .get("/budgets", { params: { month, year } })
      .then((res) => {
        if (!cancelled) setItems(res.data.items);
      })
      .catch(() => {
        if (!cancelled) setError("We couldn’t load your budgets. Check your connection and try again.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [month, year, reloadKey]);

  const usedCategories = items.map((b) => b.category);
  // Budgets track spending, so offer expense categories not budgeted yet.
  const availableCategories = namesFor("EXPENSE").filter((c) => !usedCategories.includes(c));
  const totalBudgeted = items.reduce((sum, b) => sum + Number(b.limitAmount), 0);
  const totalSpent = items.reduce((sum, b) => sum + b.spent, 0);

  function openEdit(b, limit = Number(b.limitAmount)) {
    setEditing(b);
    setForm({ category: b.category, limitAmount: String(limit) });
    setFormError("");
    setShowForm(true);
  }

  function openForm() {
    setEditing(null);
    setForm({
      category: availableCategories[0] || "",
      limitAmount: "",
    });
    setFormError("");
    setShowForm(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      await api.post("/budgets", {
        category: form.category,
        limitAmount: parseFloat(form.limitAmount),
        month,
        year,
      });
      setShowForm(false);
      setForm({ category: "", limitAmount: "" });
      setReloadKey((k) => k + 1);
      notify("Budget saved");
    } catch (err) {
      setFormError(err.response?.data?.error || "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await api.delete(`/budgets/${pendingDelete}`);
      notify("Budget removed");
      setPendingDelete(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify(err.response?.data?.error || "Could not remove that budget", "error");
    } finally {
      setDeleting(false);
    }
  }

  const left = totalBudgeted - totalSpent;
  const thisMonth = month === now.getMonth() + 1 && year === now.getFullYear();
  const daysLeft = new Date(year, month, 0).getDate() - now.getDate() + 1;
  const payments = (category) =>
    `/transactions?${new URLSearchParams({ category, type: "EXPENSE", ...monthRange(month, year) })}`;

  return (
    <div className="screen">
      <ScreenHead
        title="Plan"
        actions={[{ label: "Add a budget", Icon: IconPlus, onClick: openForm, main: true, disabled: loading || availableCategories.length === 0 }]}
      />
      <PlanTabs />
      <MonthPicker
        month={month}
        year={year}
        onChange={(m, y) => {
          setMonth(m);
          setYear(y);
          setItems([]);
        }}
      />

      <Banner>{error}</Banner>

      {items.length > 0 && (
        <section className="hero-card">
          <span>{left < 0 ? `Over your ${MONTH_NAMES[month - 1]} budgets by` : `Left in your ${MONTH_NAMES[month - 1]} budgets`}</span>
          <strong className="hero-figure">
            <Money amount={Math.abs(left)} currency={currency} />
          </strong>
          <Bar pct={totalBudgeted ? (totalSpent / totalBudgeted) * 100 : 0} tone={left < 0 ? "over" : ""} />
          <span>
            {formatMoney(totalSpent, currency)} spent of {formatMoney(totalBudgeted, currency)}
          </span>
        </section>
      )}

      {items.length > 0 && (
        <ul className="list-group" aria-label="Budgets">
          {items.map((b) => {
            const limit = Number(b.limitAmount);
            const rawPct = (b.spent / limit) * 100;
            const spare = limit - b.spent;
            return (
              <li key={b.id} className="meter-row">
                <button type="button" className="meter-main" onClick={() => openEdit(b)} aria-label={`Change the ${b.category} budget`}>
                  <span className="meter-top">
                    <strong>{b.category}</strong>
                    <span>
                      {formatMoney(b.spent, currency)} of {formatMoney(limit, currency)}
                    </span>
                  </span>
                  <Bar pct={rawPct} tone={b.exceeded ? "over" : rawPct >= 80 ? "warn" : ""} label={`${Math.round(rawPct)}% used`} />
                  <span className={b.exceeded ? "meter-over" : "meter-note"}>
                    {b.exceeded
                      ? `Over by ${formatMoney(-spare, currency)}`
                      : `${formatMoney(spare, currency)} left${thisMonth && daysLeft > 1 && spare > 0 ? ` · ${formatMoney(Math.floor(spare / daysLeft), currency)} a day` : ""}`}
                  </span>
                </button>
                {b.exceeded && (
                  <span className="meter-steps">
                    <button type="button" className="chip" onClick={() => openEdit(b, roundUp(b.spent))}>
                      Raise it
                    </button>
                    <Link className="chip" to={payments(b.category)}>
                      See what it went on
                    </Link>
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {items.length === 0 && !error && (
        loading ? (
          <div className="hero-card skeleton" aria-hidden="true" style={{ height: 130 }} />
        ) : (
          <div className="empty-card">
            <strong>No budgets for {MONTH_NAMES[month - 1]} yet</strong>
            <p>Pick a category, like Food, and how much you want to spend on it. KoboPath tells you when you’re getting close.</p>
            {lastMonth.length > 0 && (
              <button type="button" className="btn btn-primary" onClick={copyLastMonth} disabled={copying}>
                {copying ? "Copying…" : `Use ${MONTH_NAMES[previous(month, year).month - 1]}’s budgets (${lastMonth.length})`}
              </button>
            )}
            <button type="button" className={`btn ${lastMonth.length ? "btn-secondary" : "btn-primary"}`} onClick={openForm}>
              Add a budget
            </button>
          </div>
        )
      )}

      {goals.length > 0 && (
        <>
          <div className="list-head">
            <h2>Goals</h2>
            <Link to="/goals">All goals ›</Link>
          </div>
          <div className="list-group">
            {goals.map((g) => {
              const pct = (Number(g.currentAmount) / Number(g.targetAmount)) * 100;
              return (
                <Link key={g.id} to="/goals" className="meter-row meter-main">
                  <span className="meter-top">
                    <strong>{g.name}</strong>
                    <span>{Math.round(pct)}%</span>
                  </span>
                  <Bar pct={pct} tone="goal" />
                  <span className="meter-note">
                    {formatMoney(g.currentAmount, currency)} of {formatMoney(g.targetAmount, currency)}
                  </span>
                </Link>
              );
            })}
          </div>
        </>
      )}

      {showForm && (
        <Modal
          title={editing ? `${editing.category}, ${MONTH_NAMES[month - 1]}` : `Add a budget for ${MONTH_NAMES[month - 1]}`}
          sheet
          onClose={() => {
            setShowForm(false);
            setFormError("");
          }}
        >
          <form className="modal-form" onSubmit={handleSubmit}>
            {formError && (
              <div className="banner banner-error" role="alert">
                {formError}
              </div>
            )}

            {!editing && (
            <label>
              Category
              <select
                value={form.category}
                onChange={(e) => setForm((f) => ({ ...f, category: e.target.value }))}
              >
                {availableCategories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            )}

            <label>
              <span>
                Monthly limit
                <HomeCurrencyTag />
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.limitAmount}
                onChange={(e) => setForm((f) => ({ ...f, limitAmount: e.target.value }))}
              />
            </label>

            <div className="modal-actions">
              {editing && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={saving}
                  onClick={() => {
                    setShowForm(false);
                    setPendingDelete(editing.id);
                  }}
                >
                  Remove
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving…" : "Save budget"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Remove budget"
          message="This budget will be removed for the selected month. Your transactions are not affected."
          confirmLabel="Remove"
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

export default Budgets;
