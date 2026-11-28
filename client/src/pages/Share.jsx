import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney } from "../format";
import { PENDING_SHARE_KEY } from "../share";

// Opened by Android's Share menu: long-press a bank SMS → Share → KoboPath.
// The shared text arrives as /share?text=…; it's added straight away (one
// tap for the user), with Undo if it was a mistake.

function sharedText(params) {
  return [params.get("text"), params.get("title"), params.get("url")].filter(Boolean).join("\n").trim();
}

function Share() {
  const { user, loading } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const text = sharedText(params);
  const started = useRef(false);
  const [state, setState] = useState({ step: "working" });

  useEffect(() => {
    if (loading || started.current) return;
    if (!text) {
      setState({ step: "empty" });
      return;
    }
    if (!user) {
      // Keep the message through login; Layout brings the user back here.
      try {
        sessionStorage.setItem(PENDING_SHARE_KEY, text);
      } catch {
        // storage unavailable: they can share again after logging in
      }
      setState({ step: "login" });
      return;
    }
    started.current = true;
    try {
      sessionStorage.removeItem(PENDING_SHARE_KEY);
    } catch {
      // ignore
    }
    api
      .post("/alerts/paste", { text })
      .then((res) => setState({ step: res.data.repeat ? "repeat" : res.data.alert.status, alert: res.data.alert }))
      .catch((err) => setState({ step: "error", message: err.response?.data?.error || "Couldn’t add that message. Check your connection and try again." }));
  }, [loading, user, text]);

  async function undo() {
    setState((s) => ({ ...s, undoing: true }));
    try {
      await api.delete(`/alerts/${state.alert.id}`);
      setState({ step: "undone" });
    } catch {
      setState((s) => ({ ...s, undoing: false, undoFailed: true }));
    }
  }

  const currency = user?.currency || "NGN";
  const a = state.alert;
  const money = a && a.amount !== null ? `${a.type === "INCOME" ? "+" : "−"}${formatMoney(a.amount, currency)}` : null;
  const when = a?.date ? new Date(a.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : null;

  return (
    <main className="share-page">
      <div className="share-card">
        <p className="share-brand">KoboPath</p>

        {state.step === "working" && (
          <>
            <div className="share-spinner" aria-hidden="true" />
            <h1>Adding it…</h1>
          </>
        )}

        {state.step === "imported" && (
          <>
            <div className="share-icon ok" aria-hidden="true">✓</div>
            <h1>Added</h1>
            <p className={`share-amount ${a.type === "INCOME" ? "amount-positive" : "amount-negative"}`}>{money}</p>
            <p className="share-desc">{a.description || "Bank transaction"}</p>
            {when && <p className="share-meta">{when}</p>}
            <div className="share-actions">
              <button type="button" className="btn btn-primary share-big" onClick={() => navigate("/")}>
                Done
              </button>
              <button type="button" className="btn btn-secondary share-big" onClick={undo} disabled={state.undoing}>
                {state.undoing ? "Undoing…" : "Undo"}
              </button>
            </div>
            {state.undoFailed && <p className="share-note">Couldn’t undo. You can delete it in Transactions.</p>}
          </>
        )}

        {state.step === "duplicate" && (
          <>
            <div className="share-icon" aria-hidden="true">✓</div>
            <h1>Already recorded</h1>
            <p className="share-desc">
              This {money ? `${money} ` : ""}payment is already in KoboPath, so it wasn’t added twice.
            </p>
            <button type="button" className="btn btn-primary share-big" onClick={() => navigate("/")}>
              OK
            </button>
          </>
        )}

        {state.step === "repeat" && (
          <>
            <div className="share-icon" aria-hidden="true">✓</div>
            <h1>You’ve shared this one already</h1>
            <p className="share-desc">It was added the first time, so nothing changed.</p>
            <button type="button" className="btn btn-primary share-big" onClick={() => navigate("/")}>
              OK
            </button>
          </>
        )}

        {(state.step === "ignored" || state.step === "failed") && (
          <>
            <div className="share-icon warn" aria-hidden="true">!</div>
            <h1>That doesn’t look like a bank alert</h1>
            <p className="share-desc">{a?.reason || "KoboPath couldn’t find an amount in it."} Share the SMS your bank sends for a debit or credit.</p>
            <button type="button" className="btn btn-primary share-big" onClick={() => navigate("/")}>
              OK
            </button>
          </>
        )}

        {state.step === "undone" && (
          <>
            <div className="share-icon" aria-hidden="true">↺</div>
            <h1>Removed</h1>
            <p className="share-desc">Nothing was added.</p>
            <button type="button" className="btn btn-primary share-big" onClick={() => navigate("/")}>
              OK
            </button>
          </>
        )}

        {state.step === "login" && (
          <>
            <h1>Log in to add this</h1>
            <p className="share-desc">Your message is kept. After you log in, KoboPath adds it.</p>
            <Link className="btn btn-primary share-big" to="/login">
              Log in
            </Link>
          </>
        )}

        {state.step === "empty" && (
          <>
            <h1>Nothing was shared</h1>
            <p className="share-desc">Long-press a bank SMS, tap Share, then choose KoboPath.</p>
            <Link className="btn btn-primary share-big" to="/alerts">
              How it works
            </Link>
          </>
        )}

        {state.step === "error" && (
          <>
            <div className="share-icon warn" aria-hidden="true">!</div>
            <h1>Couldn’t add it</h1>
            <p className="share-desc">{state.message}</p>
            <button type="button" className="btn btn-primary share-big" onClick={() => window.location.reload()}>
              Try again
            </button>
          </>
        )}
      </div>
    </main>
  );
}

export default Share;
