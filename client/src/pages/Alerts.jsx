import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { formatMoney } from "../format";
import Banner from "../components/Banner";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { canPromptInstall, isInstalled, isIOS, onInstallChange, promptInstall } from "../share";
import { APK_URL, isAndroid } from "../android";
import Loader from "../components/Loader";

const STATUS = {
  imported: { label: "Added", tone: "ok" },
  duplicate: { label: "Already recorded", tone: "muted" },
  ignored: { label: "Not a transaction", tone: "muted" },
  failed: { label: "Couldn’t read", tone: "warn" },
};


// Fully automatic on Android: the KoboPath app reads bank SMS as they arrive.
// "Connect the app" hands it a key that can only add SMS alerts.
const ago = (when) => {
  if (!when) return "";
  const mins = Math.round((Date.now() - new Date(when).getTime()) / 60000);
  if (mins < 2) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  const days = Math.round(hours / 24);
  return `${days} day${days === 1 ? "" : "s"} ago`;
};

// Live status of the phone running the app.
function PhoneStatus({ device, onDisconnect, busy }) {
  if (!device?.connected) {
    return (
      <div className="phone-status is-off">
        <span className="phone-dot" aria-hidden="true" />
        <div>
          <strong>Not connected</strong>
          {device?.disconnectedAt && <span className="muted small"> · disconnected {ago(device.disconnectedAt)}</span>}
        </div>
      </div>
    );
  }
  return (
    <div className={`phone-status ${device.quiet ? "is-quiet" : "is-on"}`}>
      <span className="phone-dot" aria-hidden="true" />
      <div className="phone-status-body">
        <strong>{device.quiet ? "Connected, but quiet" : "Connected"}</strong>
        <span className="muted small">
          {device.model || "Your phone"}
          {device.appVersion ? ` · app ${device.appVersion}` : ""} · checked in {ago(device.lastSeenAt)}
        </span>
        <span className="phone-perms">
          <span className={device.smsAllowed ? "ok" : "warn"}>{device.smsAllowed ? "✓" : "✕"} Bank SMS</span>
          <span className={device.notificationsAllowed ? "ok" : "warn"}>{device.notificationsAllowed ? "✓" : "✕"} App notifications</span>
        </span>
        {device.quiet && (
          <span className="small phone-warn">
            The app hasn’t checked in for over 2 days. Open the KoboPath app on your phone; if it was
            uninstalled, install and connect it again.
          </span>
        )}
        {!device.smsAllowed && (
          <span className="small phone-warn">Open the app and tap Allow so it can read bank SMS.</span>
        )}
      </div>
      <button type="button" className="link-inline phone-disconnect" onClick={onDisconnect} disabled={busy}>
        {busy ? "Disconnecting…" : "Disconnect"}
      </button>
    </div>
  );
}

function AndroidAppCard({ demo, device, refresh }) {
  const { notify } = useToast();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const connected = Boolean(device?.connected);

  // After "Connect the app", watch for the phone to check in (up to 2 minutes),
  // and look again whenever the person comes back to this tab.
  useEffect(() => {
    if (!waiting) return undefined;
    if (connected) {
      setWaiting(false);
      notify("Your phone is connected");
      return undefined;
    }
    const started = Date.now();
    const timer = setInterval(() => {
      if (Date.now() - started > 2 * 60 * 1000) setWaiting(false);
      else refresh();
    }, 3000);
    return () => clearInterval(timer);
  }, [waiting, connected, refresh, notify]);

  useEffect(() => {
    const onVisible = () => document.visibilityState === "visible" && refresh();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [refresh]);

  async function disconnect() {
    setDisconnecting(true);
    try {
      await api.post("/alerts/device/disconnect");
      notify("Phone disconnected");
      refresh();
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t disconnect. Try again.", "error");
    } finally {
      setDisconnecting(false);
    }
  }

  async function prepare() {
    setBusy(true);
    try {
      const res = await api.post("/alerts/device-token");
      const params = new URLSearchParams({ token: res.data.token, api: res.data.api, name: res.data.name });
      const url = `kobopath://connect?${params}`;
      setLink(url);
      setWaiting(true);
      window.location.href = url;
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t connect the app. Try again.", "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel alerts-card alerts-android">
      <h2 className="panel-title">Automatic: the KoboPath Android app</h2>
      <p className="muted">
        Every bank SMS is added the moment it arrives, with no tapping. Only bank alerts are sent; OTPs and
        personal messages never leave your phone.
      </p>
      {!demo && <PhoneStatus device={device} onDisconnect={disconnect} busy={disconnecting} />}
      {waiting && !connected && (
        <p className="muted small phone-waiting">
          <span className="alerts-waiting-dot" aria-hidden="true" /> Waiting for your phone… tap Connect in the app.
        </p>
      )}
      {demo ? (
        <p className="muted">The Android app works with your own account.</p>
      ) : connected ? (
        <details className="phone-again">
          <summary>Install on another phone or connect again</summary>
          <ol className="share-steps">
            <li>
              <a className="btn btn-secondary btn-small" href={APK_URL}>
                Download for Android
              </a>
            </li>
            <li>
              <button type="button" className="btn btn-secondary btn-small" onClick={prepare} disabled={busy}>
                {busy ? "Connecting…" : "Connect the app"}
              </button>{" "}
              <span className="muted small">This replaces the phone connected now.</span>
            </li>
          </ol>
        </details>
      ) : (
        <ol className="share-steps">
          <li>
            <strong>Install the app.</strong>{" "}
            <a className="btn btn-primary btn-small" href={APK_URL}>
              Download for Android
            </a>
            <span className="muted small android-note">
              {" "}
              Open the downloaded file and tap Install. If Android asks, allow installing from Chrome.
            </span>
          </li>
          <li>
            <strong>Connect it to your account.</strong>{" "}
            {isAndroid() ? (
              <button type="button" className="btn btn-secondary btn-small" onClick={prepare} disabled={busy}>
                {busy ? "Connecting…" : "Connect the app"}
              </button>
            ) : (
              <span className="muted">Open this page in Chrome on your Android phone and tap “Connect the app”.</span>
            )}
            {link && (
              <span className="muted small android-note">
                {" "}
                Nothing happened? Make sure the app is installed, then <a href={link}>tap here</a>.
              </span>
            )}
          </li>
          <li>In the app, tap <strong>Allow</strong> so it can read bank SMS. That’s it.</li>
        </ol>
      )}
    </section>
  );
}

// The easy path for everyone: install KoboPath once, then long-press a bank
// SMS → Share → KoboPath. (Android; iPhones can paste instead.)
function ShareCard() {
  const [, refresh] = useState(0);
  useEffect(() => onInstallChange(() => refresh((n) => n + 1)), []);
  const installed = isInstalled();
  const ios = isIOS();

  return (
    <section className="panel alerts-card alerts-share">
      <h2 className="panel-title">One tap: share a bank SMS</h2>
      {ios ? (
        <p className="muted">
          On iPhone, sharing to KoboPath isn’t available yet. Copy the SMS and paste it below
          instead; it takes a few seconds.
        </p>
      ) : (
        <ol className="share-steps">
          <li>
            <strong>Add KoboPath to your phone</strong> (one time).
            {installed ? (
              <span className="share-done"> ✓ Done</span>
            ) : canPromptInstall() ? (
              <div>
                <button type="button" className="btn btn-primary btn-small" onClick={promptInstall}>
                  Add KoboPath to my phone
                </button>
              </div>
            ) : (
              <span className="muted">
                {" "}
                In Chrome, tap <strong>⋮</strong> (top right), then <strong>Add to Home screen</strong>{" "}
                or <strong>Install app</strong>.
              </span>
            )}
          </li>
          <li>
            When your bank sends an SMS, <strong>press and hold it</strong>, tap{" "}
            <strong>Share</strong>, then choose <strong>KoboPath</strong>.
          </li>
          <li>That’s it. KoboPath adds it and shows you what it recorded.</li>
        </ol>
      )}
    </section>
  );
}

function Alerts() {
  const { user } = useAuth();
  const { notify } = useToast();
  const currency = user?.currency || "NGN";
  const [data, setData] = useState(null);
  const [accounts, setAccounts] = useState([]);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(null);
  const [pasteError, setPasteError] = useState("");
  const [busy, setBusy] = useState("");
  const [removing, setRemoving] = useState(null); // the alert to remove

  const load = useCallback(async () => {
    try {
      const [alertsRes, accountsRes] = await Promise.all([api.get("/alerts"), api.get("/accounts")]);
      setData(alertsRes.data);
      setAccounts(accountsRes.data.items.filter((a) => !a.archived));
      setError("");
    } catch (err) {
      setError(err.response?.data?.error || "We couldn’t load your bank alerts. Check your connection and try again.");
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener("kobopath:transactions-changed", load);
    return () => window.removeEventListener("kobopath:transactions-changed", load);
  }, [load]);

  // Refresh with visible feedback, so a tap always shows something happened.
  async function refresh() {
    setBusy("refresh");
    await load();
    setTimeout(() => setBusy((b) => (b === "refresh" ? "" : b)), 400);
  }

  // While Gmail's confirmation code is awaited, check by ourselves every 5 s
  // (for up to 10 minutes) so nobody has to keep tapping Refresh.
  const waitingForCode = Boolean(data && data.emailConfigured && !data.demo && !data.gmailCode && !data.gmailLink && !data.emailWorking);
  useEffect(() => {
    if (!waitingForCode) return undefined;
    const started = Date.now();
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") load();
      if (Date.now() - started > 10 * 60 * 1000) clearInterval(timer);
    }, 5000);
    return () => clearInterval(timer);
  }, [waitingForCode, load]);

  // Removes an alert and the transaction it added (e.g. a payment recorded twice).
  async function removeAlert() {
    setBusy("remove");
    try {
      await api.delete(`/alerts/${removing.id}`);
      setRemoving(null);
      notify("Removed");
      await load();
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t remove that", "error");
    } finally {
      setBusy("");
    }
  }

  async function copyAddress() {
    try {
      await navigator.clipboard.writeText(data.address);
      notify("Address copied");
    } catch {
      notify("Couldn’t copy. Press and hold the address to copy it.", "error");
    }
  }

  async function regenerate() {
    setBusy("regen");
    try {
      await api.post("/alerts/address/regenerate");
      await load();
      notify("New address created. Update the forwarding address in Gmail.");
    } catch (err) {
      notify(err.response?.data?.error || "Something went wrong", "error");
    } finally {
      setBusy("");
    }
  }

  async function saveAccount(accountId) {
    try {
      await api.put("/alerts/settings", { accountId: accountId || null });
      setData((d) => ({ ...d, accountId: accountId || null }));
      notify("Saved");
    } catch (err) {
      notify(err.response?.data?.error || "Couldn’t save that", "error");
    }
  }

  async function readPasted(e) {
    e.preventDefault();
    setPasteError("");
    setPreview(null);
    setBusy("read");
    try {
      const res = await api.post("/alerts/paste", { text, dryRun: true });
      setPreview(res.data.preview);
    } catch (err) {
      setPasteError(err.response?.data?.error || "Couldn’t read that alert.");
    } finally {
      setBusy("");
    }
  }

  async function addPasted() {
    setBusy("add");
    try {
      const res = await api.post("/alerts/paste", { text });
      const status = res.data.alert.status;
      notify(
        res.data.repeat
          ? "You’ve already added this alert"
          : status === "imported"
            ? "Transaction added"
            : status === "duplicate"
              ? "That payment is already recorded"
              : "That isn’t a transaction"
      );
      setText("");
      setPreview(null);
      await load();
    } catch (err) {
      setPasteError(err.response?.data?.error || "Couldn’t add that alert.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="alerts-page">
      <h1 className="page-title">Bank alerts</h1>
      <p className="page-intro">
        Let your bank’s alerts record your spending for you. The easiest way: when a bank SMS
        arrives, share it to KoboPath with one tap.
      </p>

      <Banner>{error}</Banner>
      {!data && !error && <Loader message="Loading your bank alerts…" />}

      {data && (
        <>
          {!isIOS() && <AndroidAppCard demo={data.demo} device={data.device} refresh={load} />}

          <ShareCard />

          <form className="panel alerts-card" onSubmit={readPasted}>
            <h2 className="panel-title">Paste an alert</h2>
            <p className="muted">
              Copy a bank SMS or email alert and paste it below. It looks something like:{" "}
              <code>Debit Amt:NGN5,000.00 Des:TRF TO TOLU Date:27/11/2026</code>
            </p>
            <textarea
              className="alerts-paste"
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setPreview(null);
              }}
              rows={5}
              placeholder="Paste your alert here…"
              maxLength={5000}
              aria-label="Alert text"
            />
            {pasteError && (
              <div className="banner banner-error" role="alert" style={{ marginBottom: 0 }}>
                {pasteError}
              </div>
            )}
            {preview && (
              <div className="alerts-preview">
                <span className={preview.type === "INCOME" ? "amount-positive" : "amount-negative"}>
                  {preview.type === "INCOME" ? "+" : "−"}
                  {formatMoney(preview.amount, currency)}
                </span>
                <span>{preview.description || "No description"}</span>
                <span className="muted small">
                  {new Date(preview.date).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })} ·{" "}
                  {preview.category}
                  {preview.readBy === "ai" && " · read by AI"}
                </span>
              </div>
            )}
            <div className="settings-actions">
              {!preview ? (
                <button type="submit" className="btn btn-secondary" disabled={busy === "read" || text.trim().length < 10}>
                  {busy === "read" ? "Reading…" : "Read alert"}
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={addPasted} disabled={busy === "add"}>
                  {busy === "add" ? "Adding…" : "Add transaction"}
                </button>
              )}
            </div>
          </form>

          <details className="panel alerts-card alerts-advanced">
            <summary className="panel-title">Advanced: forward alert emails automatically</summary>
            <p className="muted small">
              For people comfortable with Gmail settings. Sharing SMS alerts (above) is easier.
            </p>
          {data.demo ? (
            <p className="muted">Email forwarding is available on your own account.</p>
          ) : !data.emailConfigured ? (
            <div className="alerts-advanced-body">
              <h2 className="panel-title">Automatic email alerts aren’t switched on yet</h2>
              <p className="muted">
                Receiving forwarded emails needs an inbound email service connected to KoboPath.
                Once it’s set up, your private forwarding address appears here. You can paste alerts
                in the meantime.
              </p>
            </div>
          ) : (
            <div className="alerts-advanced-body">
              <h2 className="panel-title">Your private forwarding address</h2>
              <div className="alerts-address">
                <code>{data.address}</code>
                <button type="button" className="btn btn-primary btn-small" onClick={copyAddress}>
                  Copy
                </button>
              </div>
              <p className="muted small">
                Anything sent here is added to your account, so keep it private.{" "}
                <button type="button" className="link-inline" onClick={regenerate} disabled={busy === "regen"}>
                  Make a new address
                </button>
              </p>

              <h3 className="alerts-subtitle">Set up Gmail (one time, about 3 minutes)</h3>
              <ol className="alerts-steps">
                <li>
                  Open <strong>Gmail in a web browser</strong> (on a phone, use your browser’s “Desktop
                  site” option; the Gmail app can’t do this). Go to <strong>Settings → See all
                  settings → Forwarding and POP/IMAP → Add a forwarding address</strong> and paste the
                  address above.
                </li>
                <li>
                  Gmail sends a confirmation to that address. It appears here:{" "}
                  {data.emailWorking ? (
                    <span className="share-done">✓ Confirmed, alerts are arriving.</span>
                  ) : data.gmailLink ? (
                    <>
                      <a className="btn btn-primary btn-small" href={data.gmailLink} target="_blank" rel="noopener noreferrer">
                        Confirm forwarding in Gmail
                      </a>{" "}
                      Tap it and press <strong>Confirm</strong> on the page that opens. Leave forwarding
                      itself <strong>disabled</strong>, so only alerts are forwarded.{" "}
                      <span className="muted">Already confirmed? Skip to step 3; this changes to ✓ once your
                      first alert arrives.</span>
                    </>
                  ) : data.gmailCode ? (
                    <>
                      <span className="alerts-code">{data.gmailCode}</span>. Enter it in Gmail and click{" "}
                      <strong>Verify</strong>. Leave forwarding itself <strong>disabled</strong>, so only
                      alerts are forwarded.
                    </>
                  ) : (
                    <>
                      <em className="alerts-waiting">
                        <span className="alerts-waiting-dot" aria-hidden="true" />
                        waiting for Gmail (checking by itself)…
                      </em>{" "}
                      <button type="button" className="btn btn-secondary btn-small" onClick={refresh} disabled={busy === "refresh"}>
                        {busy === "refresh" ? "Checking…" : "Check now"}
                      </button>
                    </>
                  )}
                </li>
                <li>
                  Make a filter for your alerts: in Gmail’s search bar, search for your bank’s alert
                  emails, for example <code>subject:(alert OR debit OR credit)</code> or{" "}
                  <code>from:</code> your bank’s alert address. Click <strong>Create filter</strong>,
                  tick <strong>Forward it to</strong> and choose your KoboPath address.
                </li>
                <li>That’s it. New alerts appear below within a minute of reaching your inbox.</li>
              </ol>

              <label className="field alerts-account">
                If KoboPath can’t tell which bank an alert is from, put it in
                <select value={data.accountId || ""} onChange={(e) => saveAccount(e.target.value)}>
                  <option value="">No specific account</option>
                  {accounts.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          )}
          </details>

          <section className="panel alerts-card">
            <div className="panel-head">
              <h2>Recent alerts</h2>
              <button type="button" className="btn btn-secondary btn-small" onClick={refresh} disabled={busy === "refresh"}>
                {busy === "refresh" ? "Checking…" : "Refresh"}
              </button>
            </div>
            {data.recent.length === 0 ? (
              <p className="muted">No alerts yet.</p>
            ) : (
              <ul className="alerts-list">
                {data.recent.map((a) => {
                  const s = STATUS[a.status] || STATUS.failed;
                  return (
                    <li key={a.id} className="alerts-item">
                      <div className="alerts-item-main">
                        <strong title={a.description || undefined}>{a.merchant || a.description || a.subject || "Bank alert"}</strong>
                        <span className="muted small">
                          {a.source === "email" ? "Email" : a.source === "sms" ? "SMS" : a.source === "notification" ? "App notification" : "Pasted"} ·{" "}
                          {new Date(a.date || a.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                          {a.reason ? ` · ${a.reason}` : ""}
                        </span>
                      </div>
                      <div className="alerts-item-side">
                        {a.amount !== null && (
                          <span className={a.type === "INCOME" ? "amount-positive" : "amount-negative"}>
                            {a.type === "INCOME" ? "+" : "−"}
                            {formatMoney(a.amount, currency)}
                          </span>
                        )}
                        <span className={`alerts-status tone-${s.tone}`}>{s.label}</span>
                        {a.status === "imported" && !data.demo && (
                          <button type="button" className="link-inline alerts-remove" onClick={() => setRemoving(a)}>
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
            <p className="muted small">
              Added alerts appear in <Link to="/transactions">Transactions</Link>, sorted by your
              rules{data.demo ? "" : " and the AI assistant if it’s switched on"}. Each one goes into the
              account for its bank (OPay, GTBank, Moniepoint…); KoboPath adds that account, with the
              balance from the alert, the first time it sees a new bank.
            </p>
          </section>
        </>
      )}

      {removing && (
        <ConfirmDialog
          title="Remove this transaction?"
          confirmLabel="Remove"
          busy={busy === "remove"}
          onConfirm={removeAlert}
          onCancel={() => setRemoving(null)}
        >
          <p>
            {removing.type === "INCOME" ? "+" : "−"}
            {formatMoney(removing.amount ?? 0, currency)} · {removing.description || "Bank alert"} will be removed
            from your transactions. Use this when the same payment was added twice.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default Alerts;
