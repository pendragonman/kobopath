import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney, formatMoneyShort, haveAndOwe, todayKey } from "../format";
import { flyCard, lessMotion } from "../motion";
import Banner from "../components/Banner";
import HomeCurrencyTag from "../components/HomeCurrencyTag";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import Money from "../components/Money";
import MoneyCount from "../components/MoneyCount";
import { ScreenHead, MenuList, MenuSheet } from "../components/Screen";
import { TxRow } from "../components/TxList";
import { accountColour } from "../components/AccountCards";
import { IconArchive, IconEdit, IconImport, IconMore, IconPlus, IconTransactions, IconTrash, IconTrend } from "../components/icons";

const ACCOUNT_TYPES = [
  { value: "BANK", label: "Bank account" },
  { value: "CASH", label: "Cash" },
  { value: "CARD", label: "Card" },
  { value: "WALLET", label: "Mobile wallet" },
  { value: "SAVINGS", label: "Savings" },
  { value: "INVESTMENT", label: "Investment" },
  { value: "LOAN", label: "Loan or debt" },
];

// Loans are stored with a negative balance (money owed) but entered as the
// positive amount you owe, which is how people think about them.
const isLoan = (type) => type === "LOAN";

const TYPE_LABELS = Object.fromEntries(ACCOUNT_TYPES.map((t) => [t.value, t.label]));

function emptyAccount() {
  return { name: "", type: "BANK", openingBalance: "", claimUnassigned: false };
}

function emptyTransfer(accounts = []) {
  return {
    fromAccountId: accounts[0]?.id || "",
    toAccountId: accounts[1]?.id || "",
    amount: "",
    date: todayKey(),
    description: "",
  };
}

const bankStyle = (account) => ({ "--bank": accountColour(account.name) });

function CardFace({ account, children }) {
  return (
    <>
      <span className="wallet-top">
        <strong>{account.name}</strong>
        <strong>{children}</strong>
      </span>
      <span className="wallet-type">{TYPE_LABELS[account.type] || account.type}</span>
    </>
  );
}

// A card in the stack. It bumps when its balance changes (a new alert).
function WalletCard({ account, currency, index, out, onOpen }) {
  const ref = useRef(null);
  const balance = useRef(account.balance);
  useEffect(() => {
    if (balance.current === account.balance) return;
    balance.current = account.balance;
    if (lessMotion()) return;
    ref.current?.animate?.(
      [{ transform: "none" }, { transform: "translateY(-12px) scale(1.03)", offset: 0.35 }, { transform: "none" }],
      { duration: 650, easing: "cubic-bezier(0.3, 0.7, 0.3, 1)" }
    );
  }, [account.balance]);

  return (
    <li className={out ? "is-out" : ""} style={{ "--i": Math.min(index, 8) }}>
      <button type="button" className="wallet-card" ref={ref} style={bankStyle(account)} onClick={() => onOpen(ref.current)}>
        <CardFace account={account}>
          <MoneyCount amount={account.balance} currency={currency} />
        </CardFace>
      </button>
    </li>
  );
}

// One account: its balance, latest payments, and everything you can do to it.
// from: the card it was opened from. That card flies out of the stack into
// the sheet, and back when it's closed.
function AccountSheet({ account, currency, from, canTransfer, onClosing, onClose, onEdit, onTransfer, onArchive, onDelete }) {
  const navigate = useNavigate();
  const cardRef = useRef(null);
  const stopFlight = useRef(null);
  const leaving = useRef(false);
  const [landed, setLanded] = useState(() => !from || lessMotion());
  const [closing, setClosing] = useState(false);

  useLayoutEffect(() => {
    if (from?.isConnected && cardRef.current && !lessMotion()) {
      stopFlight.current = flyCard(from, cardRef.current, () => setLanded(true));
    }
    return () => stopFlight.current?.();
  }, [from]);

  const close = useCallback(() => {
    if (leaving.current) return;
    if (lessMotion() || !cardRef.current) {
      onClose();
      return;
    }
    leaving.current = true;
    setClosing(true);
    onClosing();
    stopFlight.current?.();
    if (from?.isConnected) {
      stopFlight.current = flyCard(cardRef.current, from, onClose, 360);
      setLanded(false);
    } else {
      const timer = setTimeout(onClose, 240);
      stopFlight.current = () => clearTimeout(timer);
    }
  }, [from, onClose, onClosing]);
  const [items, setItems] = useState(null);
  useEffect(() => {
    let cancelled = false;
    api
      .get("/transactions", { params: { accountId: account.id, page: 1, pageSize: 4 } })
      .then((res) => !cancelled && setItems(res.data.items))
      .catch(() => !cancelled && setItems([]));
    return () => {
      cancelled = true;
    };
  }, [account.id]);
  const all = `/transactions?account=${account.id}`;

  return (
    <Modal title={account.name} onClose={close} closing={closing} closeOnBackdrop sheet>
      <div>
        <div className={`wallet-card is-full${landed ? "" : " is-away"}`} ref={cardRef} style={bankStyle(account)}>
          <CardFace account={account}>
            <Money amount={Math.abs(account.balance)} currency={currency} sign={account.balance < 0 ? "−" : ""} />
          </CardFace>
        </div>
        <p className="muted sheet-since">
          Started with {account.openingBalance < 0 ? "−" : ""}
          {formatMoney(Math.abs(account.openingBalance), currency)}, {account.movement < 0 ? "down" : "up"}{" "}
          {formatMoney(Math.abs(account.movement), currency)} since
        </p>
      </div>
      {/* Holds the space, so the sheet doesn't jump when they arrive. */}
      {items === null && account.movement !== 0 && (
        <div className="sheet-loading" aria-hidden="true">
          {[0, 1, 2, 3].map((n) => (
            <span className="skeleton" key={n} />
          ))}
        </div>
      )}
      {items?.length > 0 && (
        <div>
          <ul className="list-group tx-list">
            {items.map((t) => (
              <TxRow key={t.id} t={{ ...t, account: null }} currency={currency} onOpen={() => navigate(all)} showDate />
            ))}
          </ul>
          <Link to={all} className="sheet-link">
            See all payments ›
          </Link>
        </div>
      )}
      {items?.length === 0 && <p className="muted">No payments here yet. Bank alerts and imports for it will show up.</p>}
      <MenuList
        onPick={onClose}
        items={[
          !account.archived && canTransfer && { label: "Transfer from here", Icon: IconTransactions, onClick: onTransfer },
          { label: "Edit name, type or starting balance", Icon: IconEdit, onClick: onEdit },
          { label: account.archived ? "Bring back" : "Archive", note: account.archived ? "Count it in your total again" : "Hide it and leave it out of your total", Icon: IconArchive, onClick: onArchive },
          { label: "Delete", note: "Its payments are kept", Icon: IconTrash, onClick: onDelete, danger: true },
        ]}
      />
    </Modal>
  );
}

function Accounts() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";

  const [data, setData] = useState({ items: [], unassignedCount: 0 });
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(emptyAccount);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);

  const [transferOpen, setTransferOpen] = useState(false);
  const [transfer, setTransfer] = useState(() => emptyTransfer());
  const [transferError, setTransferError] = useState("");
  const [transferring, setTransferring] = useState(false);

  const [openId, setOpenId] = useState(null);
  const [openFrom, setOpenFrom] = useState(null); // the card that was tapped
  const [closing, setClosing] = useState(false);
  const closeSheet = useCallback(() => {
    setOpenId(null);
    setOpenFrom(null);
    setClosing(false);
  }, []);
  const startClosing = useCallback(() => setClosing(true), []);
  const [menu, setMenu] = useState(false);
  const [sorting, setSorting] = useState(false);
  const [claimTo, setClaimTo] = useState("");
  const [claiming, setClaiming] = useState(false);
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setListError("");

    api
      .get("/accounts")
      .then((res) => {
        if (!cancelled) setData(res.data);
      })
      .catch(() => {
        if (!cancelled) {
          setListError("We couldn’t load your accounts. Check your connection and try again.");
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // A bank alert or the assistant changed something: refresh the balances.
  useEffect(() => {
    const reload = () => setReloadKey((key) => key + 1);
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  const accounts = data.items;
  const activeAccounts = accounts.filter((a) => !a.archived);
  const { have, owe } = haveAndOwe(activeAccounts);

  // Put every unlinked transaction into an existing account.
  async function claimInto() {
    if (!claimTo) return;
    setClaiming(true);
    try {
      const res = await api.post(`/accounts/${claimTo}/claim-unassigned`);
      const name = data.items.find((a) => a.id === claimTo)?.name;
      notify(`Moved ${res.data.claimed} transaction${res.data.claimed === 1 ? "" : "s"} to ${name}`);
      setClaimTo("");
      setSorting(false);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t move them. Try again.", "error");
    } finally {
      setClaiming(false);
    }
  }

  function openCreate() {
    setEditingId(null);
    setForm({ ...emptyAccount(), claimUnassigned: accounts.length === 0 });
    setFormError("");
    setFormOpen(true);
  }

  function openEdit(account) {
    setEditingId(account.id);
    setForm({
      name: account.name,
      type: account.type,
      openingBalance: String(isLoan(account.type) ? Math.abs(account.openingBalance) : account.openingBalance),
      claimUnassigned: false,
    });
    setFormError("");
    setFormOpen(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setFormError("");
    setSaving(true);

    const payload = {
      name: form.name.trim(),
      type: form.type,
      openingBalance: (() => {
        const value = form.openingBalance === "" ? 0 : parseFloat(form.openingBalance);
        return isLoan(form.type) ? -Math.abs(value) : value;
      })(),
    };

    try {
      if (editingId) {
        await api.put(`/accounts/${editingId}`, payload);
        notify("Account updated");
      } else {
        const res = await api.post("/accounts", {
          ...payload,
          claimUnassigned: form.claimUnassigned,
        });
        const claimed = res.data.claimed || 0;
        notify(
          claimed > 0
            ? `Account added — ${claimed} transaction${claimed === 1 ? "" : "s"} linked to it`
            : "Account added"
        );
      }
      setFormOpen(false);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setFormError(err.response?.data?.error || "Something went wrong");
    } finally {
      setSaving(false);
    }
  }

  async function toggleArchived(account) {
    try {
      await api.put(`/accounts/${account.id}`, { archived: !account.archived });
      notify(account.archived ? "Account restored" : "Account archived");
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify(err.response?.data?.error || "Could not update that account", "error");
    }
  }

  async function confirmDelete() {
    setDeleting(true);
    try {
      await api.delete(`/accounts/${pendingDelete}`);
      notify("Account deleted — its transactions are now unassigned");
      setPendingDelete(null);
      setReloadKey((k) => k + 1);
    } catch (err) {
      notify(err.response?.data?.error || "Could not delete that account", "error");
    } finally {
      setDeleting(false);
    }
  }

  // From Home: /accounts?transfer=1, or /accounts?open=<id> for one account.
  const [searchParams] = useSearchParams();
  const wantOpen = searchParams.get("open");
  useEffect(() => {
    if (wantOpen) setOpenId(wantOpen);
  }, [wantOpen]);
  const [transferFromLink, setTransferFromLink] = useState(false);
  useEffect(() => {
    if (transferFromLink || !searchParams.get("transfer") || loading || activeAccounts.length < 2) return;
    setTransferFromLink(true);
    openTransfer();
  }, [searchParams, loading, activeAccounts.length, transferFromLink]); // eslint-disable-line react-hooks/exhaustive-deps

  function openTransfer(fromId) {
    // The account it starts from goes first; the next one is the suggestion.
    const from = activeAccounts.find((a) => a.id === fromId);
    setTransfer(emptyTransfer(from ? [from, ...activeAccounts.filter((a) => a !== from)] : activeAccounts));
    setTransferError("");
    setTransferOpen(true);
  }

  async function handleTransfer(e) {
    e.preventDefault();
    setTransferError("");
    setTransferring(true);
    try {
      await api.post("/accounts/transfer", {
        ...transfer,
        amount: parseFloat(transfer.amount),
      });
      notify("Transfer recorded");
      setTransferOpen(false);
      setReloadKey((k) => k + 1);
    } catch (err) {
      setTransferError(err.response?.data?.error || "Something went wrong");
    } finally {
      setTransferring(false);
    }
  }

  const fromAccount = accounts.find((a) => a.id === transfer.fromAccountId);
  const toAccount = accounts.find((a) => a.id === transfer.toAccountId);
  const opened = accounts.find((a) => a.id === openId);
  const archived = accounts.filter((a) => a.archived);
  const deleteTarget = accounts.find((a) => a.id === pendingDelete);

  return (
    <div className="screen">
      <ScreenHead
        title="Accounts"
        actions={[
          { label: "More", Icon: IconMore, onClick: () => setMenu(true) },
          { label: "Add an account", Icon: IconPlus, onClick: openCreate, main: true },
        ]}
      />

      <Banner>{listError}</Banner>

      {activeAccounts.length > 0 && (
        <div className="acct-total">
          <span>Everything you have</span>
          <strong>
            <MoneyCount amount={have} currency={currency} />
          </strong>
          {owe > 0 && <span className="acct-total-owe">You owe {formatMoneyShort(owe, currency)}</span>}
        </div>
      )}

      {loading && accounts.length === 0 && !listError && <div className="wallet-card skeleton" aria-hidden="true" />}

      {!loading && accounts.length === 0 && !listError && (
        <div className="empty-card">
          <strong>Add your first account</strong>
          <p>Your bank, wallet or cash, with what’s in it now. New banks are also added by themselves when an alert comes in.</p>
          <button type="button" className="btn btn-primary" onClick={openCreate}>
            Add an account
          </button>
        </div>
      )}

      {activeAccounts.length > 0 && (
        <ul className={`wallet${opened && openFrom && !closing ? " is-picked" : ""}`}>
          {activeAccounts.map((account, index) => (
            <WalletCard
              key={account.id}
              account={account}
              currency={currency}
              index={index}
              out={Boolean(openFrom) && openId === account.id}
              onOpen={(card) => {
                setOpenFrom(card);
                setOpenId(account.id);
              }}
            />
          ))}
        </ul>
      )}

      {data.unassignedCount > 0 && (
        <div className="task-card">
          <span className="list-text">
            <strong>
              {data.unassignedCount} payment{data.unassignedCount === 1 ? "" : "s"} to sort
            </strong>
            <span>They’re not in any account yet</span>
          </span>
          <button type="button" className="btn btn-primary btn-small" onClick={() => setSorting(true)}>
            Sort
          </button>
        </div>
      )}

      {archived.length > 0 && (
        <>
          <h2 className="day-head">
            <span>Archived</span>
          </h2>
          <div className="list-group">
            {archived.map((account) => (
              <button type="button" className="list-row" key={account.id} onClick={() => setOpenId(account.id)}>
                <span className="list-text">
                  <strong>{account.name}</strong>
                  <span>Not counted in your total</span>
                </span>
                <span className="list-amount">
                  <Money amount={Math.abs(account.balance)} currency={currency} sign={account.balance < 0 ? "−" : ""} />
                </span>
              </button>
            ))}
          </div>
        </>
      )}

      {menu && (
        <MenuSheet
          title="Accounts"
          onClose={() => setMenu(false)}
          items={[
            activeAccounts.length > 1 && { label: "Transfer", note: "Move money between your accounts", Icon: IconTransactions, onClick: () => openTransfer() },
            { label: "Net worth", note: "What you own minus what you owe", Icon: IconTrend, to: "/net-worth" },
            { label: "Import a statement", note: "PDF, Excel or CSV", Icon: IconImport, to: "/import" },
          ]}
        />
      )}

      {opened && (
        <AccountSheet
          account={opened}
          currency={currency}
          from={openFrom}
          canTransfer={activeAccounts.length > 1}
          onClosing={startClosing}
          onClose={closeSheet}
          onEdit={() => openEdit(opened)}
          onTransfer={() => openTransfer(opened.id)}
          onArchive={() => toggleArchived(opened)}
          onDelete={() => setPendingDelete(opened.id)}
        />
      )}

      {sorting && (
        <Modal title={`${data.unassignedCount} payment${data.unassignedCount === 1 ? "" : "s"} to sort`} onClose={() => setSorting(false)} closeOnBackdrop sheet>
          <div className="modal-form">
            {activeAccounts.length > 0 && (
              <>
                <label>
                  Put them all in
                  <select value={claimTo} onChange={(e) => setClaimTo(e.target.value)}>
                    <option value="">Choose an account…</option>
                    {activeAccounts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                      </option>
                    ))}
                  </select>
                </label>
                <button type="button" className="btn btn-primary" onClick={claimInto} disabled={!claimTo || claiming}>
                  {claiming ? "Moving…" : "Move them"}
                </button>
              </>
            )}
            <MenuList
              onPick={() => setSorting(false)}
              items={[
                { label: "Look through them first", note: "Move or delete them one by one", Icon: IconTransactions, to: "/transactions?account=unassigned" },
                { label: "Put them in a new account", Icon: IconPlus, onClick: openCreate },
              ]}
            />
          </div>
        </Modal>
      )}

      {formOpen && (
        <Modal
          title={editingId ? "Edit account" : "Add account"}
          onClose={() => {
            setFormOpen(false);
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
                type="text"
                value={form.name}
                onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
                placeholder="e.g. GTBank current"
                required
                autoFocus
              />
            </label>

            <label>
              Type
              <select value={form.type} onChange={(e) => setForm((f) => ({ ...f, type: e.target.value }))}>
                {ACCOUNT_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </label>

            <label>
              <span>
                {isLoan(form.type) ? "Amount you owe" : "Starting balance"}
                <HomeCurrencyTag />
              </span>
              <input
                type="number"
                step="0.01"
                min={isLoan(form.type) ? "0" : undefined}
                value={form.openingBalance}
                onChange={(e) => setForm((f) => ({ ...f, openingBalance: e.target.value }))}
                placeholder="0.00"
              />
              {isLoan(form.type) && (
                <span className="field-hint">
                  Record repayments as transfers from your bank account into this loan.
                </span>
              )}
              {form.type === "CARD" && (
                <span className="field-hint">
                  For a credit card, enter what you owe as a negative number.
                </span>
              )}
            </label>

            {!editingId && data.unassignedCount > 0 && (
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={form.claimUnassigned}
                  onChange={(e) => setForm((f) => ({ ...f, claimUnassigned: e.target.checked }))}
                />
                Move my {data.unassignedCount} unassigned transaction
                {data.unassignedCount === 1 ? "" : "s"} into this account
              </label>
            )}

            <div className="modal-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => setFormOpen(false)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" type="submit" disabled={saving}>
                {saving ? "Saving…" : editingId ? "Save changes" : "Add account"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {transferOpen && (
        <Modal
          title="Transfer between accounts"
          onClose={() => {
            setTransferOpen(false);
            setTransferError("");
          }}
        >
          <form className="modal-form" onSubmit={handleTransfer}>
            {transferError && (
              <div className="banner banner-error" role="alert">
                {transferError}
              </div>
            )}

            <label>
              From
              <select
                value={transfer.fromAccountId}
                onChange={(e) => setTransfer((t) => ({ ...t, fromAccountId: e.target.value }))}
                required
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>

            <label>
              To
              <select
                value={transfer.toAccountId}
                onChange={(e) => setTransfer((t) => ({ ...t, toAccountId: e.target.value }))}
                required
              >
                {activeAccounts.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
            </label>

            {transfer.fromAccountId === transfer.toAccountId && (
              <p className="muted">Choose two different accounts.</p>
            )}

            <label>
              <span>
                Amount
                <HomeCurrencyTag />
              </span>
              <input
                type="number"
                step="0.01"
                min="0.01"
                value={transfer.amount}
                onChange={(e) => setTransfer((t) => ({ ...t, amount: e.target.value }))}
                required
              />
            </label>

            <label>
              Date
              <input
                type="date"
                value={transfer.date}
                onChange={(e) => setTransfer((t) => ({ ...t, date: e.target.value }))}
                required
              />
            </label>

            <label>
              Note <span className="muted">(optional)</span>
              <input
                type="text"
                value={transfer.description}
                onChange={(e) => setTransfer((t) => ({ ...t, description: e.target.value }))}
                placeholder="e.g. Monthly savings"
              />
            </label>

            {fromAccount && toAccount && transfer.fromAccountId !== transfer.toAccountId && (
              <p className="muted">
                Moves money from {fromAccount.name} to {toAccount.name}. Transfers don’t count as
                income or spending.
              </p>
            )}

            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={() => setTransferOpen(false)}>
                Cancel
              </button>
              <button
                className="btn btn-primary"
                type="submit"
                disabled={transferring || transfer.fromAccountId === transfer.toAccountId}
              >
                {transferring ? "Transferring…" : "Transfer"}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <ConfirmDialog
          title="Delete account"
          confirmLabel="Delete account"
          onConfirm={confirmDelete}
          onCancel={() => setPendingDelete(null)}
          busy={deleting}
        >
          <p>
            <strong>{deleteTarget?.name}</strong> will be removed. Its transactions are kept and
            become unassigned — no spending history is deleted.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default Accounts;
