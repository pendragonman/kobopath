import { useEffect } from "react";

// Coming back to KoboPath after being away starts fresh on the Dashboard,
// with up-to-date figures. A quick switch to another app (checking a message,
// copying an SMS) keeps you exactly where you were.
//
// "Away" means the page was hidden for longer than AWAY_MS: the app was in
// the background, the tab was closed or the phone was locked. The moment the
// page is hidden is kept in localStorage so it also works when the browser
// reloads a closed or discarded tab.

export const AWAY_MS = 5 * 60 * 1000;
const LEFT_AT_KEY = "kobopath-left-at";

function readLeftAt() {
  try {
    return Number(localStorage.getItem(LEFT_AT_KEY)) || 0;
  } catch {
    return 0;
  }
}

function writeLeftAt(value) {
  try {
    if (value) localStorage.setItem(LEFT_AT_KEY, String(value));
    else localStorage.removeItem(LEFT_AT_KEY);
  } catch {
    // storage unavailable: coming back just keeps the current page
  }
}

const wasAway = () => {
  const leftAt = readLeftAt();
  return leftAt > 0 && Date.now() - leftAt > AWAY_MS;
};

// Full reload of the Dashboard: every page's data is fetched again.
function startFresh() {
  writeLeftAt(0);
  window.location.replace("/");
}

export function useFreshStart() {
  useEffect(() => {
    // Opened again after a long time (closed tab, restarted browser).
    if (wasAway() && window.location.pathname !== "/") {
      startFresh();
      return undefined;
    }
    writeLeftAt(0);

    function onVisibility() {
      if (document.visibilityState === "hidden") {
        writeLeftAt(Date.now());
      } else if (wasAway()) {
        startFresh();
      } else {
        writeLeftAt(0);
      }
    }
    function onPageHide() {
      writeLeftAt(Date.now());
    }

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, []);
}
