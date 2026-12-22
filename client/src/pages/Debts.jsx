import { useCallback, useEffect, useState } from "react";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { dayName, formatMoney, todayKey } from "../format";
import Banner from "../components/Banner";
import HomeCurrencyTag from "../components/HomeCurrencyTag";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import Money from "../components/Money";
import { Bar, MenuList, PlanTabs, ScreenHead } from "../components/Screen";
import { IconEdit, IconPlus, IconTrash } from "../components/icons";

const owes = (d) => d.direction === "I_OWE";
const emptyForm = (direction = "OWED_TO_ME") => ({ direction, person: "", amount: "", dueDate: "", note: "" });

function dueWords(d) {
  if (!d.dueDate) return "No due date";
  if (d.daysUntil === 0) return "Due today";
  if (d.daysUntil === 1) return "Due tomorrow";
  if (d.daysUntil < 0) return `${-d.daysUntil} day${d.daysUntil === -1 ? "" : "s"} late`;
  return `Due in ${d.daysUntil} days, ${dayName(d.dueDate)}`;
}

const FormError = ({ children }) =>
  children ? (
    <div className="banner banner-error" role="alert">
      {children}
    </div>
  ) : null;

function DebtRow({ debt, currency, onOpen, onPay }) {
  return (
    <li className="meter-row">
      <button type="button" className="meter-main" onClick={onOpen} aria-label={`Open ${debt.person}`}>
        <span className="meter-top">
          <strong>{debt.person}</strong>
          <strong>{formatMoney(debt.settled ? debt.amount : debt.left, currency)}</strong>
        </span>
        {debt.paid > 0 && !debt.settled && <Bar pct={(debt.paid / debt.amount) * 100} tone="goal" />}
        <span className="meter-note">
          {[debt.paid > 0 && !debt.settled && `${formatMoney(debt.paid, currency)} of ${formatMoney(debt.amount, currency)} paid`, debt.note].filter(Boolean).join(" · ")}
        </span>
        {debt.settled ? (
          <span className="meter-done">Fully paid</span>
        ) : (
          <span className={debt.dueDate && debt.daysUntil <= 0 ? "meter-over" : "meter-note"}>{dueWords(debt)}</span>
        )}
      </button>
      {!debt.settled && (
        <span className="meter-steps">
          <button type="button" className="chip" onClick={onPay}>
            {owes(debt) ? "I paid some" : "They paid me"}
          </button>
        </span>
      )}
    </li>
  );
}

// Who owes the person, who they owe, how much is left and when it's due.
function Debts() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";

  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState(null); // { id?, direction, person, … }
  const [paying, setPaying] = useState(null); // { debt, amount, date }
  const [removing, setRemoving] = useState(null);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(
    () =>
      api
        .get("/debts")
        .then((res) => {
          setData(res.data);
          setError("");
        })
        .catch((err) => setError(err.response?.data?.error || "We couldn’t load your debts. Check your connection and try again.")),
    []
  );
  useEffect(() => {
    load();
  }, [load]);

  // Saves one change, then refreshes the list and the notes on Home.
  async function save(request, done, fallback, onError = setFormError) {
    setSaving(true);
    setFormError("");
    try {
      const res = await request();
      await load();
      window.dispatchEvent(new Event("kobopath:transactions-changed"));
      done(res.data);
    } catch (err) {
      onError(err.response?.data?.error || fallback);
    } finally {
      setSaving(false);
    }
  }

  function submitDebt(e) {
    e.preventDefault();
    const body = {
      direction: form.direction,
      person: form.person,
      amount: parseFloat(form.amount),
      dueDate: form.dueDate || null,
      note: form.note.trim() || null,
    };
    save(
      () => (form.id ? api.put(`/debts/${form.id}`, body) : api.post("/debts", body)),
      () => {
        notify(form.id ? "Saved" : "Debt added");
        setForm(null);
      },
      "Couldn’t save that. Try again."
    );
  }

  function submitPayment(e) {
    e.preventDefault();
    const { debt } = paying;
    save(
      () => api.post(`/debts/${debt.id}/payments`, { amount: parseFloat(paying.amount), date: paying.date }),
      ({ debt: now }) => {
        notify(now.settled ? `All paid. ${debt.person} is settled 🎉` : `Recorded. ${formatMoney(now.left, currency)} left`);
        setPaying(null);
      },
      "Couldn’t record that. Try again."
    );
  }

  const undoPayment = (debt, payment) =>
    save(
      () => api.delete(`/debts/${debt.id}/payments/${payment.id}`),
      () => notify("Payment removed"),
      "Couldn’t remove that. Try again.",
      (message) => notify(message, "error")
    );

  const confirmRemove = () =>
    save(
      () => api.delete(`/debts/${removing.id}`),
      () => {
        notify("Debt removed");
        setRemoving(null);
      },
      "Couldn’t remove that. Try again.",
      (message) => notify(message, "error")
    );

  const startForm = (value) => {
    setFormError("");
    setForm(value);
  };
  const startPayment = (debt) => {
    setFormError("");
    setPaying({ debt, amount: String(debt.left), date: todayKey() });
  };

  const items = data?.items || [];
  const groups = [
    { title: "They owe you", list: items.filter((d) => !d.settled && !owes(d)) },
    { title: "You owe", list: items.filter((d) => !d.settled && owes(d)) },
    { title: "Paid up", list: items.filter((d) => d.settled) },
  ].filter((g) => g.list.length);
  const opened = items.find((d) => d.id === openId);

  return (
    <div className="screen">
      <ScreenHead title="Plan" actions={[{ label: "Add a debt", Icon: IconPlus, onClick: () => startForm(emptyForm()), main: true }]} />
      <PlanTabs />

      <Banner>{error}</Banner>

      {!data && !error && <div className="hero-card skeleton" aria-hidden="true" style={{ height: 110 }} />}

      {data && items.length === 0 && (
        <div className="empty-card">
          <strong>Lent or borrowed money?</strong>
          <p>Write down who and how much. KoboPath keeps count of what’s left and reminds you when it’s due.</p>
          <div className="chip-row is-wrap">
            <button type="button" className="btn btn-primary" onClick={() => startForm(emptyForm("OWED_TO_ME"))}>
              Someone owes me
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => startForm(emptyForm("I_OWE"))}>
              I owe someone
            </button>
          </div>
        </div>
      )}

      {items.length > 0 && (
        <section className="hero-card debt-totals">
          <div>
            <span>Owed to you</span>
            <strong>
              <Money amount={data.totals.owedToMe} currency={currency} />
            </strong>
          </div>
          <div>
            <span>You owe</span>
            <strong>
              <Money amount={data.totals.iOwe} currency={currency} />
            </strong>
          </div>
        </section>
      )}

      {groups.map((g) => (
        <section key={g.title}>
          <h2 className="day-head">
            <span>{g.title}</span>
          </h2>
          <ul className="list-group" aria-label={g.title}>
            {g.list.map((d) => (
              <DebtRow key={d.id} debt={d} currency={currency} onOpen={() => setOpenId(d.id)} onPay={() => startPayment(d)} />
            ))}
          </ul>
        </section>
      ))}

      {opened && (
        <Modal title={opened.person} onClose={() => setOpenId(null)} closeOnBackdrop sheet>
          <div>
            <p className="sheet-figure">
              <Money amount={opened.left} currency={currency} />
            </p>
            <p className="muted sheet-text">
              {opened.settled ? "Fully paid" : `left, ${owes(opened) ? "you owe them" : "they owe you"}`} · {formatMoney(opened.amount, currency)} in all
              {opened.settled ? "" : ` · ${dueWords(opened)}`}
              {opened.note ? ` · ${opened.note}` : ""}
            </p>
          </div>
          {!opened.settled && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setOpenId(null);
                startPayment(opened);
              }}
            >
              {owes(opened) ? "Record what I paid" : "Record what they paid"}
            </button>
          )}
          {opened.payments.length > 0 && (
            <ul className="list-group" aria-label="Payments">
              {opened.payments.map((p) => (
                <li key={p.id} className="list-row is-static">
                  <span className="list-text">
                    <strong>{formatMoney(p.amount, currency)}</strong>
                    <span>{dayName(p.date)}</span>
                  </span>
                  <button type="button" className="chip" disabled={saving} onClick={() => undoPayment(opened, p)} aria-label={`Remove the ${formatMoney(p.amount, currency)} payment`}>
                    Remove
                  </button>
                </li>
              ))}
            </ul>
          )}
          <MenuList
            onPick={() => setOpenId(null)}
            items={[
              {
                label: "Change name, amount or due date",
                Icon: IconEdit,
                onClick: () =>
                  startForm({ id: opened.id, direction: opened.direction, person: opened.person, amount: String(opened.amount), dueDate: opened.dueDate || "", note: opened.note || "" }),
              },
              { label: "Remove", note: "Deletes it and its payments", Icon: IconTrash, onClick: () => setRemoving(opened), danger: true },
            ]}
          />
        </Modal>
      )}

      {paying && (
        <Modal title={owes(paying.debt) ? `Paid to ${paying.debt.person}` : `Paid by ${paying.debt.person}`} onClose={() => setPaying(null)} sheet>
          <form className="modal-form" onSubmit={submitPayment}>
            <FormError>{formError}</FormError>
            <label>
              <span>
                How much?
                <HomeCurrencyTag />
              </span>
              <input
                type="number"
                inputMode="decimal"
                step="0.01"
                min="0.01"
                max={paying.debt.left}
                required
                value={paying.amount}
                onChange={(e) => setPaying((p) => ({ ...p, amount: e.target.value }))}
              />
            </label>
            <label>
              When?
              <input type="date" required max={todayKey()} value={paying.date} onChange={(e) => setPaying((p) => ({ ...p, date: e.target.value }))} />
            </label>
            <p className="muted">This only keeps count of the debt. It doesn’t move money or change your account balances.</p>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </form>
        </Modal>
      )}

      {form && (
        <Modal title={form.id ? "Change debt" : "Add a debt"} onClose={() => setForm(null)} sheet>
          <form className="modal-form" onSubmit={submitDebt}>
            <FormError>{formError}</FormError>
            <div className="pick-two" role="group" aria-label="Who owes who">
              {[
                ["OWED_TO_ME", "They owe me"],
                ["I_OWE", "I owe them"],
              ].map(([value, label]) => (
                <button key={value} type="button" aria-pressed={form.direction === value} onClick={() => setForm((f) => ({ ...f, direction: value }))}>
                  {label}
                </button>
              ))}
            </div>
            <label>
              Who?
              <input required maxLength={60} placeholder="e.g. Kemi" value={form.person} onChange={(e) => setForm((f) => ({ ...f, person: e.target.value }))} />
            </label>
            <label>
              <span>
                How much in all?
                <HomeCurrencyTag />
              </span>
              <input type="number" inputMode="decimal" step="0.01" min="0.01" required value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} />
            </label>
            <label>
              Due date (optional)
              <input type="date" value={form.dueDate} onChange={(e) => setForm((f) => ({ ...f, dueDate: e.target.value }))} />
            </label>
            <label>
              What for? (optional)
              <input maxLength={120} placeholder="e.g. Rent" value={form.note} onChange={(e) => setForm((f) => ({ ...f, note: e.target.value }))} />
            </label>
            <p className="muted">With a due date, KoboPath reminds you by email and in the bell at the top.</p>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? "Saving…" : "Save"}
            </button>
          </form>
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title={`Remove ${removing.person}?`}
          message="This debt and its payments will be deleted. That can’t be undone."
          confirmLabel="Remove"
          busy={saving}
          onConfirm={confirmRemove}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

export default Debts;
