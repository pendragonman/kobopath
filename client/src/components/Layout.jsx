import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { PENDING_SHARE_KEY } from "../share";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";
import Avatar from "./Avatar";
import { CategoriesProvider } from "../context/CategoriesContext";
import Assistant from "./Assistant";
import CurrencyGate from "./CurrencyGate";
import {
  IconOverview,
  IconWallet,
  IconTransactions,
  IconImport,
  IconBudget,
  IconGoals,
  IconReports,
  IconSettings,
  IconLogout,
  IconTag,
  IconRepeat,
  IconTrend,
  IconBell,
} from "./icons";

const links = [
  { to: "/", label: "Dashboard", end: true, Icon: IconOverview },
  { to: "/accounts", label: "Accounts", Icon: IconWallet },
  { to: "/net-worth", label: "Net worth", Icon: IconTrend },
  { to: "/transactions", label: "Transactions", Icon: IconTransactions },
  { to: "/import", label: "Import", Icon: IconImport },
  { to: "/alerts", label: "Bank alerts", Icon: IconBell },
  { to: "/budgets", label: "Budgets", Icon: IconBudget },
  { to: "/recurring", label: "Recurring", Icon: IconRepeat },
  { to: "/categories", label: "Categories", Icon: IconTag },
  { to: "/goals", label: "Goals", Icon: IconGoals },
  { to: "/reports", label: "Reports", Icon: IconReports },
  { to: "/settings", label: "Settings", Icon: IconSettings },
];

function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);

  // Someone shared a bank SMS while logged out: finish adding it after login.
  useEffect(() => {
    let pending = null;
    try {
      pending = sessionStorage.getItem(PENDING_SHARE_KEY);
    } catch {
      // storage unavailable
    }
    if (pending) navigate(`/share?text=${encodeURIComponent(pending)}`, { replace: true });
  }, [navigate]);

  function leaveDemoForSignup() {
    logout();
    navigate("/signup");
  }

  // Close the drawer with Escape, and stop the page scrolling behind it.
  useEffect(() => {
    if (!open) return;

    function onKeyDown(e) {
      if (e.key === "Escape") setOpen(false);
    }

    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [open]);

  return (
    <div className="app-shell">
      <header className="topbar">
        <span className="brand">KoboPath</span>
        <div className="topbar-actions">
          <ThemeToggle />
          <button
            className={`nav-toggle ${open ? "open" : ""}`}
            onClick={() => setOpen((o) => !o)}
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            aria-controls="sidebar"
          >
            <span aria-hidden="true"></span>
            <span aria-hidden="true"></span>
            <span aria-hidden="true"></span>
          </button>
        </div>
      </header>

      <aside id="sidebar" className={`sidebar ${open ? "sidebar-open" : ""}`}>
        <div className="sidebar-head">
          <span className="brand sidebar-brand">KoboPath</span>
          <ThemeToggle />
        </div>
        <nav className="sidebar-nav" aria-label="Main">
          {links.map(({ to, label, end, Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) => (isActive ? "active" : "")}
              onClick={() => setOpen(false)}
            >
              <Icon />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-footer">
          <NavLink
            to="/settings"
            className="sidebar-profile"
            onClick={() => setOpen(false)}
            aria-label={`${user?.name || "Your profile"} — open settings`}
          >
            <Avatar name={user?.name} />
            <span className="sidebar-profile-text">
              <span className="sidebar-user">{user?.name}</span>
              {user?.demo ? (
                <span className="badge badge-demo">Demo</span>
              ) : (
                <span className="sidebar-email">{user?.email}</span>
              )}
            </span>
          </NavLink>
          <button
            type="button"
            className="icon-btn sidebar-logout"
            onClick={logout}
            aria-label="Log out"
            title="Log out"
          >
            <IconLogout />
          </button>
        </div>
      </aside>

      {open && (
        <button
          type="button"
          className="sidebar-backdrop"
          aria-label="Close menu"
          onClick={() => setOpen(false)}
        ></button>
      )}

      <main className="content">
        {user?.demo && (
          <div className="banner banner-info demo-banner" role="status">
            <span>
              You’re exploring a demo with sample data. Changes are wiped within 24 hours.
            </span>
            <button type="button" className="btn btn-primary" onClick={leaveDemoForSignup}>
              Create your free account
            </button>
          </div>
        )}
        <CurrencyGate>
          <CategoriesProvider>
            <Outlet />
          </CategoriesProvider>
        </CurrencyGate>
        <Assistant />
      </main>
    </div>
  );
}

export default Layout;
