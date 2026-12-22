import { useState } from "react";
import api from "../api";
import { useCategories } from "../context/CategoriesContext";
import { formatMoney, dayKey, dayName, todayKey } from "../format";
import HomeCurrencyTag from "./HomeCurrencyTag";
import Modal from "./Modal";
import ConfirmDialog from "./ConfirmDialog";
import { useToast } from "./Toast";
import { txTitle } from "./TxList";

// Add a payment (tx is null), change one, or delete it. onSaved runs after
// anything changed, and the caller reloads what it shows.
export function TxEditor({ tx = null, type = "EXPENSE", accounts, currency, onClose, onSaved }) {
  const { notify } = useToast();
  const { namesFor } = useCategories();
  const [form, setForm] = useState(() =>
    tx
      ? {
          type: tx.type,
          amount: String(tx.amount),
          category: tx.category,
          description: tx.description || "",
          date: dayKey(tx.date),
          accountId: tx.accountId || "",
        }
      : { type, amount: "", category: namesFor(type)[0] || "Other", description: "", date: todayKey(), accountId: accounts[0]?.id || "" }
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const set = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Switch to a category that fits the new type if needed.
  function setType(next) {
    setForm((f) => {
      const options = namesFor(next);
      return { ...f, type: next, category: options.includes(f.category) ? f.category : options[0] || "" };
    });
  }

  async function save(e) {
    e.preventDefault();
    setError("");
    setSaving(true);
    const payload = { ...form, amount: parseFloat(form.amount), accountId: form.accountId || null };
    // The day wasn't changed: keep the exact time the bank gave.
    if (tx && form.date === dayKey(tx.date)) payload.date = tx.date;
    try {
      if (tx) await api.put(`/transactions/${tx.id}`, payload);
      else await api.post("/transactions", payload);
      notify(tx ? "Payment updated" : "Payment added");
      onSaved();
      onClose();
    } catch (err) {
      setError(err.response?.data?.error || "Something went wrong");
      setSaving(false);
    }
  }

  if (deleting) return <TxDelete tx={tx} onCancel={() => setDeleting(false)} onDeleted={() => { onSaved(); onClose(); }} />;

  if (tx?.transferGroupId) {
    return (
      <Modal title="Transfer" onClose={onClose} closeOnBackdrop sheet>
        <p className="sheet-figure">{formatMoney(tx.amount, currency)}</p>
        <p className="muted">
          {txTitle(tx)}
          {tx.account?.name ? ` · ${tx.account.name}` : ""} · {dayName(dayKey(tx.date))}. Moving money between your own accounts
          doesn’t count as income or spending.
        </p>
        <button type="button" className="btn btn-danger-outline" onClick={() => setDeleting(true)}>
          Delete transfer
        </button>
      </Modal>
    );
  }

  return (
    <Modal title={tx ? txTitle(tx) : "Add a payment"} onClose={onClose} sheet>
      <form className="modal-form" onSubmit={save}>
        {error && (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        )}

        <div className="pick-two" role="group" aria-label="Type">
          {[["EXPENSE", "Money out"], ["INCOME", "Money in"]].map(([value, label]) => (
            <button key={value} type="button" aria-pressed={form.type === value} onClick={() => setType(value)}>
              {label}
            </button>
          ))}
        </div>

        <label>
          <span>
            Amount
            <HomeCurrencyTag />
          </span>
          <input type="number" inputMode="decimal" step="0.01" min="0" required value={form.amount} onChange={set("amount")} />
        </label>

        <label>
          Category
          <select value={form.category} onChange={set("category")}>
            {namesFor(form.type, form.category).map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </label>

        {accounts.length > 0 && (
          <label>
            Account
            <select value={form.accountId} onChange={set("accountId")}>
              <option value="">No account</option>
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label>
          Date
          <input type="date" required value={form.date} onChange={set("date")} />
        </label>

        <label>
          Description (optional)
          <input type="text" maxLength={200} value={form.description} onChange={set("description")} />
        </label>

        <div className="modal-actions">
          {tx && (
            <button type="button" className="btn btn-danger-outline" onClick={() => setDeleting(true)} disabled={saving}>
              Delete
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? "Saving…" : tx ? "Save changes" : "Add payment"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function TxDelete({ tx, onCancel, onDeleted }) {
  const { notify } = useToast();
  const [busy, setBusy] = useState(false);
  const transfer = Boolean(tx.transferGroupId);

  async function confirm() {
    setBusy(true);
    try {
      await api.delete(`/transactions/${tx.id}`);
      notify(transfer ? "Transfer deleted" : "Payment deleted");
      onDeleted();
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t delete that. Try again.", "error");
      setBusy(false);
    }
  }

  return (
    <ConfirmDialog
      title={transfer ? "Delete transfer?" : `Delete ${txTitle(tx)}?`}
      message={
        transfer
          ? "Both sides of this transfer will be removed, and the balances of both accounts go back to what they were."
          : "This payment will be removed for good, and the account balance will update."
      }
      confirmLabel="Delete"
      busy={busy}
      onConfirm={confirm}
      onCancel={onCancel}
    />
  );
}
