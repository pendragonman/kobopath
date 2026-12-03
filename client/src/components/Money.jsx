import { formatMoney } from "../format";

// An amount with the kobo (or cents) shown smaller and greyed: ₦61,011.88.
// Easier to read at a glance; the full figure is still there.
function Money({ amount, currency, sign = "", className = "" }) {
  const text = formatMoney(amount, currency);
  const match = /^(.*?)([.,]\d{2})$/.exec(text);
  return (
    <span className={`money ${className}`}>
      {sign}
      {match ? (
        <>
          {match[1]}
          <span className="money-kobo">{match[2]}</span>
        </>
      ) : (
        text
      )}
    </span>
  );
}

export default Money;
