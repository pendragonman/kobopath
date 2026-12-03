import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useInsights } from "../context/InsightsContext";

const ICON = { bad: "!", warn: "↑", info: "•", good: "✓" };

// The bell at the top of every page, with a count of new notes.
export function InsightsBell() {
  const { items, unseen, openList } = useInsights();
  return (
    <button
      type="button"
      className="insights-bell"
      onClick={openList}
      aria-label={items.length ? `${items.length} insight${items.length === 1 ? "" : "s"}${unseen ? `, ${unseen} new` : ""}` : "Insights"}
    >
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M6 8a6 6 0 1 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
        <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
      </svg>
      {unseen > 0 && <span className="insights-badge">{unseen}</span>}
    </button>
  );
}

// One line at the bottom of the Safe to spend card, changing every few seconds.
export function InsightTicker() {
  const { items, openList } = useInsights();
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);

  useEffect(() => {
    if (items.length < 2 || paused) return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return undefined;
    const timer = setInterval(() => setIndex((i) => (i + 1) % items.length), 4500);
    return () => clearInterval(timer);
  }, [items.length, paused]);

  if (!items.length) return null;
  const item = items[index % items.length];

  return (
    <button
      type="button"
      className={`insight-ticker tone-${item.tone}`}
      onClick={openList}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-label={`${item.words.short}. ${items.length > 1 ? `${index + 1} of ${items.length}. ` : ""}Open all insights`}
    >
      <span className="insight-icon" aria-hidden="true">{ICON[item.tone] || "•"}</span>
      <span className="insight-ticker-text" key={item.id}>{item.words.short}</span>
      <span className="insight-ticker-count">
        {items.length > 1 ? `${(index % items.length) + 1} of ${items.length}` : "See"} ›
      </span>
      {items.length > 1 && (
        <span className="insight-dots" aria-hidden="true">
          {items.map((i, n) => (
            <i key={i.id} className={n === index % items.length ? "on" : ""} />
          ))}
        </span>
      )}
    </button>
  );
}

// The pop-up list (slides up from the bottom on phones).
export function InsightsSheet() {
  const { items, open, close, hide } = useInsights();

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, close]);

  if (!open) return null;
  return (
    <div className="insights-layer" onClick={close}>
      <section className="insights-sheet" role="dialog" aria-label="Insights" onClick={(e) => e.stopPropagation()}>
        <span className="insights-grab" aria-hidden="true" />
        <header className="insights-sheet-head">
          <h2>For you{items.length ? ` · ${items.length}` : ""}</h2>
          <button type="button" className="icon-btn" onClick={close} aria-label="Close">
            ✕
          </button>
        </header>
        {items.length === 0 ? (
          <p className="muted">Nothing needs your attention right now. Notes about your budgets, bills and spending show up here.</p>
        ) : (
          <ul className="insights-list">
            {items.map((item) => (
              <li key={item.id} className={`insight tone-${item.tone}`}>
                <span className="insight-icon" aria-hidden="true">{ICON[item.tone] || "•"}</span>
                <Link to={item.words.to} className="insight-body" onClick={close}>
                  <strong>{item.words.title}</strong>
                  <span>{item.words.text}</span>
                </Link>
                <button type="button" className="insight-close" onClick={() => hide(item.id)} aria-label="Dismiss">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
