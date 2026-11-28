import { getFx, SYMBOLS } from "../format";

// Shown next to amount fields when amounts are displayed in another
// currency: what you type is recorded in the home currency.
function HomeCurrencyTag() {
  const { base, display } = getFx();
  if (base === display) return null;
  return <span className="field-hint"> (enter in {SYMBOLS[base] || base}, your home currency)</span>;
}

export default HomeCurrencyTag;
