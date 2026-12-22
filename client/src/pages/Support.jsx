import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import ThemeToggle from "../components/ThemeToggle";
import { CONTACT_EMAIL } from "../legal";

// Help & support: common questions, and a form that emails the KoboPath team.
// Public, so people who can't sign in can still ask for help.

const FAQ = [
  {
    q: "How does KoboPath add my transactions by itself?",
    a: (
      <>
        Three ways, from easiest: the <strong>KoboPath Android app</strong> adds every bank SMS and
        bank app notification as it arrives; on any phone you can <strong>share a bank SMS</strong> to
        KoboPath in one tap; and you can <strong>forward bank alert emails</strong> automatically. All
        three are on the <Link to="/alerts">Bank alerts</Link> page. KoboPath never asks for your bank
        login.
      </>
    ),
  },
  {
    q: "A bank SMS wasn’t added. Why?",
    a: (
      <>
        Open Bank alerts and check the phone shows <strong>Connected</strong> with ✓ Bank SMS. If SMS
        is ✕, open the app and tap Allow; if Android says it’s a restricted setting, go to App info →
        ⋮ → Allow restricted settings. Only real debits and credits are added: OTPs, promotions and
        coupons are skipped on purpose.
      </>
    ),
  },
  {
    q: "The same payment shows up twice.",
    a: (
      <>
        KoboPath recognises one payment reported by SMS, email and notification, but if two slip
        through, open <Link to="/alerts">Bank alerts</Link>, tap the extra one and choose Remove payment.
        To delete several at once, open <Link to="/transactions">Activity</Link>, tap the three dots, then
        Select several.
      </>
    ),
  },
  {
    q: "How do I import a PDF statement with a password?",
    a: (
      <>
        Go to <Link to="/import">Import</Link> and choose the PDF. KoboPath asks for the password and
        uses it only on your device to open the file; the file and password are never uploaded.
        Banks usually use your account number, date of birth or a code from their email.
      </>
    ),
  },
  {
    q: "How is “Safe to spend” worked out?",
    a: (
      <>
        Money in your everyday accounts (cash, bank, wallet) minus bills expected before your next
        income, divided by the days left. Savings, investments, cards and loans aren’t counted. Tap
        the three dots beside it on Home to see the figures.
      </>
    ),
  },
  {
    q: "Who can see my financial data?",
    a: (
      <>
        Only you. We don’t sell data or show ads. The <Link to="/privacy">Privacy Policy</Link> lists
        exactly what’s stored and which services help run KoboPath.
      </>
    ),
  },
  {
    q: "How do I download or delete my data?",
    a: (
      <>
        In <Link to="/settings">Settings</Link>: “Your data” downloads everything, and the Danger zone
        deletes your account and all of its data for good.
      </>
    ),
  },
];

function Support() {
  const { user } = useAuth();
  const [topics, setTopics] = useState([]);
  const [form, setForm] = useState({ name: "", email: "", topic: "", message: "" });
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    document.title = "Help & support · KoboPath";
    api
      .get("/support/topics")
      .then((res) => setTopics(res.data.topics))
      .catch(() => {});
    return () => {
      document.title = "KoboPath — Personal Finance Tracker";
    };
  }, []);

  useEffect(() => {
    if (user) setForm((f) => ({ ...f, name: f.name || user.name || "", email: f.email || (user.demo ? "" : user.email) }));
  }, [user]);

  const update = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  async function send(e) {
    e.preventDefault();
    setError("");
    setSending(true);
    try {
      await api.post("/support", { ...form, topic: form.topic || topics[topics.length - 1] });
      setSent(true);
    } catch (err) {
      setError(err.response?.data?.error || "We couldn’t send that. Please email us instead.");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="legal">
      <header className="legal-bar">
        <Link to="/" className="brand legal-brand">
          KoboPath
        </Link>
        <ThemeToggle />
      </header>

      <main className="legal-main support-main">
        <p className="legal-eyebrow">Help</p>
        <h1 className="legal-title">Help &amp; support</h1>
        <p className="legal-intro">Answers to common questions, and a way to reach us if you’re stuck.</p>

        <section className="support-section">
          <h2>Common questions</h2>
          <div className="faq">
            {FAQ.map((item) => (
              <details key={item.q} className="faq-item">
                <summary>{item.q}</summary>
                <div className="faq-answer">{item.a}</div>
              </details>
            ))}
          </div>
        </section>

        <section className="support-section" id="contact">
          <h2>Contact us</h2>
          {sent ? (
            <div className="support-sent">
              <span className="support-sent-icon" aria-hidden="true">✓</span>
              <div>
                <strong>Message sent</strong>
                <p>Thanks{form.name ? `, ${form.name.split(/\s+/)[0]}` : ""}. We’ll reply to {form.email}, usually within two working days.</p>
              </div>
            </div>
          ) : (
            <form className="support-form kp-form" onSubmit={send}>
              <div className="support-row">
                <label className="field">
                  Your name
                  <input value={form.name} onChange={update("name")} maxLength={80} required />
                </label>
                <label className="field">
                  Email for our reply
                  <input type="email" value={form.email} onChange={update("email")} required />
                </label>
              </div>
              <label className="field">
                What’s it about?
                <select value={form.topic} onChange={update("topic")} required>
                  <option value="" disabled>
                    Choose a topic
                  </option>
                  {topics.map((t) => (
                    <option key={t} value={t}>
                      {t}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                Message
                <textarea
                  value={form.message}
                  onChange={update("message")}
                  rows={6}
                  maxLength={3000}
                  required
                  placeholder="What happened, and what did you expect? Screenshots help: you can send them by email."
                />
              </label>
              {error && (
                <div className="banner banner-error" role="alert">
                  {error}
                </div>
              )}
              <div className="settings-actions">
                <button type="submit" className="btn btn-primary" disabled={sending}>
                  {sending ? "Sending…" : "Send message"}
                </button>
                <span className="muted small">
                  Or email <a href={`mailto:${CONTACT_EMAIL}`}>{CONTACT_EMAIL}</a>
                </span>
              </div>
            </form>
          )}
        </section>

        <p className="legal-other">
          <Link to="/terms">Terms of Service</Link> · <Link to="/privacy">Privacy Policy</Link>
          {user && (
            <>
              {" "}
              · <Link to="/">Back to KoboPath</Link>
            </>
          )}
        </p>
      </main>
    </div>
  );
}

export default Support;
