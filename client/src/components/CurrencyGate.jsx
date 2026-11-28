import { useEffect, useState } from "react";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { setFx, SYMBOLS, CURRENCY_NAMES } from "../format";
import Loader from "./Loader";

// When the user views amounts in a currency other than the home currency,
// load today's rate before showing any page, so no amount is ever shown in
// the wrong currency. Remounts its children when the rate changes.
function CurrencyGate({ children }) {
  const { user } = useAuth();
  const base = user?.baseCurrency || "NGN";
  const display = user?.currency || base;
  const [state, setState] = useState({ key: "", rate: 1, date: null, failed: false });
  const wanted = `${base}:${display}`;

  useEffect(() => {
    let cancelled = false;
    if (display === base) {
      setFx({ base, display, rate: 1 });
      setState({ key: wanted, rate: 1, date: null, failed: false });
      return;
    }
    api
      .get("/fx")
      .then((res) => {
        if (cancelled) return;
        setFx({ base, display, rate: res.data.rate });
        setState({ key: wanted, rate: res.data.rate, date: res.data.date, stale: res.data.stale, failed: false });
      })
      .catch(() => {
        if (cancelled) return;
        // No rate: amounts fall back to the home currency (see format.js).
        setFx({ base, display, rate: null });
        setState({ key: wanted, rate: null, date: null, failed: true });
      });
    return () => {
      cancelled = true;
    };
  }, [base, display, wanted]);

  if (state.key !== wanted) return <Loader message="Getting today’s exchange rate…" />;

  const baseSymbol = SYMBOLS[base] || base;
  const perUnit = state.rate ? 1 / state.rate : null;

  return (
    <>
      {display !== base && (
        <p className={`fx-note${state.failed ? " is-warning" : ""}`}>
          {state.failed
            ? `Couldn’t get today’s exchange rate, so amounts are shown in ${CURRENCY_NAMES[base] || base}.`
            : `Shown in ${CURRENCY_NAMES[display] || display} at ${baseSymbol}${perUnit.toLocaleString(undefined, {
                maximumFractionDigits: 2,
              })} = ${SYMBOLS[display] || display}1${state.date ? ` (rate of ${state.date})` : ""}${
                state.stale ? ", the latest available" : ""
              }. Your records are kept in ${CURRENCY_NAMES[base] || base}.`}
        </p>
      )}
      <div key={`${wanted}:${state.rate}`}>{children}</div>
    </>
  );
}

export default CurrencyGate;
