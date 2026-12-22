import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { PENDING_SHARE_KEY } from "../share";
import { useFreshStart } from "../freshStart";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "./ThemeToggle";
import Avatar from "./Avatar";
import { CategoriesProvider } from "../context/CategoriesContext";
import Assistant from "./Assistant";
import CurrencyGate from "./CurrencyGate";
import { InsightsProvider } from "../context/InsightsContext";
import { InsightsBell, InsightsSheet } from "./InsightsUI";
import BottomNav from "./BottomNav";
import { useLiveAlerts } from "../liveAlerts";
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
  IconHandshake,
  IconTrend,
  IconBell,
  IconHelp,
} from "./icons";

// Grouped so the menu reads at a glance instead of as one long list.
const groups = [
  {
    title: "Overview",
    links: [
      { to: "/", label: "Home", end: true, Icon: IconOverview },
      { to: "/accounts", label: "Accounts", Icon: IconWallet },
      { to: "/net-worth", label: "Net worth", Icon: IconTrend },
    ],
  },
  {
    title: "Money in & out",
    links: [
      { to: "/transactions", label: "Activity", Icon: IconTransactions },
      { to: "/alerts", label: "Bank alerts", Icon: IconBell },
      { to: "/import", label: "Import", Icon: IconImport },
    ],
  },
  {
    title: "Plan",
    links: [
      { to: "/budgets", label: "Budgets", Icon: IconBudget },
      { to: "/recurring", label: "Bills", Icon: IconRepeat },
      { to: "/goals", label: "Goals", Icon: IconGoals },
      { to: "/debts", label: "Debts", Icon: IconHandshake },
      { to: "/categories", label: "Categories", Icon: IconTag },
      { to: "/reports", label: "Reports", Icon: IconReports },
    ],
  },
];

function Layout() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  useFreshStart();
  useLiveAlerts(user);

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
    <InsightsProvider>
    <div className={`app-shell${open ? " menu-open" : ""}`}>
      <header className="topbar">
        <span className="brand">KoboPath</span>
        <div className="topbar-actions">
          {!user?.demo && <InsightsBell />}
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
          <span className="sidebar-head-actions">
            {!user?.demo && <InsightsBell />}
            <ThemeToggle />
          </span>
        </div>
        <NavLink
          to="/settings"
          className="sidebar-profile"
          onClick={() => setOpen(false)}
          aria-label={`${user?.name || "Your profile"}: open profile and settings`}
        >
          <span className="sidebar-avatar-ring">
            <span className="sidebar-avatar-inner">
              <Avatar name={user?.name} size="lg" />
            </span>
          </span>
          <span className="sidebar-user">{user?.name || "Your profile"}</span>
          {user?.demo ? (
            <span className="badge badge-demo">Demo</span>
          ) : (
            <span className="sidebar-email">{user?.email}</span>
          )}
          <span className="sidebar-profile-link">View profile</span>
        </NavLink>

        <nav className="sidebar-nav" aria-label="Main">
          {groups.map((group) => (
            <div className="sidebar-group" key={group.title}>
              <p className="sidebar-group-title">{group.title}</p>
              {group.links.map(({ to, label, end, Icon }) => (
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
            </div>
          ))}
        </nav>

        <div className="sidebar-footer">
          <NavLink to="/support" className="sidebar-footer-link" onClick={() => setOpen(false)}>
            <IconHelp />
            <span>Help &amp; support</span>
          </NavLink>
          <NavLink
            to="/settings"
            className={({ isActive }) => `sidebar-footer-link ${isActive ? "active" : ""}`}
            onClick={() => setOpen(false)}
          >
            <IconSettings />
            <span>Settings</span>
          </NavLink>
          <button type="button" className="sidebar-footer-link sidebar-logout" onClick={logout}>
            <IconLogout />
            <span>Log out</span>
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
            <div className="page-enter" key={location.pathname}>
              <Outlet />
            </div>
          </CategoriesProvider>
        </CurrencyGate>
        <Assistant />
      </main>
      <BottomNav />
      <InsightsSheet />
    </div>
    </InsightsProvider>
  );
}

export default Layout;
