import { Link } from "react-router-dom";
import Money from "./Money";
import { IconBank, IconPlus } from "./icons";
import { formatMoneyShort, haveAndOwe } from "../format";

// The account cards at the top of Home, and the colours banks are shown in.

const BANK_COLOURS = [
  [/moniepoint/i, "#2563eb"],
  [/opay/i, "#16a34a"],
  [/palmpay/i, "#7c3aed"],
  [/kuda/i, "#6d28d9"],
  [/gtb|guaranty|gtco/i, "#ea580c"],
  [/access/i, "#f97316"],
  [/zenith/i, "#dc2626"],
  [/uba/i, "#b91c1c"],
  [/first ?bank|fbn/i, "#1e3a8a"],
  [/sterling/i, "#be123c"],
  [/wema|alat/i, "#86198f"],
  [/fidelity/i, "#1d4ed8"],
  [/piggy/i, "#0369a1"],
  [/cash/i, "#65a30d"],
];
const TINTS = ["#0d9488", "#7c3aed", "#d97706", "#2563eb", "#db2777", "#65a30d"];

export function accountColour(name = "") {
  const known = BANK_COLOURS.find(([pattern]) => pattern.test(name));
  if (known) return known[1];
  let hash = 0;
  for (const c of name) hash = (hash * 31 + c.charCodeAt(0)) >>> 0;
  return TINTS[hash % TINTS.length];
}

export const TYPE_LABEL = { CASH: "Cash", BANK: "Bank", WALLET: "Wallet", SAVINGS: "Savings", INVESTMENT: "Investment", CARD: "Card", LOAN: "Loan" };

function Card({ on, name, label, amount, owe = 0, logo, colour, currency, onClick }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      className={`acct-card${on ? " is-on" : ""}`}
      onClick={onClick}
    >
      <span className="acct-card-name">
        <span className="acct-logo" style={{ background: colour }}>
          {logo}
        </span>
        <span className="acct-card-title">{name}</span>
      </span>
      <span className="acct-card-label">{label}</span>
      <span className={`acct-card-value${amount < 0 ? " is-neg" : ""}`}>
        <Money amount={amount} currency={currency} />
      </span>
      {owe > 0 && <span className="acct-card-owe">You owe {formatMoneyShort(owe, currency)}</span>}
    </button>
  );
}

// currentId null means "All accounts".
export function AccountStrip({ accounts, currentId, onChoose, currency }) {
  if (!accounts.length) {
    return (
      <div className="acct-strip">
        <Link to="/accounts" className="acct-card acct-add">
          <IconPlus width={22} height={22} />
          <span>Add your bank, wallet or cash</span>
        </Link>
      </div>
    );
  }
  const { have, owe } = haveAndOwe(accounts);
  return (
    <div className="acct-strip" role="group" aria-label="Your accounts">
      <Card
        on={currentId === null}
        name="All accounts"
        label={`${accounts.length} account${accounts.length === 1 ? "" : "s"}`}
        amount={have}
        owe={owe}
        logo={<IconBank width={15} height={15} />}
        colour="#0d9488"
        currency={currency}
        onClick={() => onChoose(null)}
      />
      {accounts.map((a) => (
        <Card
          key={a.id}
          on={a.id === currentId}
          name={a.name}
          label={TYPE_LABEL[a.type] || "Balance"}
          amount={a.balance}
          logo={a.name.trim().charAt(0).toUpperCase()}
          colour={accountColour(a.name)}
          currency={currency}
          onClick={() => onChoose(a.id)}
        />
      ))}
      <Link to="/accounts" className="acct-card acct-add" aria-label="Add or manage accounts">
        <IconPlus width={22} height={22} />
      </Link>
    </div>
  );
}
