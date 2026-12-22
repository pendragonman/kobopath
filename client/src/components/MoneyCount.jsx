import { useEffect, useRef, useState } from "react";
import { lessMotion } from "../motion";
import Money from "./Money";

// An amount that counts to its value: up from zero when it first shows, and
// from the old amount to the new one when it changes.
function MoneyCount({ amount, currency, duration = 800 }) {
  const [shown, setShown] = useState(() => (lessMotion() ? amount : 0));
  const current = useRef(shown);

  useEffect(() => {
    const from = current.current;
    const show = (value) => {
      current.current = value;
      setShown(value);
    };
    if (from === amount) return;
    if (lessMotion()) {
      show(amount);
      return;
    }
    let frame;
    const began = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - began) / duration));
      show(t === 1 ? amount : from + (amount - from) * (1 - Math.pow(1 - t, 4)));
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [amount, duration]);

  return <Money amount={Math.abs(shown)} currency={currency} sign={shown < 0 ? "−" : ""} />;
}

export default MoneyCount;
