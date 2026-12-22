import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { IconGoals, IconOverview, IconTransactions, IconWallet, IconUser } from "./icons";

// Floating tab bar on phones: the five places people go most. The full menu
// (☰) is still there for everything else. One highlight pill slides between
// tabs while the label grows open, so switching feels like one smooth motion.
const TABS = [
  { to: "/", label: "Home", Icon: IconOverview },
  { to: "/transactions", label: "Activity", Icon: IconTransactions, also: ["/import", "/categories"] },
  { to: "/budgets", label: "Plan", Icon: IconGoals, also: ["/recurring", "/goals", "/debts", "/reports"] },
  { to: "/accounts", label: "Accounts", Icon: IconWallet, also: ["/net-worth"] },
  { to: "/settings", label: "Me", Icon: IconUser, also: ["/alerts"] },
];

export const OPEN_ASSISTANT = "kobopath:open-assistant";

const isActive = (tab, path) => path === tab.to || Boolean(tab.also?.includes(path));

// Sizes from the CSS: bar padding, gap, an icon-only tab, and the extra
// width an open tab adds around its label.
const PAD = 6;
const GAP = 2;
const TAB = 46;
const OPEN_EXTRA = 56;

// While the on-screen keyboard is up, the bar (and the AI button) step aside
// so they never sit on top of the box being typed in. Phones only.
const TYPING = 'input:not([type="checkbox"]):not([type="radio"]):not([type="button"]):not([type="submit"]):not([type="range"]):not([type="file"]), textarea, select, [contenteditable="true"]';

function useKeyboardOpen() {
  useEffect(() => {
    const touch = window.matchMedia?.("(pointer: coarse)").matches;
    if (!touch) return undefined;
    const root = document.documentElement;
    let typing = false;
    let timer = null;
    const vv = window.visualViewport;
    const update = () => {
      // A much shorter visible area also means the keyboard is up.
      const squeezed = vv ? vv.height < window.innerHeight * 0.75 : false;
      root.classList.toggle("kb-open", typing || squeezed);
    };
    const onIn = (e) => {
      if (!e.target.matches?.(TYPING)) return;
      clearTimeout(timer);
      typing = true;
      update();
      // Once the keyboard has slid up, bring the field into view above it.
      const field = e.target;
      setTimeout(() => field.scrollIntoView?.({ block: "center", behavior: "smooth" }), 300);
    };
    const onOut = (e) => {
      if (!e.target.matches?.(TYPING)) return;
      // A short wait so hopping between fields doesn't flash the bar.
      timer = setTimeout(() => {
        typing = Boolean(document.activeElement?.matches?.(TYPING));
        update();
      }, 150);
    };
    document.addEventListener("focusin", onIn);
    document.addEventListener("focusout", onOut);
    vv?.addEventListener("resize", update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("focusin", onIn);
      document.removeEventListener("focusout", onOut);
      vv?.removeEventListener("resize", update);
      root.classList.remove("kb-open");
    };
  }, []);
}

function BottomNav() {
  useKeyboardOpen();
  const { pathname } = useLocation();
  const navRef = useRef(null);
  const [labelWidths, setLabelWidths] = useState(null);
  // The pill starts moving the moment a finger touches a tab, without
  // waiting for the next page to finish drawing.
  const [pressed, setPressed] = useState(null);
  const routeIndex = TABS.findIndex((t) => isActive(t, pathname));
  const activeIndex = pressed ?? routeIndex;
  useEffect(() => setPressed(null), [pathname]);

  // Measure each label once (and again when the web font arrives), so the
  // pill can glide straight to where the tab will end up.
  useLayoutEffect(() => {
    const measure = () => {
      const labels = navRef.current?.querySelectorAll(".bottom-label");
      if (labels) setLabelWidths(Array.from(labels, (el) => Math.ceil(el.scrollWidth)));
    };
    measure();
    document.fonts?.ready.then(measure).catch(() => {});
  }, []);

  const pill =
    labelWidths && activeIndex >= 0
      ? { x: PAD + activeIndex * (TAB + GAP), w: OPEN_EXTRA + labelWidths[activeIndex] }
      : null;

  return (
    <nav className="bottom-nav" aria-label="Quick navigation" ref={navRef}>
      <span
        className={`bottom-pill${pill ? "" : " is-hidden"}`}
        aria-hidden="true"
        style={pill ? { transform: `translateX(${pill.x}px)`, width: pill.w } : undefined}
      />
      {TABS.map((tab, i) => {
        const { to, label, Icon } = tab;
        const on = i === activeIndex;
        return (
          <Link
            key={to}
            to={to}
            aria-label={label}
            aria-current={i === routeIndex ? "page" : undefined}
            className={`bottom-tab${on ? " is-active" : ""}`}
            onPointerDown={() => setPressed(i)}
            onPointerCancel={() => setPressed(null)}
            onClick={() => navigator.vibrate?.(8)}
          >
            <Icon width={20} height={20} />
            <span className="bottom-label" style={labelWidths ? { maxWidth: on ? labelWidths[i] : 0 } : undefined}>
              {label}
            </span>
          </Link>
        );
      })}
    </nav>
  );
}

export default BottomNav;
