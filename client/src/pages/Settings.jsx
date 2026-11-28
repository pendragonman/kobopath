import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../components/Toast";
import Avatar from "../components/Avatar";
import { CURRENCY_NAMES } from "../format";
import { themeOrigin } from "../themeOrigin";
import {
  IconUser,
  IconPalette,
  IconDatabase,
  IconShield,
  IconAlert,
  IconSparkle,
  IconLogout,
  IconImport,
  IconSun,
  IconMoon,
  IconMonitor,
} from "../components/icons";

const CURRENCIES = [
  { code: "NGN", label: "Nigerian naira (₦)" },
  { code: "USD", label: "US dollar ($)" },
  { code: "EUR", label: "Euro (€)" },
  { code: "GBP", label: "British pound (£)" },
];

const THEMES = [
  { value: "light", label: "Light", Icon: IconSun },
  { value: "dark", label: "Dark", Icon: IconMoon },
  { value: "system", label: "System", Icon: IconMonitor },
];

const STAT_LABELS = [
  ["accounts", "Accounts"],
  ["transactions", "Transactions"],
  ["budgets", "Budgets"],
  ["goals", "Goals"],
  ["rules", "Rules"],
];

function SectionHead({ Icon, tone = "accent", title, children }) {
  return (
    <div className="settings-card-head">
      <span className={`settings-card-icon tone-${tone}`}>
        <Icon />
      </span>
      <div>
        <h2 className="panel-title">{title}</h2>
        {children && <p className="settings-card-sub">{children}</p>}
      </div>
    </div>
  );
}

function memberSince(createdAt) {
  if (!createdAt) return null;
  return new Date(createdAt).toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

function signInLabel(user) {
  if (user?.demo) return "Demo session";
  const google = user?.signIn?.google;
  const password = user?.signIn?.password;
  if (google && password) return "Google + password";
  if (google) return "Signed in with Google";
  return "Email & password";
}

function Settings() {
  const { user, updateUser, logout, deleteAccount } = useAuth();
  const { theme, setTheme } = useTheme();
  const { notify } = useToast();
  const navigate = useNavigate();
  const [name, setName] = useState(user?.name || "");
  const [currency, setCurrency] = useState(user?.currency || "NGN");
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  const [stats, setStats] = useState(null);
  const [exporting, setExporting] = useState(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .get("/auth/me/stats")
      .then((res) => !cancelled && setStats(res.data))
      .catch(() => !cancelled && setStats(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const dirty = name.trim() !== (user?.name || "") || currency !== (user?.currency || "NGN");

  async function handleSubmit(e) {
    e.preventDefault();
    setSaveError("");
    setSaving(true);
    try {
      await updateUser({ name: name.trim(), currency });
      notify("Settings saved");
    } catch (err) {
      setSaveError(err.response?.data?.error || "Could not save your changes");
    } finally {
      setSaving(false);
    }
  }

  // kind: "csv" (transactions only) or "json" (everything in the account).
  async function handleExport(kind) {
    setExporting(kind);
    const day = new Date().toISOString().slice(0, 10);
    const { path, filename, done } =
      kind === "json"
        ? { path: "/auth/me/export", filename: `kobopath-export-${day}.json`, done: "All your data downloaded" }
        : { path: "/transactions/export", filename: `kobopath-transactions-${day}.csv`, done: "CSV downloaded" };
    try {
      const res = await api.get(path, { responseType: "blob" });
      const url = URL.createObjectURL(new Blob([res.data]));
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      link.click();
      URL.revokeObjectURL(url);
      notify(done);
    } catch {
      notify("Export failed — try again", "error");
    } finally {
      setExporting(null);
    }
  }

  async function handleDelete() {
    setDeleting(true);
    setDeleteError("");
    try {
      await deleteAccount();
      navigate("/login");
    } catch (err) {
      setDeleteError(err.response?.data?.error || "Could not delete account");
      setDeleting(false);
    }
  }

  function leaveDemoForSignup() {
    logout();
    navigate("/signup");
  }

  const since = memberSince(user?.createdAt);

  return (
    <div className="settings-page">
      <h1 className="page-title">Settings</h1>

      <section className="panel settings-hero" aria-label="Your profile">
        <Avatar name={user?.name} size="lg" />
        <div className="settings-hero-text">
          <p className="settings-hero-name">{user?.name}</p>
          <p className="settings-hero-email">
            {user?.demo ? "Sample data · resets within 24 hours" : user?.email}
          </p>
          <div className="settings-chips">
            <span className={`badge${user?.demo ? " badge-demo" : ""}`}>
              <IconShield width={13} height={13} />
              {signInLabel(user)}
            </span>
            {since && !user?.demo && <span className="chip-muted">Member since {since}</span>}
            <span className="chip-muted">{user?.currency || "NGN"}</span>
          </div>
        </div>
      </section>

      <div className="settings-grid">
        <form className="panel settings-card" onSubmit={handleSubmit}>
          <SectionHead Icon={IconUser} title="Profile">
            How your name appears and which currency amounts are shown in.
          </SectionHead>

          <label className="field">
            Name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required />
          </label>

          <label className="field">
            Show amounts in
            <select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {CURRENCIES.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.label}
                </option>
              ))}
            </select>
            <span className="field-hint">
              Your records are kept in {CURRENCY_NAMES[user?.baseCurrency || "NGN"]}. Choosing another
              currency converts what you see at today’s exchange rate; nothing you’ve recorded
              changes.
            </span>
          </label>

          {saveError && (
            <div className="banner banner-error" role="alert" style={{ marginBottom: 0 }}>
              {saveError}
            </div>
          )}

          <div className="settings-actions">
            <button className="btn btn-primary" type="submit" disabled={saving || !dirty}>
              {saving ? "Saving…" : "Save changes"}
            </button>
            {!dirty && !saving && <span className="settings-hint">No unsaved changes</span>}
          </div>
        </form>

        <section className="panel settings-card">
          <SectionHead Icon={IconPalette} tone="violet" title="Appearance">
            Pick a theme, or follow your device’s setting.
          </SectionHead>
          <div
            className="segmented"
            role="radiogroup"
            aria-label="Theme"
            style={{ "--active-index": Math.max(0, THEMES.findIndex((t) => t.value === theme)) }}
          >
            <span className="segmented-thumb" aria-hidden="true" />
            {THEMES.map(({ value, label, Icon }) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={theme === value}
                className={`segmented-option${theme === value ? " is-active" : ""}`}
                onClick={(event) => setTheme(value, themeOrigin(event.currentTarget))}
              >
                <Icon />
                <span>{label}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="panel settings-card">
          <SectionHead Icon={IconDatabase} tone="amber" title="Your data">
            What’s stored in your account.
          </SectionHead>
          <dl className="data-stats">
            {STAT_LABELS.map(([key, label]) => (
              <div key={key} className="data-stat">
                <dt>{label}</dt>
                <dd>
                  {stats === null ? (
                    <span className="skeleton data-stat-skeleton" />
                  ) : stats === false ? (
                    "—"
                  ) : (
                    stats[key].toLocaleString()
                  )}
                </dd>
              </div>
            ))}
          </dl>
          <div className="settings-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => handleExport("json")}
              disabled={Boolean(exporting)}
            >
              <IconImport />
              {exporting === "json" ? "Preparing…" : "Download all data (JSON)"}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => handleExport("csv")}
              disabled={Boolean(exporting)}
            >
              {exporting === "csv" ? "Preparing…" : "Transactions only (CSV)"}
            </button>
          </div>
          <p className="settings-hint">
            The JSON file has your profile, accounts, transactions, budgets, goals and rules. It
            never includes your password.
          </p>
          <p className="settings-legal">
            How we handle your data: <Link to="/privacy">Privacy Policy</Link> ·{" "}
            <Link to="/terms">Terms</Link>
          </p>
        </section>

        <section className="panel settings-card">
          <SectionHead Icon={IconLogout} tone="muted" title="Session">
            Sign out of KoboPath on this device.
          </SectionHead>
          <div className="settings-actions">
            <button type="button" className="btn btn-secondary" onClick={logout}>
              <IconLogout />
              Log out
            </button>
          </div>
        </section>

        {user?.demo ? (
          <section className="panel settings-card settings-demo">
            <SectionHead Icon={IconSparkle} title="Enjoying the demo?">
              Create a free account to track your own money. This sample data isn’t carried over.
            </SectionHead>
            <div className="settings-actions">
              <button type="button" className="btn btn-primary" onClick={leaveDemoForSignup}>
                Create your free account
              </button>
            </div>
          </section>
        ) : (
          <section className="panel settings-card settings-danger">
            <SectionHead Icon={IconAlert} tone="danger" title="Danger zone">
              Deleting your account permanently removes your accounts, transactions, budgets and
              goals. This cannot be undone.
            </SectionHead>
            {deleteError && (
              <div className="banner banner-error" role="alert" style={{ marginBottom: 0 }}>
                {deleteError}
              </div>
            )}
            {!confirmingDelete ? (
              <div className="settings-actions">
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => setConfirmingDelete(true)}
                >
                  Delete account
                </button>
              </div>
            ) : (
              <div className="settings-actions">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={handleDelete}
                  disabled={deleting}
                >
                  {deleting ? "Deleting…" : "Yes, permanently delete my account"}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setConfirmingDelete(false)}
                  disabled={deleting}
                >
                  Cancel
                </button>
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}

export default Settings;
