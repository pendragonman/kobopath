import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { ago, dayKey, formatMoney, todayKey } from "../format";
import Banner from "../components/Banner";
import ConfirmDialog from "../components/ConfirmDialog";
import { useToast } from "../components/Toast";
import { canPromptInstall, isInstalled, isIOS, onInstallChange, promptInstall } from "../share";
import { APK_URL, isAndroid } from "../android";
import Money from "../components/Money";
import Modal from "../components/Modal";
import { ScreenHead } from "../components/Screen";
import { IconAlert, IconBattery, IconBell, IconCheck, IconEdit, IconMail, IconPhone, IconRepeat } from "../components/icons";

const STATUS = {
  imported: { label: "Added", tone: "ok" },
  duplicate: { label: "Already recorded", tone: "muted" },
  ignored: { label: "Not a transaction", tone: "muted" },
  failed: { label: "Couldn’t read", tone: "warn" },
  removed: { label: "Removed by you", tone: "muted" },
};
const SOURCE = { email: "Email", sms: "SMS", notification: "App notification" };
const sourceName = (a) => (a.source === "email" ? "an email" : a.source === "paste" ? "one you pasted" : a.subject || "your bank");
const alertTitle = (a) => a.merchant || a.description || a.subject || "Bank alert";
// "14:05" today, otherwise "3 Dec"
const readAt = (a) => {
  const at = new Date(a.createdAt);
  return dayKey(a.createdAt) === todayKey()
    ? at.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })
    : at.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
};


// What needs fixing on the phone, in plain words. Only the newer app says
// whether battery saving is off, and can be opened from here.
function problems(device) {
  if (!device?.connected) return [];
  const canOpen = isAndroid() && device.batteryFree != null;
  return [
    device.quiet && {
      Icon: IconPhone,
      title: "Your phone has gone quiet",
      text: `It last checked in ${ago(device.lastSeenAt)}. Open the KoboPath app on it. If it was removed, install it and connect again.`,
    },
    !device.smsAllowed && {
      Icon: IconMail,
      title: "Bank SMS are switched off",
      text: "In the KoboPath app, tap Allow next to bank SMS.",
      open: canOpen,
    },
    !device.notificationsAllowed && {
      Icon: IconBell,
      title: "Bank app notifications are switched off",
      text: "In the KoboPath app, allow notification access, so OPay, Moniepoint and bank chats in Google Messages are read too.",
      open: canOpen,
    },
    device.batteryFree === false && {
      Icon: IconBattery,
      title: "Battery saving can delay alerts",
      text: "In the KoboPath app, tap Allow under “Keep KoboPath awake”.",
      open: canOpen,
    },
  ].filter(Boolean);
}

// Is it working? The first thing on the page.
function Status({ data, last }) {
  const { device } = data;
  const byPhone = device?.connected;
  if (!byPhone && !data.emailWorking) {
    return (
      <section className="hero-card">
        <strong className="hero-line">{data.demo ? "Bank alerts work on your own account" : "Let your bank alerts do the work"}</strong>
        <span>
          {data.demo
            ? "On the demo you can still paste an alert below to see how it’s read."
            : isIOS()
              ? "Copy a bank SMS and paste it below, or forward your bank’s emails, and KoboPath records the payment."
              : "Connect your Android phone once. After that, every debit and credit is added by itself. OTPs and personal messages never leave your phone."}
        </span>
        {data.demo && !isIOS() && (
          <span>
            On your own account, the free Android app adds them by itself.{" "}
            <a className="hero-link" href={APK_URL}>
              Download for Android
            </a>
          </span>
        )}
        {device?.disconnectedAt && <span>Your phone was disconnected {ago(device.disconnectedAt)}.</span>}
      </section>
    );
  }
  const quiet = byPhone && device.quiet;
  return (
    <section className={`hero-card${quiet ? " is-over" : ""}`}>
      <span className="hero-top">
        <strong className="hero-line">{quiet ? "Not hearing from your phone" : "Reading your alerts"}</strong>
        {quiet ? <IconAlert width={24} height={24} /> : <IconCheck width={24} height={24} />}
      </span>
      <span>{last ? `Last one: ${sourceName(last)}, ${ago(last.createdAt)}` : "Nothing yet. The next debit or credit will show up here."}</span>
      <span className="hero-pills">
        {byPhone && (
          <>
            <span className={device.smsAllowed ? "is-on" : ""}>SMS {device.smsAllowed ? "on" : "off"}</span>
            <span className={device.notificationsAllowed ? "is-on" : ""}>Bank apps {device.notificationsAllowed ? "on" : "off"}</span>
          </>
        )}
        {data.emailWorking && <span className="is-on">Email on</span>}
      </span>
      {byPhone && (
        <span className="hero-small">
          {device.model || "Your phone"}
          {device.appVersion ? `, app ${device.appVersion}` : ""}, checked in {ago(device.lastSeenAt)}
        </span>
      )}
    </section>
  );
}

// A row that opens to show more.
function Fold({ Icon, title, note, children }) {
  return (
    <details className="fold">
      <summary className="list-row">
        <span className="list-icon">
          <Icon />
        </span>
        <span className="list-text">
          <strong>{title}</strong>
          <span>{note}</span>
        </span>
        <span className="list-chev" aria-hidden="true">
          ›
        </span>
      </summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

function AndroidAppCard({ device, refresh }) {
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
    <div className="alerts-android">
      {waiting && !connected && (
        <p className="muted small phone-waiting">
          <span className="alerts-waiting-dot" aria-hidden="true" /> Waiting for your phone… tap Connect in the app.
        </p>
      )}
      {connected ? (
        <>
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
          <button type="button" className="btn btn-danger-outline" onClick={disconnect} disabled={disconnecting}>
            {disconnecting ? "Disconnecting…" : "Disconnect this phone"}
          </button>
        </>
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
    </div>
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
    <div>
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
    </div>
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
  const [opened, setOpened] = useState(null); // the alert being looked at
  const [older, setOlder] = useState(false);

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
            ? "Payment added"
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

  const recent = data?.recent || [];
  const today = recent.filter((a) => dayKey(a.createdAt) === todayKey());
  const onlyToday = today.length > 0 && !older;
  const shown = onlyToday ? today : older ? recent : recent.slice(0, 5);
  const payments = today.filter((a) => a.status !== "ignored" && a.status !== "removed");
  const added = payments.filter((a) => a.status === "imported" || a.status === "duplicate").length;
  const last = recent.find((a) => a.source !== "paste");
  const connected = Boolean(data?.device?.connected);

  return (
    <div className="screen alerts-page">
      <ScreenHead
        title="Bank alerts"
        actions={[{ label: busy === "refresh" ? "Checking" : "Check now", Icon: IconRepeat, onClick: refresh, on: busy === "refresh", disabled: !data }]}
      />

      <Banner>{error}</Banner>
      {!data && !error && <div className="hero-card skeleton" aria-label="Loading" style={{ height: 140 }} />}

      {data && (
        <>
          <Status data={data} last={last} />

          {problems(data.device).map(({ Icon, title, text: how, open }) => (
            <div className="task-card" key={title}>
              <span className="list-icon is-warn">
                <Icon />
              </span>
              <span className="list-text is-wrap">
                <strong>{title}</strong>
                <span>{how}</span>
              </span>
              {open && (
                <a className="btn btn-primary btn-small" href="kobopath://open">
                  Fix
                </a>
              )}
            </div>
          ))}

          {!isIOS() && !connected && !data.demo && (
            <section className="plain-card">
              <h2>Connect your phone</h2>
              <AndroidAppCard device={data.device} refresh={load} />
            </section>
          )}

          {recent.length > 0 && (
            <>
              <div className="list-head">
                <h2>{onlyToday ? "Read today" : "Read lately"}</h2>
                {onlyToday && payments.length > 0 && (
                  <span className="muted">
                    {added} of {payments.length} added
                  </span>
                )}
              </div>
              <ul className="list-group">
                {shown.map((a) => {
                  const s = STATUS[a.status] || STATUS.failed;
                  const income = a.type === "INCOME";
                  return (
                    <li key={a.id} className="tx-row">
                      <button type="button" className="list-row" onClick={() => setOpened(a)}>
                        <span className={`status-dot tone-${s.tone}`} aria-hidden="true">
                          {s.tone === "ok" ? <IconCheck /> : s.tone === "warn" ? <IconAlert /> : <IconBell />}
                        </span>
                        <span className="list-text">
                          <strong>{alertTitle(a)}</strong>
                          <span>
                            {s.label} · {readAt(a)}
                          </span>
                        </span>
                        {a.amount !== null && (
                          <span className={`list-amount${income ? " is-in" : ""}`}>
                            <Money amount={a.amount} currency={currency} sign={income ? "+" : "−"} />
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
              {recent.length > shown.length && (
                <button type="button" className="btn btn-secondary show-more" onClick={() => setOlder(true)}>
                  Show older alerts
                </button>
              )}
            </>
          )}

          <div className="list-head">
            <h2>{connected ? "Other ways to add" : "Ways to add"}</h2>
          </div>
          <div className="list-group">
            <Fold Icon={IconEdit} title="Paste an alert" note="Copy a bank SMS or email and paste it">
          <form className="alerts-form" onSubmit={readPasted}>
            <p className="muted">
              It looks something like:{" "}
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
                  {busy === "add" ? "Adding…" : "Add payment"}
                </button>
              )}
            </div>
          </form>
            </Fold>

            <Fold Icon={IconPhone} title="Share a bank SMS" note={isIOS() ? "Android phones only for now" : "Press and hold the SMS, then Share"}>
              <ShareCard />
            </Fold>

            <Fold Icon={IconMail} title="Forward alert emails" note={data.emailWorking && data.emailConfigured ? "On, alerts are arriving" : "By itself, once set up in Gmail"}>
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
            </Fold>

            {connected && !isIOS() && (
              <Fold Icon={IconRepeat} title="Change or disconnect phone" note={data.device.model || "Your phone"}>
                <AndroidAppCard device={data.device} refresh={load} />
              </Fold>
            )}
          </div>

          <p className="muted alerts-foot">
            Added payments are in <Link to="/transactions">Activity</Link>, in the account for their bank. KoboPath adds
            a new bank by itself the first time it sees one.
          </p>
        </>
      )}

      {opened && (
        <Modal title={alertTitle(opened)} onClose={() => setOpened(null)} closeOnBackdrop sheet>
          {opened.amount !== null && (
            <p className="sheet-figure">
              <Money amount={opened.amount} currency={currency} sign={opened.type === "INCOME" ? "+" : "−"} />
            </p>
          )}
          <p className="muted">
            {(STATUS[opened.status] || STATUS.failed).label} · {SOURCE[opened.source] || "Pasted"}
            {opened.subject && opened.source !== "paste" ? ` from ${opened.subject}` : ""} · read {readAt(opened)}
          </p>
          {opened.description && opened.description !== alertTitle(opened) && <p className="sheet-text">{opened.description}</p>}
          {opened.reason && <p className="sheet-text">{opened.reason}</p>}
          {opened.status === "imported" && (
            <div className="modal-actions">
              {!data.demo && (
                <button
                  type="button"
                  className="btn btn-danger-outline"
                  onClick={() => {
                    setRemoving(opened);
                    setOpened(null);
                  }}
                >
                  Remove payment
                </button>
              )}
              <Link className="btn btn-primary" to="/transactions">
                Open Activity
              </Link>
            </div>
          )}
        </Modal>
      )}

      {removing && (
        <ConfirmDialog
          title="Remove this payment?"
          confirmLabel="Remove"
          busy={busy === "remove"}
          onConfirm={removeAlert}
          onCancel={() => setRemoving(null)}
        >
          <p>
            {removing.type === "INCOME" ? "+" : "−"}
            {formatMoney(removing.amount ?? 0, currency)} · {removing.description || "Bank alert"} will be removed
            from Activity. Use this when the same payment was added twice.
          </p>
        </ConfirmDialog>
      )}
    </div>
  );
}

export default Alerts;
