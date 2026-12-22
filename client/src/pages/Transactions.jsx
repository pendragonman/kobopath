import { useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney, dayKey, dayName, monthRange, todayKey } from "../format";
import { useCategories } from "../context/CategoriesContext";
import Banner from "../components/Banner";
import Modal from "../components/Modal";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { ScreenHead, MenuSheet } from "../components/Screen";
import { TxRow } from "../components/TxList";
import { TxEditor, TxDelete } from "../components/TxEditor";
import { IconCheck, IconDatabase, IconFilter, IconImport, IconMore, IconPlus, IconSearch, IconTag } from "../components/icons";

const PAGE_SIZE = 30;
const NO_FILTERS = { type: "", category: "", search: "", from: "", to: "", accountId: "" };

// Quick date ranges for the filter sheet.
function ranges() {
  const now = new Date();
  const last = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const weekAgo = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6);
  const two = (n) => String(n).padStart(2, "0");
  return [
    { label: "Last 7 days", from: `${weekAgo.getFullYear()}-${two(weekAgo.getMonth() + 1)}-${two(weekAgo.getDate())}`, to: todayKey() },
    { label: "This month", ...monthRange(now.getMonth() + 1, now.getFullYear()) },
    { label: "Last month", ...monthRange(last.getMonth() + 1, last.getFullYear()) },
  ];
}

const niceDate = (key) =>
  new Date(`${key}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

function periodLabel({ from, to }) {
  const known = ranges().find((r) => r.from === from && r.to === to);
  if (known) return known.label;
  if (from && to) return from === to ? niceDate(from) : `${niceDate(from)} – ${niceDate(to)}`;
  return from ? `From ${niceDate(from)}` : `Until ${niceDate(to)}`;
}

function Transactions() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";
  const { allNames } = useCategories();
  const [searchParams] = useSearchParams();

  const [items, setItems] = useState(null);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  // Links from other pages open with their filter on: ?account=, ?category=,
  // ?type=, ?from= and ?to=.
  const [filters, setFilters] = useState(() => ({
    ...NO_FILTERS,
    type: searchParams.get("type") || "",
    category: searchParams.get("category") || "",
    from: searchParams.get("from") || "",
    to: searchParams.get("to") || "",
    accountId: searchParams.get("account") || "",
  }));
  const [search, setSearch] = useState("");
  const [searching, setSearching] = useState(false);
  const searchRef = useRef(null);

  const [accounts, setAccounts] = useState([]);
  const [unassigned, setUnassigned] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const reload = () => setReloadKey((k) => k + 1);

  const [menu, setMenu] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [adding, setAdding] = useState(null); // "EXPENSE" or "INCOME"
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  // Select several: move them to an account, or delete them.
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState(() => new Set());
  const [moveTo, setMoveTo] = useState("");
  const [bulkBusy, setBulkBusy] = useState("");
  const [confirmBulkDelete, setConfirmBulkDelete] = useState(false);

  function change(patch) {
    setFilters((f) => ({ ...f, ...patch }));
    setPages(1);
  }

  // Debounced so typing in the search box doesn't fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      setFilters((f) => (f.search === search ? f : { ...f, search }));
      setPages((p) => (search ? 1 : p));
    }, 350);
    return () => clearTimeout(timer);
  }, [search]);

  // An alert arrived, or the assistant changed something: show it.
  useEffect(() => {
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  // Everything shown so far is fetched together, so an edit or a new payment
  // refreshes the list without jumping back to the top.
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
    Promise.all(
      Array.from({ length: pages }, (_, i) => api.get("/transactions", { params: { ...params, page: i + 1, pageSize: PAGE_SIZE } }))
    )
      .then((results) => {
        if (cancelled) return;
        const byId = new Map(results.flatMap((r) => r.data.items).map((t) => [t.id, t]));
        setItems([...byId.values()]);
        setTotal(results[0].data.total);
        setError("");
      })
      .catch(() => !cancelled && setError("We couldn’t load your payments. Check your connection and try again."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [pages, filters, reloadKey]);

  // The account picker is a convenience; the list still works without it.
  useEffect(() => {
    let cancelled = false;
    api
      .get("/accounts")
      .then((res) => {
        if (cancelled) return;
        setAccounts(res.data.items.filter((a) => !a.archived));
        setUnassigned(res.data.unassignedCount);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  // Quick actions on Home: ?new=expense or ?new=income. Waits for the
  // accounts, so the form can offer one.
  const wantNew = searchParams.get("new");
  const [openedFromLink, setOpenedFromLink] = useState(false);
  useEffect(() => {
    if (openedFromLink || !wantNew || items === null) return;
    setOpenedFromLink(true);
    setAdding(wantNew === "income" ? "INCOME" : "EXPENSE");
  }, [wantNew, items, openedFromLink]);

  const list = useMemo(() => items || [], [items]);
  const hasMore = list.length < total;

  // Payments by day. A day's total is only shown once all of it has loaded.
  const days = useMemo(() => {
    const byDay = new Map();
    for (const t of list) {
      const key = dayKey(t.date);
      if (!byDay.has(key)) byDay.set(key, []);
      byDay.get(key).push(t);
    }
    const groups = [...byDay].map(([key, txs]) => ({
      key,
      txs,
      net: txs.reduce((sum, t) => (t.transferGroupId ? sum : sum + (t.type === "INCOME" ? 1 : -1) * Number(t.amount)), 0),
      counted: txs.some((t) => !t.transferGroupId),
    }));
    if (hasMore && groups.length) groups[groups.length - 1].counted = false;
    return groups;
  }, [list, hasMore]);

  function toggleSelect(t) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(t.id)) next.delete(t.id);
      else next.add(t.id);
      return next;
    });
  }

  function stopSelecting() {
    setSelecting(false);
    setSelected(new Set());
    setMoveTo("");
  }

  const allSelected = list.length > 0 && list.every((t) => selected.has(t.id));

  async function bulk(action) {
    setBulkBusy(action);
    try {
      const res = await api.post("/transactions/bulk", {
        ids: [...selected],
        action,
        ...(action === "move" ? { accountId: moveTo === "none" ? null : moveTo } : {}),
      });
      const n = res.data.count;
      const skipped = res.data.skippedTransfers;
      const account = accounts.find((a) => a.id === moveTo)?.name;
      const payments = `${n} payment${n === 1 ? "" : "s"}`;
      notify(
        action === "delete"
          ? `Deleted ${payments}`
          : `Moved ${payments}${account ? ` to ${account}` : " out of their accounts"}${skipped ? ` (${skipped} transfer${skipped === 1 ? "" : "s"} left as they were)` : ""}`
      );
      setConfirmBulkDelete(false);
      stopSelecting();
      reload();
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t do that. Try again.", "error");
    } finally {
      setBulkBusy("");
    }
  }

  function clearAll() {
    setSearch("");
    setFilters(NO_FILTERS);
    setPages(1);
  }

  function toggleSearch() {
    if (searching) setSearch("");
    else setTimeout(() => searchRef.current?.focus(), 0);
    setSearching((s) => !s);
  }

  async function download() {
    const params = Object.fromEntries(Object.entries(filters).filter(([, v]) => v));
    try {
      const res = await api.get("/transactions/export", { params, responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.download = `transactions-${todayKey()}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      notify("File downloaded");
    } catch {
      notify("Couldn’t download that. Try again.", "error");
    }
  }

  const accountName =
    filters.accountId === "unassigned" ? "No account" : accounts.find((a) => a.id === filters.accountId)?.name || "One account";
  // Filters set in the sheet show as chips that can be tapped away.
  const extra = [
    filters.category && { key: "category", label: filters.category, off: { category: "" } },
    filters.accountId && { key: "account", label: accountName, off: { accountId: "" } },
    (filters.from || filters.to) && { key: "period", label: periodLabel(filters), off: { from: "", to: "" } },
  ].filter(Boolean);
  const filtered = Object.values(filters).some(Boolean);

  return (
    <div className="screen">
      <ScreenHead
        title="Activity"
        actions={[
          { label: searching ? "Close search" : "Search", Icon: IconSearch, onClick: toggleSearch, on: searching },
          { label: "Filter", Icon: IconFilter, onClick: () => setFiltering(true), on: extra.length > 0 },
          { label: "More", Icon: IconMore, onClick: () => setMenu(true) },
          { label: "Add a payment", Icon: IconPlus, onClick: () => setAdding("EXPENSE"), main: true },
        ]}
      />

      {searching && (
        <input
          ref={searchRef}
          type="search"
          className="search-box"
          aria-label="Search payments"
          placeholder="Search a name or description"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      )}

      <div className="chip-row" role="group" aria-label="Show">
        {extra.map((x) => (
          <button key={x.key} type="button" className="chip is-filter" onClick={() => change(x.off)} aria-label={`Remove filter: ${x.label}`}>
            {x.label} <span aria-hidden="true">✕</span>
          </button>
        ))}
        {[["", "All"], ["EXPENSE", "Money out"], ["INCOME", "Money in"]].map(([value, label]) => (
          <button key={label} type="button" className={`chip${filters.type === value ? " is-on" : ""}`} aria-pressed={filters.type === value} onClick={() => change({ type: value })}>
            {label}
          </button>
        ))}
        {unassigned > 0 && !filters.accountId && (
          <button type="button" className="chip" onClick={() => change({ accountId: "unassigned" })}>
            No account ({unassigned})
          </button>
        )}
      </div>

      {selecting && (
        <div className="bulk-bar" role="region" aria-label="Selected payments">
          <div className="bulk-count">
            <strong>{selected.size}</strong> selected
            <button type="button" className="link-inline" onClick={() => setSelected(allSelected ? new Set() : new Set(list.map((t) => t.id)))} disabled={!list.length}>
              {allSelected ? "Unselect all" : "Select all shown"}
            </button>
            <button type="button" className="link-inline" onClick={stopSelecting}>
              Done
            </button>
          </div>
          <div className="bulk-actions">
            {accounts.length > 0 && (
              <>
                <select value={moveTo} onChange={(e) => setMoveTo(e.target.value)} aria-label="Move to account">
                  <option value="">Move to…</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value="none">No account</option>
                </select>
                <button type="button" className="btn btn-secondary btn-small" onClick={() => bulk("move")} disabled={!selected.size || !moveTo || Boolean(bulkBusy)}>
                  {bulkBusy === "move" ? "Moving…" : "Move"}
                </button>
              </>
            )}
            <button type="button" className="btn btn-danger btn-small" onClick={() => setConfirmBulkDelete(true)} disabled={!selected.size || Boolean(bulkBusy)}>
              Delete
            </button>
          </div>
        </div>
      )}

      <Banner>{error}</Banner>

      {items === null && !error && (
        <ul className="list-group" aria-label="Loading">
          {[0, 1, 2, 3, 4].map((i) => (
            <li className="list-row" key={i}>
              <span className="skeleton" style={{ width: "100%", height: 40 }} />
            </li>
          ))}
        </ul>
      )}

      {days.map(({ key, txs, net, counted }) => (
        <section key={key} aria-label={dayName(key)}>
          <h2 className="day-head">
            <span>{dayName(key)}</span>
            {counted && (
              <span>
                {net > 0 ? "+" : net < 0 ? "−" : ""}
                {formatMoney(Math.abs(net), currency)}
              </span>
            )}
          </h2>
          <ul className="list-group tx-list">
            {txs.map((t) => (
              <TxRow
                key={t.id}
                t={t}
                currency={currency}
                onOpen={selecting ? toggleSelect : setEditing}
                onDelete={setDeleting}
                selecting={selecting}
                selected={selected.has(t.id)}
              />
            ))}
          </ul>
        </section>
      ))}

      {items !== null && list.length === 0 && !error && (
        <div className="empty-card">
          <strong>{filtered ? "Nothing matches" : "No payments yet"}</strong>
          <p>
            {filtered
              ? "Try fewer filters, or a different word."
              : "Turn on bank alerts and they’ll appear here by themselves, or add your first one now."}
          </p>
          <button type="button" className="btn btn-primary" onClick={filtered ? clearAll : () => setAdding("EXPENSE")}>
            {filtered ? "Clear filters" : "Add a payment"}
          </button>
        </div>
      )}

      {hasMore && (
        <button type="button" className="btn btn-secondary show-more" onClick={() => setPages((p) => p + 1)} disabled={loading}>
          {loading ? "Loading…" : `Show more (${total - list.length} left)`}
        </button>
      )}

      {menu && (
        <MenuSheet
          title="Activity"
          onClose={() => setMenu(false)}
          items={[
            { label: "Select several", note: "Move or delete many at once", Icon: IconCheck, onClick: () => setSelecting(true) },
            { label: "Import a statement", note: "PDF, Excel or CSV", Icon: IconImport, to: "/import" },
            { label: "Download as a file", note: filtered ? "Only what’s shown now" : "Everything, as CSV", Icon: IconDatabase, onClick: download },
            { label: "Categories", note: "Add, rename or recolour", Icon: IconTag, to: "/categories" },
          ]}
        />
      )}

      {filtering && (
        <Modal title="Filter" onClose={() => setFiltering(false)} closeOnBackdrop sheet>
          <div className="modal-form">
            <div className="chip-row is-wrap" role="group" aria-label="Period">
              {ranges().map((r) => {
                const on = filters.from === r.from && filters.to === r.to;
                return (
                  <button key={r.label} type="button" className={`chip${on ? " is-on" : ""}`} aria-pressed={on} onClick={() => change(on ? { from: "", to: "" } : { from: r.from, to: r.to })}>
                    {r.label}
                  </button>
                );
              })}
            </div>
            <div className="two-fields">
              <label>
                From
                <input type="date" value={filters.from} onChange={(e) => change({ from: e.target.value })} />
              </label>
              <label>
                To
                <input type="date" value={filters.to} onChange={(e) => change({ to: e.target.value })} />
              </label>
            </div>
            <label>
              Category
              <select value={filters.category} onChange={(e) => change({ category: e.target.value })}>
                <option value="">All categories</option>
                {allNames.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </label>
            {accounts.length > 0 && (
              <label>
                Account
                <select value={filters.accountId} onChange={(e) => change({ accountId: e.target.value })}>
                  <option value="">All accounts</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                  <option value="unassigned">No account</option>
                </select>
              </label>
            )}
            <div className="modal-actions">
              <button type="button" className="btn btn-secondary" onClick={clearAll} disabled={!filtered}>
                Clear
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setFiltering(false)}>
                {loading ? "Show payments" : `Show ${total} payment${total === 1 ? "" : "s"}`}
              </button>
            </div>
          </div>
        </Modal>
      )}

      {(adding || editing) && (
        <TxEditor
          tx={editing}
          type={adding || undefined}
          accounts={accounts}
          currency={currency}
          onClose={() => {
            setAdding(null);
            setEditing(null);
          }}
          onSaved={reload}
        />
      )}

      {deleting && (
        <TxDelete
          tx={deleting}
          onCancel={() => setDeleting(null)}
          onDeleted={() => {
            setDeleting(null);
            reload();
          }}
        />
      )}

      {confirmBulkDelete && (
        <ConfirmDialog
          title={`Delete ${selected.size} payment${selected.size === 1 ? "" : "s"}?`}
          message="They’ll be permanently removed, and account balances will update. If any is part of a transfer, both sides are removed. This can’t be undone."
          confirmLabel="Delete"
          busy={bulkBusy === "delete"}
          onConfirm={() => bulk("delete")}
          onCancel={() => setConfirmBulkDelete(false)}
        />
      )}
    </div>
  );
}

export default Transactions;
