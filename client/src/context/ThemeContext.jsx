import { createContext, useContext, useEffect, useState } from "react";
import { flushSync } from "react-dom";

const ThemeContext = createContext(null);
const STORAGE_KEY = "theme";
const REVEAL_MS = 650;
let fadeTimer;

function applyTheme(theme) {
  if (theme === "light" || theme === "dark") {
    document.documentElement.setAttribute("data-theme", theme);
  } else {
    document.documentElement.removeAttribute("data-theme");
  }
}

function resolvesDark(theme) {
  if (theme === "dark") return true;
  if (theme === "light") return false;
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

const prefersReducedMotion = () =>
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// Fallback for browsers without the View Transitions API: colours fade.
function fadeColours() {
  const root = document.documentElement;
  root.classList.add("theme-transition");
  window.clearTimeout(fadeTimer);
  fadeTimer = window.setTimeout(() => root.classList.remove("theme-transition"), 400);
}

export function ThemeProvider({ children }) {
  const [theme, setThemeState] = useState(
    () => localStorage.getItem(STORAGE_KEY) || "system"
  );

  useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  // `origin` is the viewport point the change starts from (usually the centre
  // of the button that was pressed). When given, the new theme is revealed as
  // a circle growing out of that point until it covers the screen, so from a
  // top-corner toggle it pours down and across, and from mid-page it spreads
  // out in every direction.
  function setTheme(next, origin) {
    if (next === "system") {
      localStorage.removeItem(STORAGE_KEY);
    } else {
      localStorage.setItem(STORAGE_KEY, next);
    }

    const changesLook = resolvesDark(theme) !== resolvesDark(next);
    const commit = () => {
      flushSync(() => setThemeState(next));
      applyTheme(next);
    };

    if (!changesLook || prefersReducedMotion()) {
      commit();
      return;
    }

    if (!origin || typeof document.startViewTransition !== "function") {
      fadeColours();
      commit();
      return;
    }

    const { x, y } = origin;
    const radius = Math.hypot(
      Math.max(x, window.innerWidth - x),
      Math.max(y, window.innerHeight - y)
    );

    const transition = document.startViewTransition(commit);
    transition.ready
      .then(() => {
        document.documentElement.animate(
          {
            clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`],
          },
          {
            duration: REVEAL_MS,
            easing: "cubic-bezier(0.4, 0, 0.2, 1)",
            pseudoElement: "::view-transition-new(root)",
          }
        );
      })
      .catch(() => {});
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  return useContext(ThemeContext);
}
