import { NavLink } from "react-router-dom";
import { IconOverview, IconTransactions, IconWallet, IconSparkle, IconUser } from "./icons";

// Floating tab bar on phones: the five places people go most. The full menu
// (☰) is still there for everything else.
const TABS = [
  { to: "/", label: "Home", Icon: IconOverview, end: true },
  { to: "/transactions", label: "Activity", Icon: IconTransactions },
  { to: "/accounts", label: "Accounts", Icon: IconWallet },
  { label: "Ask", Icon: IconSparkle, action: "assistant" },
  { to: "/settings", label: "Me", Icon: IconUser },
];

export const OPEN_ASSISTANT = "kobopath:open-assistant";

function BottomNav() {
  return (
    <nav className="bottom-nav" aria-label="Quick navigation">
      {TABS.map(({ to, label, Icon, end, action }) =>
        action ? (
          <button
            key={label}
            type="button"
            className="bottom-tab"
            onClick={() => window.dispatchEvent(new Event(OPEN_ASSISTANT))}
            aria-label="Ask the money assistant"
          >
            <Icon width={20} height={20} />
            <span>{label}</span>
          </button>
        ) : (
          <NavLink key={to} to={to} end={end} className={({ isActive }) => `bottom-tab${isActive ? " is-active" : ""}`}>
            <Icon width={20} height={20} />
            <span>{label}</span>
          </NavLink>
        )
      )}
    </nav>
  );
}

export default BottomNav;
