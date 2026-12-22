import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { ago, dueLabel, monthRange } from "../format";
import Banner from "../components/Banner";
import Money from "../components/Money";
import SafeToSpend from "../components/SafeToSpend";
import { AccountStrip } from "../components/AccountCards";
import { TxRow } from "../components/TxList";
import { TxEditor, TxDelete } from "../components/TxEditor";
import { IconBank, IconRepeat } from "../components/icons";

const DAY = 24 * 60 * 60 * 1000;

function greeting() {
  const h = new Date().getHours();
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

// "OPay" for a phone alert (its sender), or just "email".
const alertFrom = (a) => (a.source === "email" ? "email" : a.subject || "your bank");

function Dashboard() {
  const { user } = useAuth();
  const currency = user?.currency || "NGN";
  const [summary, setSummary] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [upcoming, setUpcoming] = useState([]);
  const [lastAlert, setLastAlert] = useState(null);
  const [error, setError] = useState("");
  // Home always opens on all accounts, so a new payment is never hidden
  // behind another bank's card.
  const [chosenId, setChosenId] = useState(null);
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null);
  const [deleting, setDeleting] = useState(null);

  // Bumped when an alert, the assistant or an edit changes something.
  const [version, setVersion] = useState(0);
  const reload = () => setVersion((v) => v + 1);
  useEffect(() => {
    window.addEventListener("kobopath:transactions-changed", reload);
    return () => window.removeEventListener("kobopath:transactions-changed", reload);
  }, []);

  useEffect(() => {
    const now = new Date();
    let cancelled = false;
    Promise.all([
      api.get("/reports/summary", { params: { month: now.getMonth() + 1, year: now.getFullYear() } }),
      api.get("/accounts"),
    ])
      .then(([summaryRes, accountsRes]) => {
        if (cancelled) return;
        setSummary(summaryRes.data);
        setAccounts(accountsRes.data);
        setError("");
      })
      .catch(() => !cancelled && setError("We couldn’t load your dashboard. Check your connection and try again."));

    // Extras: a problem here never blanks the page.
    api
      .get("/recurring")
      .then((res) => !cancelled && setUpcoming(res.data.items.filter((i) => i.daysUntil <= 14).slice(0, 3)))
      .catch(() => {});
    api
      .get("/alerts/new", { params: { since: new Date(Date.now() - DAY).toISOString() } })
      .then((res) => !cancelled && setLastAlert(res.data.items[0] || null))
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [version]);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/transactions", { params: { page: 1, pageSize: 5, ...(chosenId ? { accountId: chosenId } : {}) } })
      .then((res) => !cancelled && setItems(res.data.items))
      .catch(() => !cancelled && setItems((now) => now || []));
    return () => {
      cancelled = true;
    };
  }, [chosenId, version]);

  const activeAccounts = (accounts?.items || []).filter((a) => !a.archived);
  const month = new URLSearchParams(monthRange(new Date().getMonth() + 1, new Date().getFullYear())).toString();
  const chosen = activeAccounts.find((a) => a.id === chosenId) || null;

  return (
    <div className="home">
      <header className="dash-hello">
        <span>{greeting()}</span>
        <h1>{String(user?.name || "").split(/\s+/)[0] || "Welcome"}</h1>
      </header>

      <Banner>{error}</Banner>

      {accounts ? (
        <AccountStrip accounts={activeAccounts} total={accounts.totalBalance} currentId={chosen?.id ?? null} onChoose={setChosenId} currency={currency} />
      ) : (
        !error && (
          <div className="acct-strip" aria-hidden="true">
            <span className="acct-card skeleton acct-skeleton" />
            <span className="acct-card skeleton acct-skeleton" />
          </div>
        )
      )}

      <div className="home-grid">
        <div>
          <SafeToSpend key={version} currency={currency} savings={summary?.savingsTotal} />

          <div className="list-head">
            <h2>{chosen ? chosen.name : "Latest"}</h2>
            <Link to={chosen ? `/transactions?account=${chosen.id}` : "/transactions"}>See all ›</Link>
          </div>
          {!chosen && lastAlert && (
            <p className="read-note">
              <span className="live-dot" aria-hidden="true" />
              Added from {alertFrom(lastAlert)} {ago(lastAlert.createdAt)}
            </p>
          )}
          <ul className="list-group tx-list">
            {items === null ? (
              [0, 1, 2].map((i) => (
                <li className="list-row" key={i} aria-hidden="true">
                  <span className="skeleton" style={{ width: "100%", height: 40 }} />
                </li>
              ))
            ) : items.length === 0 ? (
              <li className="list-empty">
                {chosen ? `Nothing in ${chosen.name} yet. ` : "No payments yet. "}
                <Link to="/alerts">Turn on bank alerts</Link> or <Link to="/import">import a statement</Link>.
              </li>
            ) : (
              items.map((t) => <TxRow key={t.id} t={t} currency={currency} onOpen={setEditing} onDelete={setDeleting} showDate />)
            )}
          </ul>
          {chosen && (
            <Link to={`/accounts?open=${chosen.id}`} className="list-group list-row home-account">
              <span className="list-icon">
                <IconBank />
              </span>
              <span className="list-text">
                <strong>{chosen.name} details</strong>
                <span>Edit, transfer or archive</span>
              </span>
              <span className="list-chev" aria-hidden="true">›</span>
            </Link>
          )}
        </div>

        <div>
          <div className="list-head">
            <h2>This month</h2>
            <Link to="/reports">Report ›</Link>
          </div>
          <div className="duo">
            <Link to={`/transactions?type=INCOME&${month}`} className="duo-tile">
              <span>Money in</span>
              <strong className="is-in">{summary ? <Money amount={summary.income} currency={currency} /> : "—"}</strong>
            </Link>
            <Link to={`/transactions?type=EXPENSE&${month}`} className="duo-tile">
              <span>Money out</span>
              <strong>{summary ? <Money amount={summary.expenses} currency={currency} /> : "—"}</strong>
            </Link>
          </div>

          {upcoming.length > 0 && (
            <>
              <div className="list-head">
                <h2>Coming up</h2>
                <Link to="/recurring">All bills ›</Link>
              </div>
              <ul className="list-group">
                {upcoming.map((item) => (
                  <li key={item.id} className="list-row is-static">
                    <span className="list-icon">
                      <IconRepeat />
                    </span>
                    <span className="list-text">
                      <strong>{item.name}</strong>
                      <span className={item.overdue ? "recurring-late" : ""}>
                        {dueLabel(item.daysUntil)} · {item.cadenceLabel}
                      </span>
                    </span>
                    <span className={`list-amount${item.type === "INCOME" ? " is-in" : ""}`}>
                      <Money amount={item.amount} currency={currency} sign={item.type === "INCOME" ? "+" : "−"} />
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      </div>

      {editing && (
        <TxEditor tx={editing} accounts={activeAccounts} currency={currency} onClose={() => setEditing(null)} onSaved={reload} />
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
    </div>
  );
}

export default Dashboard;
