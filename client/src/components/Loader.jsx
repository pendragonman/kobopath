import { useEffect, useState } from "react";

// The animated KoboPath mark: the path draws itself, the dots light up along
// it and the end dot glows. Styles live in index.html (critical CSS) so the
// same loader shows before the app's JavaScript has loaded.

const HINTS = ["Counting your kobo…", "Lining up your accounts…", "Checking your budgets…", "Almost there…"];

export function LoaderMark({ size = 64 }) {
  return (
    <svg className="kp-mark" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <rect className="kp-mark-bg" width="64" height="64" rx="15" />
      <path className="kp-mark-path" d="M14 48c8-1 10-9 13-15 3-6 6-11 13-13 4-1 8-1 11 1" pathLength="100" />
      <circle className="kp-mark-dot kp-d1" cx="14" cy="48" r="3.4" />
      <circle className="kp-mark-dot kp-d2" cx="29.5" cy="31" r="2.4" />
      <circle className="kp-mark-end" cx="51" cy="20" r="5" />
    </svg>
  );
}

// full: covers the screen (app start). Otherwise sits inside a page.
function Loader({ full = false, message }) {
  const [hint, setHint] = useState(0);
  useEffect(() => {
    if (message) return undefined;
    const timer = setInterval(() => setHint((n) => (n + 1) % HINTS.length), 1800);
    return () => clearInterval(timer);
  }, [message]);

  return (
    <div className={full ? "kp-loader kp-loader-full" : "kp-loader"} role="status" aria-live="polite">
      <LoaderMark size={full ? 72 : 52} />
      {full && <p className="kp-loader-brand">KoboPath</p>}
      <p className="kp-loader-text" key={message || hint}>
        {message || HINTS[hint]}
      </p>
      <div className="kp-loader-bar" aria-hidden="true" />
    </div>
  );
}

export default Loader;
