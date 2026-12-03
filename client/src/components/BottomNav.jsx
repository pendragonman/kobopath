import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { IconOverview, IconTransactions, IconWallet, IconUser } from "./icons";

// Floating tab bar on phones: the four places people go most. The full menu
// (☰) is still there for everything else. One highlight pill slides between
// tabs while the label grows open, so switching feels like one smooth motion.
const TABS = [
  { to: "/", label: "Home", Icon: IconOverview, end: true },
  { to: "/transactions", label: "Activity", Icon: IconTransactions },
  { to: "/accounts", label: "Accounts", Icon: IconWallet },
  { to: "/settings", label: "Me", Icon: IconUser },
];

export const OPEN_ASSISTANT = "kobopath:open-assistant";

const isActive = (tab, path) => (tab.end ? path === tab.to : path === tab.to || path.startsWith(`${tab.to}/`));

// Sizes from the CSS: bar padding, gap, an icon-only tab, and the extra
// width an open tab adds around its label.
const PAD = 6;
const GAP = 2;
const TAB = 50;
const OPEN_EXTRA = 60;

function BottomNav() {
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
        const { to, label, Icon, end } = tab;
        const on = i === activeIndex;
        return (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={`bottom-tab${on ? " is-active" : ""}`}
            onPointerDown={() => setPressed(i)}
            onPointerCancel={() => setPressed(null)}
            onClick={() => navigator.vibrate?.(8)}
          >
            <Icon width={20} height={20} />
            <span className="bottom-label" style={labelWidths ? { maxWidth: on ? labelWidths[i] : 0 } : undefined}>
              {label}
            </span>
          </NavLink>
        );
      })}
    </nav>
  );
}

export default BottomNav;
