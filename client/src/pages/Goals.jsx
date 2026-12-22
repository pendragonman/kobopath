import { useEffect, useState } from "react";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { dayKey, formatMoney } from "../format";
import Banner from "../components/Banner";
import HomeCurrencyTag from "../components/HomeCurrencyTag";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import Money from "../components/Money";
import { Bar, PlanTabs, ScreenHead } from "../components/Screen";
import { IconPlus } from "../components/icons";

const IDEAS = ["Emergency fund", "Next rent", "New laptop", "School fees", "Travel home"];

// How much a month gets there by the target date.
function pace(target, current, date) {
  const now = new Date();
  const end = new Date(`${dayKey(date)}T12:00:00`);
  if (end < now) return { late: true };
  const months = Math.max(1, (end.getFullYear() - now.getFullYear()) * 12 + end.getMonth() - now.getMonth());
  return { monthly: Math.ceil((target - current) / months) };
}

const emptyForm = { name: "", targetAmount: "", targetDate: "" };

function Goals() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";

  const [items, setItems] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [adding, setAdding] = useState(null); // the goal money is going into
  const [amount, setAmount] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError("");

    api
      .get("/goals")
      .then((res) => {
        if (!cancelled) setItems(res.data.items);
      })
      .catch(() => {
        if (!cancelled) {
          setError("We couldn’t load your goals. Check your connection and try again.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      const payload = { name: form.name.trim(), targetAmount: parseFloat(form.targetAmount), targetDate: form.targetDate || null };
      if (editingId) await api.put(`/goals/${editingId}`, payload);
      else await api.post("/goals", payload);
      setShowForm(false);
      setForm(emptyForm);
      setReloadKey((k) => k + 1);
      notify(editingId ? "Goal updated" : "Goal created");
    } catch (err) {
      setFormError(err.response?.data?.error || "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await api.delete(`/goals/${pendingDelete}`);
      notify("Goal removed");
      setPendingDelete(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify(err.response?.data?.error || "Could not remove that goal", "error");
    } finally {
      setDeleting(false);
    }
  }

  async function handleContribute(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);
    try {
      await api.post(`/goals/${adding.id}/contribute`, { amount: parseFloat(amount) });
      setAdding(null);
      setReloadKey((k) => k + 1);
      notify(`Added to ${adding.name}`);
    } catch (err) {
      setFormError(err.response?.data?.error || "Couldn’t add that. Try again.");
    } finally {
      setSaving(false);
    }
  }

  function openCreate(name = "") {
    setEditingId(null);
    setForm({ ...emptyForm, name });
    setFormError("");
    setShowForm(true);
  }

  function openEdit(g) {
    setEditingId(g.id);
    setForm({ name: g.name, targetAmount: String(Number(g.targetAmount)), targetDate: g.targetDate ? dayKey(g.targetDate) : "" });
    setFormError("");
    setShowForm(true);
  }

  const saved = items.reduce((sum, g) => sum + Number(g.currentAmount), 0);
  const wanted = items.reduce((sum, g) => sum + Number(g.targetAmount), 0);

  return (
    <div className="screen">
      <ScreenHead title="Plan" actions={[{ label: "Add a goal", Icon: IconPlus, onClick: () => openCreate(), main: true }]} />
      <PlanTabs />

      <Banner>{error}</Banner>

      {items.length > 0 && (
        <section className="hero-card">
          <span>Saved towards your goals</span>
          <strong className="hero-figure">
            <Money amount={saved} currency={currency} />
          </strong>
          <Bar pct={wanted ? (saved / wanted) * 100 : 0} />
          <span>of {formatMoney(wanted, currency)}</span>
        </section>
      )}

      {items.length > 0 && (
        <ul className="list-group" aria-label="Goals">
          {items.map((g) => {
            const target = Number(g.targetAmount);
            const current = Number(g.currentAmount);
            const pct = target > 0 ? (current / target) * 100 : 0;
            const complete = target > 0 && current >= target;
            const plan = g.targetDate && !complete ? pace(target, current, g.targetDate) : null;
            const by = g.targetDate
              ? new Date(`${dayKey(g.targetDate)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })
              : "";
            return (
              <li key={g.id} className="meter-row">
                <button type="button" className="meter-main" onClick={() => openEdit(g)} aria-label={`Change ${g.name}`}>
                  <span className="meter-top">
                    <strong>{g.name}</strong>
                    <span>{Math.round(pct)}%</span>
                  </span>
                  <Bar pct={pct} tone="goal" />
                  <span className="meter-note">
                    {formatMoney(current, currency)} of {formatMoney(target, currency)}
                  </span>
                  {complete ? (
                    <span className="meter-done">You got there. Well done!</span>
                  ) : plan?.late ? (
                    <span className="meter-over">The date you set, {by}, has passed</span>
                  ) : plan ? (
                    <span className="meter-note">
                      {formatMoney(plan.monthly, currency)} a month gets you there by {by}
                    </span>
                  ) : null}
                </button>
                {!complete && (
                  <span className="meter-steps">
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        setAdding(g);
                        setAmount(plan?.monthly ? String(plan.monthly) : "");
                        setFormError("");
                      }}
                    >
                      Add money
                    </button>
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
            <strong>What are you saving for?</strong>
            <p>Name it, say how much, and KoboPath works out how much to put aside each month.</p>
            <div className="chip-row is-wrap">
              {IDEAS.map((idea) => (
                <button key={idea} type="button" className="chip" onClick={() => openCreate(idea)}>
                  {idea}
                </button>
              ))}
            </div>
            <button type="button" className="btn btn-primary" onClick={() => openCreate()}>
              Something else
            </button>
          </div>
        )
      )}

      {adding && (
        <Modal title={`Add to ${adding.name}`} onClose={() => setAdding(null)} sheet>
          <form className="modal-form" onSubmit={handleContribute}>
            {formError && (
              <div className="banner banner-error" role="alert">
                {formError}
              </div>
            )}
            <label>
              <span>
                Amount
                <HomeCurrencyTag />
              </span>
              <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={amount} onChange={(e) => setAmount(e.target.value)} />
            </label>
            <p className="muted">This keeps count of what you’ve set aside. It doesn’t move money in your bank.</p>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Adding…" : "Add money"}
            </button>
          </form>
        </Modal>
      )}

      {showForm && (
        <Modal
          title={editingId ? "Change goal" : "Add a goal"}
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

            <label>
              Name
              <input
                required
                placeholder='e.g. "Save for a laptop"'
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              />
            </label>

            <label>
              <span>
                Target amount
                <HomeCurrencyTag />
              </span>
              <input
                type="number"
                step="0.01"
                min="0"
                required
                value={form.targetAmount}
                onChange={(e) => setForm((f) => ({ ...f, targetAmount: e.target.value }))}
              />
            </label>

            <label>
              Target date (optional)
              <input
                type="date"
                value={form.targetDate}
                onChange={(e) => setForm((f) => ({ ...f, targetDate: e.target.value }))}
              />
            </label>

            <div className="modal-actions">
              {editingId && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  disabled={saving}
                  onClick={() => {
                    setShowForm(false);
                    setPendingDelete(editingId);
                  }}
                >
                  Remove
                </button>
              )}
              <button type="submit" className="btn btn-primary" disabled={saving}>
                {saving ? "Saving…" : "Save goal"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Remove goal"
          message="This savings goal will be permanently removed. That can’t be undone."
          confirmLabel="Remove"
          busy={deleting}
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
        />
      )}
    </div>
  );
}

export default Goals;
