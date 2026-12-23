import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import {
  IconWallet,
  IconTransactions,
  IconBudget,
  IconGoals,
  IconReports,
  IconOverview,
} from "../components/icons";
import { APK_URL } from "../android";
import "./landing.css";

const SPARK_POINTS = "0,46 18,40 36,42 54,32 72,35 90,24 108,28 126,18 144,22 162,12 180,16 198,8";


const IconDownload = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 4v11" />
    <path d="m7 10 5 5 5-5" />
    <path d="M5 20h14" />
  </svg>
);

const IconShieldCheck = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M12 3 5 6v5c0 4.5 3 8.3 7 10 4-1.7 7-5.5 7-10V6l-7-3Z" />
    <path d="m9 12 2 2 4-4" />
  </svg>
);

function Sparkline({ className = "" }) {
  return (
    <svg
      className={`lp-spark ${className}`}
      viewBox="0 0 200 56"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lp-spark-fill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--lp-mint)" stopOpacity="0.35" />
          <stop offset="100%" stopColor="var(--lp-mint)" stopOpacity="0" />
        </linearGradient>
      </defs>
      <polygon points={`${SPARK_POINTS} 200,56 0,56`} fill="url(#lp-spark-fill)" />
      <polyline
        points={SPARK_POINTS}
        fill="none"
        stroke="var(--lp-mint)"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

/* --- Motion helpers ------------------------------------------------------ */

function usePrefersReducedMotion() {
  const query = "(prefers-reduced-motion: reduce)";
  const [reduced, setReduced] = useState(
    () => typeof window !== "undefined" && window.matchMedia?.(query).matches
  );
  useEffect(() => {
    const media = window.matchMedia?.(query);
    if (!media) return;
    const onChange = () => setReduced(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

// Tracks whether an element is on screen, and whether it ever has been.
function useInView(ref, threshold = 0.3) {
  const [inView, setInView] = useState(false);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setInView(true);
      setSeen(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        setInView(entry.isIntersecting);
        if (entry.isIntersecting) setSeen(true);
      },
      { threshold }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [ref, threshold]);
  return { inView, seen };
}

// Counts from 0 up to `target` once `start` turns true.
function useCountUp(target, start, reduced, duration = 1400) {
  const [value, setValue] = useState(0);
  useEffect(() => {
    if (!start) return;
    if (reduced) {
      setValue(target);
      return;
    }
    let frame;
    const began = performance.now();
    const tick = (now) => {
      // A frame's timestamp can be a little before `began` (after a heavy
      // render, such as leaving the demo); clamp so the count never goes negative.
      const progress = Math.min(1, Math.max(0, (now - began) / duration));
      const eased = 1 - Math.pow(1 - progress, 3);
      setValue(Math.round(target * eased));
      if (progress < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target, start, reduced, duration]);
  return value;
}

const naira = (value) => `₦${Math.round(value).toLocaleString("en-NG")}`;

/* --- Interactive balance chart ------------------------------------------- */

const BALANCE_HISTORY = [
  318400, 335200, 329800, 352600, 347100, 371900, 365300, 398700, 391200, 428500, 419800, 482300,
];

const CHART_W = 200;
const CHART_H = 56;

function balancePoints() {
  const min = Math.min(...BALANCE_HISTORY);
  const max = Math.max(...BALANCE_HISTORY);
  const today = new Date();
  return BALANCE_HISTORY.map((value, index) => {
    const date = new Date(today);
    date.setDate(today.getDate() - (BALANCE_HISTORY.length - 1 - index) * 7);
    return {
      value,
      x: (index / (BALANCE_HISTORY.length - 1)) * CHART_W,
      y: 6 + (1 - (value - min) / (max - min)) * (CHART_H - 12),
      label: index === BALANCE_HISTORY.length - 1
        ? "Today"
        : date.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
    };
  });
}

function BalanceChart({ drawn }) {
  const points = useMemo(balancePoints, []);
  const [active, setActive] = useState(null);
  const [touched, setTouched] = useState(false);
  const line = points.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

  function indexFromEvent(event) {
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    return Math.round(ratio * (points.length - 1));
  }

  function onPointer(event) {
    setActive(indexFromEvent(event));
    setTouched(true);
  }

  function onKeyDown(event) {
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
    event.preventDefault();
    setTouched(true);
    setActive((current) => {
      const from = current ?? points.length - 1;
      const next = from + (event.key === "ArrowRight" ? 1 : -1);
      return Math.min(points.length - 1, Math.max(0, next));
    });
  }

  const point = active === null ? null : points[active];
  const pct = point ? (point.x / CHART_W) * 100 : 0;
  const top = point ? (point.y / CHART_H) * 100 : 0;
  // Keep the tooltip inside the chart: above the dot when it sits low, below
  // it when it sits high.
  const tipBelow = top < 50;

  return (
    <div className={`lp-chart${drawn ? " is-drawn" : ""}`}>
      <div
        className="lp-chart-hit"
        tabIndex={0}
        role="group"
        aria-label="Balance over the last 12 weeks. Use the left and right arrow keys to read values."
        onPointerDown={onPointer}
        onPointerMove={onPointer}
        onPointerLeave={(event) => event.pointerType === "mouse" && setActive(null)}
        onKeyDown={onKeyDown}
        onBlur={() => setActive(null)}
      >
        <svg
          className="lp-spark lp-dash-spark"
          viewBox={`0 0 ${CHART_W} ${CHART_H}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="lp-chart-fill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="var(--lp-mint)" stopOpacity="0.35" />
              <stop offset="100%" stopColor="var(--lp-mint)" stopOpacity="0" />
            </linearGradient>
          </defs>
          <polygon
            className="lp-chart-area"
            points={`${line} ${CHART_W},${CHART_H} 0,${CHART_H}`}
            fill="url(#lp-chart-fill)"
          />
          <polyline
            points={line}
            fill="none"
            stroke="var(--lp-mint)"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
        </svg>

        {point && (
          <>
            <span className="lp-chart-guide" style={{ left: `${pct}%` }} aria-hidden="true" />
            <span
              className="lp-chart-dot"
              style={{ left: `${pct}%`, top: `${top}%` }}
              aria-hidden="true"
            />
            <span
              className="lp-chart-tip"
              style={{
                left: `${pct}%`,
                top: `${top}%`,
                transform: tipBelow
                  ? `translate(-${pct}%, 14px)`
                  : `translate(-${pct}%, calc(-100% - 14px))`,
              }}
            >
              <strong>{naira(point.value)}</strong>
              <span>{point.label}</span>
            </span>
          </>
        )}
      </div>
      <p className={`lp-chart-hint${touched ? " is-hidden" : ""}`} aria-hidden="true">
        Tap or drag across the chart
      </p>
      <span className="lp-sr-only" aria-live="polite">
        {point ? `${point.label}: ${naira(point.value)}` : ""}
      </span>
    </div>
  );
}

function Ring({ percent = 78, label, sub, animated = false, filled: fill = true }) {
  const r = 34;
  const c = 2 * Math.PI * r;
  const filled = (percent / 100) * c;
  const reduced = usePrefersReducedMotion();
  const shown = useCountUp(percent, animated && fill, reduced, 1200);
  const arc = animated
    ? {
        pathLength: 100,
        strokeDasharray: "100 100",
        strokeDashoffset: fill ? 100 - percent : 100,
        className: "lp-ring-arc",
      }
    : { strokeDasharray: `${filled} ${c - filled}` };
  return (
    <div className="lp-ring-wrap">
      <svg className="lp-ring" viewBox="0 0 84 84" aria-hidden="true">
        <circle cx="42" cy="42" r={r} fill="none" stroke="var(--lp-line-soft)" strokeWidth="8" />
        <circle
          cx="42"
          cy="42"
          r={r}
          fill="none"
          stroke="var(--lp-mint)"
          strokeWidth="8"
          strokeLinecap="round"
          transform="rotate(-90 42 42)"
          {...arc}
        />
      </svg>
      <span className="lp-ring-value">{animated ? shown : percent}%</span>
      {label && <span className="lp-ring-label">{label}</span>}
      {sub && <span className="lp-ring-sub">{sub}</span>}
    </div>
  );
}

/* --- Live activity feed -------------------------------------------------- */

const INITIAL_ROWS = [
  { name: "Salary — Paystack", meta: "Today · Income", amount: "+₦210,000", tone: "in" },
  { name: "Jumia", meta: "Yesterday · Shopping", amount: "−₦12,400", tone: "out" },
  { name: "Uber", meta: "Mon · Transport", amount: "−₦3,200", tone: "out" },
];

const INCOMING_ROWS = [
  { name: "Chicken Republic", meta: "Just now · Food", amount: "−₦4,850", tone: "out" },
  { name: "Freelance invoice", meta: "Just now · Income", amount: "+₦65,000", tone: "in" },
  { name: "Bolt", meta: "Just now · Transport", amount: "−₦2,700", tone: "out" },
  { name: "IKEDC token", meta: "Just now · Bills", amount: "−₦15,000", tone: "out" },
  { name: "Shoprite", meta: "Just now · Food", amount: "−₦18,300", tone: "out" },
  { name: "Transfer from Opay", meta: "Just now · Income", amount: "+₦20,000", tone: "in" },
  { name: "Netflix", meta: "Just now · Entertainment", amount: "−₦4,400", tone: "out" },
];

function Transactions({ live = false }) {
  const [rows, setRows] = useState(() => INITIAL_ROWS.map((row, i) => ({ ...row, id: `seed-${i}` })));
  const next = useRef(0);

  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => {
      if (document.hidden) return;
      const row = INCOMING_ROWS[next.current % INCOMING_ROWS.length];
      next.current += 1;
      setRows((current) => [{ ...row, id: `live-${next.current}`, fresh: true }, ...current].slice(0, 3));
    }, 3200);
    return () => clearInterval(timer);
  }, [live]);

  return (
    <ul className="lp-rows">
      {rows.map((row) => (
        <li key={row.id} className={`lp-row${row.fresh ? " is-new" : ""}`}>
          <span className={`lp-row-dot ${row.tone}`} aria-hidden="true" />
          <span className="lp-row-main">
            <span className="lp-row-name">{row.name}</span>
            <span className="lp-row-meta">{row.meta}</span>
          </span>
          <span className={`lp-row-amount ${row.tone}`}>{row.amount}</span>
        </li>
      ))}
    </ul>
  );
}

/* --- Dashboard preview --------------------------------------------------- */

function DashboardPreview({ onDemo, demoBusy, demoError }) {
  const ref = useRef(null);
  const reduced = usePrefersReducedMotion();
  const { inView, seen } = useInView(ref);
  const started = seen || reduced;

  const balance = useCountUp(482300, started, reduced);
  const income = useCountUp(210000, started, reduced);
  const spending = useCountUp(86400, started, reduced);
  const saved = useCountUp(123600, started, reduced);

  return (
    <div className="lp-preview-wrap" id="preview" ref={ref}>
      <div
        className="lp-window"
        role="group"
        aria-label="Preview of the KoboPath dashboard with sample data"
      >
        <div className="lp-window-bar" aria-hidden="true">
          <span />
          <span />
          <span />
        </div>
        <div className="lp-dash">
          <div className="lp-dash-head">
            <div>
              <span className="lp-dash-eyebrow">Total balance</span>
              <strong className="lp-dash-balance">{naira(balance)}</strong>
            </div>
            <div className="lp-dash-delta">
              <span className="lp-chip lp-chip-in">+12.4%</span>
              <span className="lp-dash-period">this month</span>
            </div>
          </div>

          <BalanceChart drawn={started} />

          <div className="lp-dash-stats">
            <div className="lp-mini">
              <span className="lp-mini-label">Income</span>
              <span className="lp-mini-value in">+{naira(income)}</span>
            </div>
            <div className="lp-mini">
              <span className="lp-mini-label">Spending</span>
              <span className="lp-mini-value">−{naira(spending)}</span>
            </div>
            <div className="lp-mini">
              <span className="lp-mini-label">Saved</span>
              <span className="lp-mini-value">{naira(saved)}</span>
            </div>
          </div>

          <div className="lp-dash-grid">
            <div className="lp-panel">
              <span className="lp-panel-title">Monthly budget</span>
              <Ring percent={78} label="used" sub="₦78k of ₦100k" animated filled={started} />
            </div>
            <div className="lp-panel">
              <span className="lp-panel-title">Recent activity</span>
              <Transactions live={inView && !reduced} />
            </div>
          </div>
        </div>
      </div>

      <div className="lp-demo-cta">
        <button
          type="button"
          className="lp-btn lp-btn-ghost lp-btn-lg"
          onClick={onDemo}
          disabled={demoBusy}
        >
          {demoBusy ? "Opening demo…" : "Explore the live demo →"}
        </button>
        <p className="lp-hero-note">Real app, sample data. No sign-up needed.</p>
        {demoError && (
          <p className="lp-demo-error" role="alert">
            {demoError}
          </p>
        )}
      </div>
    </div>
  );
}

const BADGES = [
  { Icon: IconWallet, position: "lp-badge--tl", label: "Accounts" },
  { Icon: IconTransactions, position: "lp-badge--tr", label: "Transactions" },
  { Icon: IconBudget, position: "lp-badge--bl", label: "Budgets" },
  { Icon: IconGoals, position: "lp-badge--br", label: "Goals" },
];

function Landing() {
  const [menuOpen, setMenuOpen] = useState(false);
  const { startDemo } = useAuth();
  const navigate = useNavigate();
  const [demoBusy, setDemoBusy] = useState(false);
  const [demoError, setDemoError] = useState("");

  async function openDemo() {
    setDemoBusy(true);
    setDemoError("");
    try {
      await startDemo();
      window.scrollTo(0, 0);
      navigate("/");
    } catch (err) {
      setDemoError(err.response?.data?.error || "We couldn’t open the demo. Please try again.");
      setDemoBusy(false);
    }
  }

  useEffect(() => {
    if (!menuOpen) return;

    const onKeyDown = (event) => {
      if (event.key === "Escape") setMenuOpen(false);
    };
    const onPointerDown = (event) => {
      if (!event.target.closest(".lp-nav")) setMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth > 900) setMenuOpen(false);
    };

    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("resize", onResize);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("resize", onResize);
    };
  }, [menuOpen]);

  return (
    <div className="lp">
      <header className="lp-nav">
        <a className="lp-wordmark" href="#top" aria-label="KoboPath home">
          KoboPath
        </a>
        <div className="lp-nav-right">
          <nav className="lp-nav-links" aria-label="Landing">
            <a href="#how">How it works</a>
            <a href="#features">Features</a>
            <a href="#preview">Dashboard</a>
            <a href="#contact">Contact</a>
          </nav>
          <div className="lp-nav-actions">
            <Link className="lp-btn lp-btn-ghost" to="/login">
              Log in
            </Link>
            <Link className="lp-btn lp-btn-primary" to="/signup">
              Get started
            </Link>
            <button
              type="button"
              className={`lp-menu-toggle${menuOpen ? " is-open" : ""}`}
              aria-label={menuOpen ? "Close menu" : "Open menu"}
              aria-expanded={menuOpen}
              aria-controls="lp-mobile-menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <span />
              <span />
              <span />
            </button>
          </div>

          {menuOpen && (
            <nav id="lp-mobile-menu" className="lp-mobile-menu" aria-label="Landing mobile">
              <a href="#how" onClick={() => setMenuOpen(false)}>
                How it works
              </a>
              <a href="#features" onClick={() => setMenuOpen(false)}>
                Features
              </a>
              <a href={APK_URL} onClick={() => setMenuOpen(false)}>
                Android app
              </a>
              <a href="#preview" onClick={() => setMenuOpen(false)}>
                Dashboard
              </a>
              <a href="#contact" onClick={() => setMenuOpen(false)}>
                Contact
              </a>
              <Link className="lp-mobile-menu-login" to="/login" onClick={() => setMenuOpen(false)}>
                Log in
              </Link>
            </nav>
          )}
        </div>
      </header>

      <main id="top">
        <section className="lp-hero" aria-labelledby="lp-hero-title">
          <div className="lp-grid-bg" aria-hidden="true" />
          <div className="lp-hero-inner">
            {BADGES.map(({ Icon, position, label }, i) => (
              <span key={i} className={`lp-badge ${position}`} aria-hidden="true">
                <Icon />
                <span className="lp-badge-label">{label}</span>
              </span>
            ))}

            <span className="lp-pill">Automatic · No bank logins</span>
            <h1 id="lp-hero-title" className="lp-hero-title">
              Every naira, <span className="lp-hl">accounted</span> for.
            </h1>
            <p className="lp-hero-sub">
              KoboPath records your transactions for you from your bank SMS, bank app
              notifications and alert emails. No bank logins, no typing. Then it shows what’s
              safe to spend until payday.
            </p>
            <div className="lp-cta-row">
              <Link className="lp-btn lp-btn-primary lp-btn-lg" to="/signup">
                Create your free account
              </Link>
              <Link className="lp-btn lp-btn-ghost lp-btn-lg" to="/login">
                Log in
              </Link>
            </div>
            <p className="lp-hero-note">
              Free while in beta · No card required ·{" "}
              <button type="button" className="lp-demo-link" onClick={openDemo} disabled={demoBusy}>
                {demoBusy ? "Opening demo…" : "Try the live demo"}
              </button>
            </p>
          </div>

          <DashboardPreview onDemo={openDemo} demoBusy={demoBusy} demoError={demoError} />
        </section>

        <section className="lp-how" id="how" aria-labelledby="lp-how-title">
          <div className="lp-section-head">
            <span className="lp-eyebrow">How it works</span>
            <h2 id="lp-how-title" className="lp-h2">
              Your bank already tells you. KoboPath writes it down.
            </h2>
            <p className="lp-section-sub">
              Every debit and credit alert your bank sends becomes a transaction, sorted into a
              category, without you typing a thing.
            </p>
          </div>

          <ol className="lp-steps">
            <li className="lp-step">
              <span className="lp-step-num">1</span>
              <h3>Bank SMS &amp; app notifications</h3>
              <p>
                The free Android app reads alerts from your bank’s SMS and its app
                notifications (OPay, Moniepoint, GTBank and more) the moment they arrive.
              </p>
              <a className="lp-btn lp-btn-primary lp-step-btn" href={APK_URL}>
                <IconDownload /> Download for Android
              </a>
              <span className="lp-step-note">Free · about 2 MB · open the file and tap Install</span>
            </li>
            <li className="lp-step">
              <span className="lp-step-num">2</span>
              <h3>Alert emails</h3>
              <p>
                Set up one Gmail filter and every alert email your bank sends is forwarded and
                recorded. Works on iPhone and laptop too.
              </p>
            </li>
            <li className="lp-step">
              <span className="lp-step-num">3</span>
              <h3>See where it went</h3>
              <p>
                Spending sorted by itself, bills spotted before they’re due, what’s safe to spend
                each day, and a short summary in your inbox every Monday.
              </p>
            </li>
          </ol>

          <p className="lp-trust">
            <IconShieldCheck /> We never ask for your bank login, PIN, BVN or card details.
            KoboPath only reads the alerts your bank already sends you, and you can delete
            everything at any time.
          </p>
        </section>

        <section className="lp-features" id="features" aria-labelledby="lp-features-title">
          <div className="lp-section-head">
            <span className="lp-eyebrow">Cutting-edge features</span>
            <h2 id="lp-features-title" className="lp-h2">
              Built for the way money actually moves.
            </h2>
            <p className="lp-section-sub">
              Five quiet, well-made tools that replace the spreadsheet, the notes app and the
              monthly panic.
            </p>
          </div>

          <div className="lp-bento">
            <article className="lp-card lp-span-2">
              <div className="lp-mock">
                <div className="lp-bars" aria-hidden="true">
                  {[38, 64, 47, 82, 58, 94, 70].map((h, i) => (
                    <span key={i} style={{ height: `${h}%` }} className={i === 5 ? "hot" : ""} />
                  ))}
                </div>
              </div>
              <h3>Budgets that hold the line</h3>
              <p>Set a limit per category and watch it fill. Overspend shows up immediately, not at month-end.</p>
            </article>

            <article className="lp-card lp-span-2">
              <div className="lp-mock lp-mock-center">
                <Ring percent={64} label="of goal" sub="Lagos trip · ₦128,000" />
              </div>
              <h3>Savings goals, tracked automatically</h3>
              <p>Name the thing you're saving for, set the target, and let the progress ring do the nagging.</p>
            </article>

            <article className="lp-card lp-span-2">
              <div className="lp-mock lp-mock-center">
                <div className="lp-donut" aria-hidden="true">
                  <span className="lp-donut-hole" />
                </div>
                <div className="lp-legend" aria-hidden="true">
                  <span><i className="a" />Housing</span>
                  <span><i className="b" />Food</span>
                  <span><i className="c" />Transport</span>
                </div>
              </div>
              <h3>Spending, sorted by itself</h3>
              <p>Transactions from your bank alerts land already categorised, so the donut is right before you open the app.</p>
            </article>

            <article className="lp-card lp-span-3">
              <div className="lp-mock">
                <ul className="lp-account-rows" aria-hidden="true">
                  <li><span>GTBank · Current</span><strong>₦312,400</strong></li>
                  <li><span>Kuda · Savings</span><strong>₦128,900</strong></li>
                  <li><span>USD wallet</span><strong>$240.00</strong></li>
                </ul>
              </div>
              <h3>Every account in one view</h3>
              <p>Naira, dollars, bank or wallet — one balance that already accounts for transfers between them.</p>
            </article>

            <article className="lp-card lp-span-3">
              <div className="lp-mock">
                <Sparkline className="lp-report-spark" />
                <div className="lp-report-chips" aria-hidden="true">
                  <span className="lp-chip">Food ↓ 8%</span>
                  <span className="lp-chip">Transport ↑ 3%</span>
                  <span className="lp-chip">Saved ₦123.6k</span>
                </div>
              </div>
              <h3>Reports in seconds</h3>
              <p>Monthly breakdowns, category trends and savings rate, generated from your own data — no exports.</p>
            </article>
          </div>
        </section>

        <section className="lp-final-cta" aria-labelledby="lp-cta-title">
          <div className="lp-grid-bg" aria-hidden="true" />
          <div className="lp-final-inner">
            <span className="lp-eyebrow">Start today</span>
            <h2 id="lp-cta-title" className="lp-cta-title">
              Take control of your <span className="lp-mark">finances</span> before it controls
              you.
            </h2>
            <p className="lp-final-sub">
              Set up in two minutes. Your first month of clarity is free.
            </p>
            <div className="lp-cta-row">
              <Link className="lp-btn lp-btn-primary lp-btn-lg" to="/signup">
                Get started free
              </Link>
              <Link className="lp-btn lp-btn-ghost lp-btn-lg" to="/login">
                I already have an account
              </Link>
            </div>
          </div>
        </section>

        <section className="lp-contact-bar" id="contact" aria-labelledby="lp-contact-title">
          <div className="lp-contact-inner">
            <div>
              <h2 id="lp-contact-title" className="lp-contact-title">How can we help?</h2>
              <p className="lp-contact-sub">Questions, bugs, or a feature you want next — tell us.</p>
            </div>
            <div className="lp-contact-actions">
              <a className="lp-contact-link" href="mailto:abdussamadowoseni28@gmail.com">
                Contact us
                <span aria-hidden="true">→</span>
              </a>
              <ul className="lp-socials" aria-label="Social links">
                <li>
                  <a href="https://github.com/pendragonman" aria-label="GitHub" target="_blank" rel="noreferrer">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 2a10 10 0 0 0-3.16 19.49c.5.09.68-.22.68-.48v-1.7c-2.78.6-3.37-1.34-3.37-1.34-.46-1.16-1.11-1.47-1.11-1.47-.91-.62.07-.6.07-.6 1 .07 1.53 1.03 1.53 1.03.89 1.53 2.34 1.09 2.91.83.09-.65.35-1.09.63-1.34-2.22-.25-4.56-1.11-4.56-4.95 0-1.09.39-1.98 1.03-2.68-.1-.25-.45-1.27.1-2.65 0 0 .84-.27 2.75 1.02a9.5 9.5 0 0 1 5 0c1.91-1.29 2.75-1.02 2.75-1.02.55 1.38.2 2.4.1 2.65.64.7 1.03 1.59 1.03 2.68 0 3.85-2.34 4.7-4.57 4.94.36.31.68.92.68 1.85v2.74c0 .27.18.58.69.48A10 10 0 0 0 12 2Z" /></svg>
                  </a>
                </li>
                <li>
                  <a href="https://linkedin.com/in/abdul-samad-owoseni" aria-label="LinkedIn" target="_blank" rel="noreferrer">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M4.98 3.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5ZM3 9h4v12H3V9Zm7 0h3.8v1.7h.05c.53-1 1.83-2.05 3.77-2.05 4.03 0 4.78 2.65 4.78 6.1V21h-4v-5.4c0-1.29-.02-2.95-1.8-2.95-1.8 0-2.08 1.4-2.08 2.85V21h-4V9Z" /></svg>
                  </a>
                </li>
                <li>
                  <a href="https://x.com" aria-label="X" target="_blank" rel="noreferrer">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M17.5 3h3.2l-7 8 8.2 10h-6.4l-5-6.1L4.7 21H1.5l7.5-8.6L1 3h6.6l4.5 5.6L17.5 3Zm-1.1 16h1.8L6.8 4.8H4.9L16.4 19Z" /></svg>
                  </a>
                </li>
                <li>
                  <a href="mailto:abdussamadowoseni28@gmail.com" aria-label="Email">
                    <svg viewBox="0 0 24 24" aria-hidden="true"><path fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" d="M3 6.5h18v11H3v-11Zm0 .5 9 7 9-7" /></svg>
                  </a>
                </li>
              </ul>
            </div>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-footer-meta">
          <span>© {new Date().getFullYear()} KoboPath</span>
          <span>Built by Abdul-Samad Owoseni</span>
          <span className="lp-footer-links">
            <Link to="/login">Log in</Link>
            <Link to="/signup">Sign up</Link>
            <a href={APK_URL}>Android app</a>
            <Link to="/privacy">Privacy</Link>
            <Link to="/terms">Terms</Link>
          </span>
        </div>
        <div className="lp-footer-wordmark" aria-hidden="true">KoboPath</div>
      </footer>
    </div>
  );
}

export default Landing;
