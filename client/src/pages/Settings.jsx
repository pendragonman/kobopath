import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useToast } from "../components/Toast";
import Avatar from "../components/Avatar";
import { CURRENCY_NAMES } from "../format";
import { themeOrigin } from "../themeOrigin";
import Modal from "../components/Modal";
import { useInsights } from "../context/InsightsContext";
import { CONTACT_EMAIL } from "../legal";
import { APK_URL } from "../android";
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
  IconHelp,
  IconLock,
  IconPhone,
  IconBell,
  IconMail,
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
  ["debts", "Debts"],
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

// A tappable settings row; tapping opens its controls underneath.
function Row({ id, openRow, setOpenRow, Icon, tone = "accent", title, sub, children }) {
  const isOpen = openRow === id;
  return (
    <div className={`settings-row${isOpen ? " is-open" : ""}`}>
      <button
        type="button"
        className="list-row"
        aria-expanded={isOpen}
        aria-controls={`settings-${id}`}
        onClick={() => setOpenRow(isOpen ? null : id)}
      >
        <span className={`list-icon settings-card-icon tone-${tone}`}>
          <Icon />
        </span>
        <span className="list-text">
          <strong>{title}</strong>
          {sub && <span>{sub}</span>}
        </span>
        <span className="list-chev" aria-hidden="true">›</span>
      </button>
      {isOpen && (
        <div className="settings-row-body" id={`settings-${id}`}>
          {children}
        </div>
      )}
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

const DELETE_REASONS = [
  ["not_using", "I don’t use it any more"],
  ["missing_features", "It’s missing something I need"],
  ["hard_to_use", "It’s hard to set up or use"],
  ["privacy", "I’m worried about my privacy"],
  ["other_app", "I’m moving to another app"],
  ["duplicate", "I have another KoboPath account"],
  ["other", "Something else"],
];

// Deleting needs a reason, the account email typed out, the password (when
// the account has one) and a tick, so it can't happen by accident.
function DeleteAccountDialog({ user, onClose, onDeleted }) {
  const { deleteAccount } = useAuth();
  const [reason, setReason] = useState("");
  const [details, setDetails] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [understood, setUnderstood] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const needsPassword = Boolean(user?.signIn?.password);
  const emailMatches = email.trim().toLowerCase() === String(user?.email || "").toLowerCase();
  const ready = reason && (reason !== "other" || details.trim()) && emailMatches && (!needsPassword || password) && understood;

  async function submit(e) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true);
    setError("");
    try {
      await deleteAccount({ reason, details: details.trim() || undefined, email: email.trim(), password: password || undefined });
      onDeleted();
    } catch (err) {
      setError(err.response?.data?.error || "Could not delete your account. Try again.");
      setBusy(false);
    }
  }

  return (
    <Modal title="Delete your account" onClose={busy ? undefined : onClose}>
      <form className="kp-form delete-form" onSubmit={submit}>
        <p className="delete-warning">
          This permanently deletes your accounts, transactions, budgets, goals, debts and alerts. It can’t be undone. If you
          might want your records later, <strong>download your data first</strong> (Your data → Download all data).
        </p>

        <fieldset className="delete-reasons">
          <legend>Why are you leaving?</legend>
          {DELETE_REASONS.map(([value, label]) => (
            <label key={value} className={`delete-reason${reason === value ? " is-picked" : ""}`}>
              <input type="radio" name="reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>

        <label className="field">
          {reason === "other" ? "Tell us more" : "Anything else? (optional)"}
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            rows={3}
            maxLength={500}
            placeholder="What could we have done better?"
            required={reason === "other"}
          />
          <span className="field-hint">Saved without your name or email, only to help us improve.</span>
        </label>

        <label className="field">
          <span>
            Type your email to confirm: <code className="delete-email">{user?.email}</code>
          </span>
          <input
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            autoComplete="off"
            autoCapitalize="off"
            spellCheck={false}
            placeholder="your email"
            aria-invalid={email ? !emailMatches : undefined}
          />
          {email && !emailMatches && <span className="field-hint delete-mismatch">That doesn’t match your account email yet.</span>}
        </label>

        {needsPassword && (
          <label className="field">
            Your password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
        )}

        <label className="delete-check">
          <input type="checkbox" checked={understood} onChange={(e) => setUnderstood(e.target.checked)} />
          <span>I understand my account and all its data will be deleted for good.</span>
        </label>

        {error && (
          <div className="banner banner-error" role="alert">
            {error}
          </div>
        )}

        <div className="modal-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={busy}>
            Keep my account
          </button>
          <button type="submit" className="btn btn-danger" disabled={!ready || busy}>
            {busy ? "Deleting…" : "Delete my account"}
          </button>
        </div>
      </form>
    </Modal>
  );
}

// Change the password, or add one to a Google sign-in account.
function PasswordCard({ user }) {
  const { notify } = useToast();
  const hasPassword = Boolean(user?.signIn?.password);
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(e) {
    e.preventDefault();
    setError("");
    if (next.length < 8) return setError("Use at least 8 characters.");
    if (next !== again) return setError("The two new passwords don’t match.");
    setBusy(true);
    try {
      await api.post("/auth/me/password", { current: current || undefined, next });
      notify(hasPassword ? "Password changed" : "Password added");
      setOpen(false);
      setCurrent("");
      setNext("");
      setAgain("");
    } catch (err) {
      setError(err.response?.data?.error || "Couldn’t change your password.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel settings-card">
      <SectionHead Icon={IconLock} tone="violet" title="Security">
        How you sign in: <strong>{signInLabel(user)}</strong>.
      </SectionHead>
      {!open ? (
        <div className="settings-actions">
          <button type="button" className="btn btn-secondary" onClick={() => setOpen(true)}>
            {hasPassword ? "Change password" : "Add a password"}
          </button>
          {!hasPassword && <span className="settings-hint">So you can also sign in with your email.</span>}
        </div>
      ) : (
        <form className="kp-form" onSubmit={submit}>
          {hasPassword && (
            <label className="field">
              Current password
              <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} autoComplete="current-password" required />
            </label>
          )}
          <label className="field">
            New password
            <input type="password" value={next} onChange={(e) => setNext(e.target.value)} autoComplete="new-password" minLength={8} required />
          </label>
          <label className="field">
            New password again
            <input type="password" value={again} onChange={(e) => setAgain(e.target.value)} autoComplete="new-password" minLength={8} required />
          </label>
          {error && (
            <div className="banner banner-error" role="alert">
              {error}
            </div>
          )}
          <div className="settings-actions">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save password"}
            </button>
            <button type="button" className="btn btn-secondary" onClick={() => setOpen(false)} disabled={busy}>
              Cancel
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

// The phone app's connection, in brief (managed on Bank alerts).
function PhoneCard() {
  const [device, setDevice] = useState(undefined);
  useEffect(() => {
    api
      .get("/alerts")
      .then((res) => setDevice(res.data.device || { connected: false }))
      .catch(() => setDevice(null));
  }, []);
  if (device === null) return null;
  const on = device?.connected;
  return (
    <section className="panel settings-card">
      <SectionHead Icon={IconPhone} title="Phone app">
        Adds bank SMS and bank app notifications automatically.
      </SectionHead>
      {device === undefined ? (
        <span className="skeleton data-stat-skeleton" />
      ) : (
        <p className={`settings-phone ${on ? (device.quiet ? "is-quiet" : "is-on") : "is-off"}`}>
          <span className="phone-dot" aria-hidden="true" />
          {on ? (
            <span>
              <strong>{device.quiet ? "Connected, but quiet" : "Connected"}</strong> · {device.model || "your phone"}
              {device.appVersion ? ` · app ${device.appVersion}` : ""}
            </span>
          ) : (
            <strong>Not connected</strong>
          )}
        </p>
      )}
      <div className="settings-actions">
        <Link className="btn btn-secondary" to="/alerts">
          {on ? "Manage" : "Set it up"}
        </Link>
        {!on && (
          <a className="btn btn-primary" href={APK_URL}>
            Download for Android
          </a>
        )}
      </div>
    </section>
  );
}

// Weekly summary and bill reminder emails.
function EmailsCard({ prefs, setPrefs, email }) {
  const { notify } = useToast();
  const [saving, setSaving] = useState(null);
  const [sending, setSending] = useState(false);

  async function toggle(key) {
    const next = !prefs[key];
    setSaving(key);
    setPrefs((p) => ({ ...p, [key]: next }));
    try {
      const res = await api.put("/notifications/prefs", { [key]: next });
      setPrefs((p) => ({ ...p, ...res.data }));
    } catch (err) {
      setPrefs((p) => ({ ...p, [key]: !next }));
      notify(err.response?.data?.error || "Couldn’t save that. Try again.", "error");
    } finally {
      setSaving(null);
    }
  }

  async function sendNow() {
    setSending(true);
    try {
      const res = await api.post("/notifications/preview");
      notify(`Sent to ${res.data.to}. Check your inbox (and spam).`);
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t send it. Try again.", "error");
    } finally {
      setSending(false);
    }
  }

  const options = [
    { key: "weekly", title: "Weekly summary", text: "Every Monday morning: what you spent, where it went, your budgets and the week’s bills." },
    { key: "bills", title: "Bill and debt reminders", text: "Before a regular bill (rent, DSTV, data…) is due, and when a debt you wrote down is due." },
  ];

  return (
    <section className="panel settings-card">
      <SectionHead Icon={IconMail} title="Emails">
        Sent to <strong>{email}</strong>.
      </SectionHead>
      {options.map(({ key, title, text }) => (
        <label className="email-pref" key={key}>
          <span className="email-pref-text">
            <strong>{title}</strong>
            <span>{text}</span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={Boolean(prefs[key])}
            disabled={saving === key || !prefs.available}
            onChange={() => toggle(key)}
          />
        </label>
      ))}
      {!prefs.available && <p className="settings-hint">Email settings are being set up. Check back in a few minutes.</p>}
      <div className="settings-actions">
        <button type="button" className="btn btn-secondary" onClick={sendNow} disabled={sending}>
          {sending ? "Sending…" : "Send me this week’s summary now"}
        </button>
      </div>
    </section>
  );
}

function Settings() {
  const { user, updateUser, logout } = useAuth();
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
  const { resetHidden, hiddenCount } = useInsights();
  const [searchParams] = useSearchParams();
  // Links in emails open straight to the right row (?open=emails).
  const [openRow, setOpenRow] = useState(() => searchParams.get("open") || null);
  const [emailPrefs, setEmailPrefs] = useState(null);
  useEffect(() => {
    if (user?.demo) return;
    api
      .get("/notifications/prefs")
      .then((res) => setEmailPrefs(res.data))
      .catch(() => setEmailPrefs(false));
  }, [user?.demo]);
  const rowProps = { openRow, setOpenRow };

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

      <p className="list-group-title">Account</p>
      <div className="list-group settings-list">
        <Row id="profile" {...rowProps} Icon={IconUser} title="Profile" sub={`${user?.name || ""} · ${user?.currency || "NGN"}`}>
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
        </Row>
        {!user?.demo && (
          <Row id="security" {...rowProps} Icon={IconLock} tone="violet" title="Security" sub={`Sign in: ${signInLabel(user)}`}>
            <PasswordCard user={user} />
          </Row>
        )}
        {!user?.demo && (
          <Row id="phone" {...rowProps} Icon={IconPhone} title="Phone app" sub="Bank SMS and app notifications">
            <PhoneCard />
          </Row>
        )}
      </div>

      <p className="list-group-title">App</p>
      <div className="list-group settings-list">
        {!user?.demo && emailPrefs && (
          <Row
            id="emails"
            {...rowProps}
            Icon={IconMail}
            title="Emails"
            sub={
              emailPrefs.weekly && emailPrefs.bills
                ? "Weekly summary and reminders"
                : emailPrefs.weekly
                  ? "Weekly summary only"
                  : emailPrefs.bills
                    ? "Reminders only"
                    : "Off"
            }
          >
            <EmailsCard prefs={emailPrefs} setPrefs={setEmailPrefs} email={user?.email} />
          </Row>
        )}
        <Row
          id="appearance"
          {...rowProps}
          Icon={IconPalette}
          tone="violet"
          title="Appearance"
          sub={THEMES.find((t) => t.value === theme)?.label || "System"}
        >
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
        </Row>

        <Row id="insights" {...rowProps} Icon={IconBell} tone="amber" title="Insights" sub={hiddenCount ? `${hiddenCount} dismissed` : "Tips from your own numbers"}>
          <section className="panel settings-card">
            <SectionHead Icon={IconBell} tone="amber" title="Insights">
              The notes in Safe to spend and under the 🔔 bell, worked out from your own numbers.
            </SectionHead>
            <div className="settings-actions">
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  resetHidden();
                  notify("Dismissed notes will show again");
                }}
                disabled={!hiddenCount}
              >
                Show dismissed notes again
              </button>
              <span className="settings-hint">{hiddenCount ? `${hiddenCount} dismissed` : "None dismissed"}</span>
            </div>
          </section>
        </Row>

        <Row id="data" {...rowProps} Icon={IconDatabase} tone="amber" title="Your data" sub="See what’s stored, download a copy">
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
              The JSON file has your profile, accounts, transactions, budgets, goals, debts and rules. It
              never includes your password.
            </p>
          </section>
        </Row>
      </div>

      <p className="list-group-title">Help</p>
      <div className="list-group settings-list">
        <Link className="list-row" to="/support">
          <span className="list-icon settings-card-icon tone-accent"><IconHelp /></span>
          <span className="list-text"><strong>Help &amp; support</strong><span>Common questions and a contact form</span></span>
          <span className="list-chev" aria-hidden="true">›</span>
        </Link>
        <a className="list-row" href={`mailto:${CONTACT_EMAIL}`}>
          <span className="list-icon settings-card-icon tone-accent">✉</span>
          <span className="list-text"><strong>Email us</strong><span>{CONTACT_EMAIL}</span></span>
          <span className="list-chev" aria-hidden="true">›</span>
        </a>
        <Link className="list-row" to="/terms">
          <span className="list-icon settings-card-icon tone-muted">§</span>
          <span className="list-text"><strong>Terms of Service</strong><span>The rules for using KoboPath</span></span>
          <span className="list-chev" aria-hidden="true">›</span>
        </Link>
        <Link className="list-row" to="/privacy">
          <span className="list-icon settings-card-icon tone-muted"><IconShield /></span>
          <span className="list-text"><strong>Privacy Policy</strong><span>What we collect and why</span></span>
          <span className="list-chev" aria-hidden="true">›</span>
        </Link>
      </div>

      {user?.demo && (
        <section className="panel settings-card settings-demo" style={{ marginTop: 22 }}>
          <SectionHead Icon={IconSparkle} title="Enjoying the demo?">
            Create a free account to track your own money. This sample data isn’t carried over.
          </SectionHead>
          <div className="settings-actions">
            <button type="button" className="btn btn-primary" onClick={leaveDemoForSignup}>
              Create your free account
            </button>
          </div>
        </section>
      )}

      <div className="list-group settings-list settings-exit">
        <button type="button" className="list-row is-danger" onClick={logout}>
          <span className="list-icon settings-card-icon tone-danger"><IconLogout /></span>
          <span className="list-text"><strong>Log out</strong><span>Sign out on this device</span></span>
        </button>
        {!user?.demo && (
          <button type="button" className="list-row is-danger" onClick={() => setConfirmingDelete(true)}>
            <span className="list-icon settings-card-icon tone-danger"><IconAlert /></span>
            <span className="list-text"><strong>Delete account</strong><span>Permanently remove everything</span></span>
          </button>
        )}
      </div>
      {confirmingDelete && (
        <DeleteAccountDialog user={user} onClose={() => setConfirmingDelete(false)} onDeleted={() => navigate("/login")} />
      )}
    </div>
  );
}

export default Settings;
