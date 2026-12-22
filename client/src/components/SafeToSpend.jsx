import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { formatMoney } from "../format";
import { InsightTicker } from "./InsightsUI";
import Money from "./Money";
import { IconGoals, IconMoneyIn, IconPlus, IconRepeat, IconTransactions } from "./icons";

// The dashboard's headline: how much can be spent each day without
// touching money that's needed for bills before the next income.

const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function SafeToSpend({ currency, savings = 0 }) {
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    api
      .get("/recurring/safe-to-spend")
      .then((res) => !cancelled && setData(res.data))
      .catch(() => !cancelled && setFailed(true));
    return () => {
      cancelled = true;
    };
  }, []);

  if (failed) return null;

  if (!data) {
    return (
      <section className="safe-card" aria-busy="true">
        <p className="safe-label">Safe to spend</p>
        <p className="safe-amount skeleton">₦0,000</p>
        <p className="safe-sub skeleton">loading your accounts and bills</p>
      </section>
    );
  }

  if (!data.hasAccounts) {
    return (
      <section className="safe-card safe-empty">
        <p className="safe-label">Safe to spend</p>
        <p className="safe-sub">
          Add your bank, cash or wallet accounts with their balances and KoboPath will tell you how
          much you can safely spend each day.
        </p>
        <Link className="btn btn-primary btn-small" to="/accounts">
          Add an account
        </Link>
      </section>
    );
  }

  const short = data.status === "short";
  const untilText =
    data.untilKind === "payday"
      ? `until ${data.paydayName ? `${data.paydayName} on ` : "payday, "}${day(data.until)}`
      : `until the end of the month`;
  const daysText = `${data.days} day${data.days === 1 ? "" : "s"}`;

  return (
    <section className={`safe-card safe-${data.status}`}>
      <div className="safe-head">
        <p className="safe-label">Safe to spend</p>
        <button
          type="button"
          className="safe-more"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label={open ? "Hide how this is worked out" : "How is this worked out?"}
          title="How is this worked out?"
        >
          <span className="safe-dots" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
        </button>
      </div>
      {short ? (
        <>
          <p className="safe-amount">
            <Money amount={Math.abs(data.safeToSpend)} currency={currency} /> short
          </p>
          <p className="safe-sub">
            Your bills {untilText} add up to more than the money in your everyday accounts.
          </p>
        </>
      ) : (
        <>
          <p className="safe-amount">
            <Money amount={data.perDay} currency={currency} />
            <span className="safe-per"> a day</span>
          </p>
          <p className="safe-sub">
            {formatMoney(data.safeToSpend, currency)} {untilText} · {daysText}
          </p>
        </>
      )}

      <div className="safe-tiles">
        <div className="safe-tile">
          <span><IconRepeat width={14} height={14} /> Bills to come</span>
          <strong>
            <Money amount={data.billsTotal} currency={currency} />
          </strong>
        </div>
        <div className="safe-tile">
          <span><IconGoals width={14} height={14} /> In savings goals</span>
          <strong>
            <Money amount={savings || 0} currency={currency} />
          </strong>
        </div>
      </div>

      <div className="safe-actions">
        <Link className="safe-action is-main" to="/transactions?new=expense">
          <IconPlus width={16} height={16} /> Expense
        </Link>
        <Link className="safe-action" to="/transactions?new=income">
          <IconMoneyIn width={16} height={16} /> Income
        </Link>
        <Link className="safe-action" to="/accounts?transfer=1">
          <IconTransactions width={16} height={16} /> Transfer
        </Link>
      </div>

      <InsightTicker />

      {open && (
        <div className="safe-breakdown">
          <div className="safe-row">
            <span>In {data.accountsCounted.join(", ")}</span>
            <strong>{formatMoney(data.available, currency)}</strong>
          </div>
          {data.bills.map((b, i) => (
            <div className="safe-row safe-bill" key={`${b.name}-${b.date}-${i}`}>
              <span>
                {b.name} <span className="muted">· {b.overdue ? "overdue" : day(b.date)}</span>
              </span>
              <strong>−{formatMoney(b.amount, currency)}</strong>
            </div>
          ))}
          {data.bills.length === 0 && (
            <div className="safe-row safe-bill">
              <span className="muted">No bills expected before then</span>
              <strong>−{formatMoney(0, currency)}</strong>
            </div>
          )}
          <div className="safe-row safe-total">
            <span>Safe to spend</span>
            <strong>{formatMoney(data.safeToSpend, currency)}</strong>
          </div>
          <p className="safe-note">
            Savings, investments, cards and loans aren’t counted. Bills come from your{" "}
            <Link to="/recurring">recurring payments</Link>.
          </p>
        </div>
      )}
    </section>
  );
}

export default SafeToSpend;
