import { useEffect, useRef, useState } from "react";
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
  const [dir, setDir] = useState("next");
  const [paused, setPaused] = useState(false);
  const touch = useRef(null);

  // Restart the timer after each change, so a swipe isn't followed straight away by an auto-move.
  useEffect(() => {
    if (items.length < 2 || paused) return undefined;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return undefined;
    const timer = setTimeout(() => {
      setDir("next");
      setIndex((i) => (i + 1) % items.length);
    }, 4500);
    return () => clearTimeout(timer);
  }, [items.length, paused, index]);

  if (!items.length) return null;
  const item = items[index % items.length];

  function go(step) {
    setDir(step > 0 ? "next" : "prev");
    setIndex((i) => (i + step + items.length) % items.length);
  }

  // Swipe left / right to move between notes; a tap opens the list.
  function onTouchStart(e) {
    const t = e.touches[0];
    touch.current = { x: t.clientX, y: t.clientY, moved: false };
    setPaused(true);
  }
  function onTouchMove(e) {
    const t = e.touches[0];
    if (touch.current && Math.abs(t.clientX - touch.current.x) > 10) touch.current.moved = true;
  }
  function onTouchEnd(e) {
    const start = touch.current;
    setPaused(false);
    if (!start) return;
    const t = e.changedTouches[0];
    const dx = t.clientX - start.x;
    const dy = t.clientY - start.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) && items.length > 1) {
      go(dx < 0 ? 1 : -1);
    } else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) {
      // A tap: open the list here rather than waiting for a click event,
      // which some phones skip right after a swipe.
      start.tapped = true;
      e.preventDefault();
      openList();
    }
  }

  return (
    <button
      type="button"
      className={`insight-ticker tone-${item.tone}`}
      onClick={(e) => {
        // Touches are handled in onTouchEnd; this is for mouse and keyboard.
        if (touch.current) {
          touch.current = null;
          e.preventDefault();
          return;
        }
        openList();
      }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      aria-label={`${item.words.short}. ${items.length > 1 ? `${index + 1} of ${items.length}. ` : ""}Open all insights`}
    >
      <span className="insight-icon" aria-hidden="true">{ICON[item.tone] || "•"}</span>
      <span className={`insight-ticker-text slide-${dir}`} key={item.id}>
        {item.words.short}
      </span>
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
  const { items, open, close: closeNow, hide } = useInsights();
  const [closing, setClosing] = useState(false);
  const [drag, setDrag] = useState(0);
  const start = useRef(null);
  const sheetRef = useRef(null);

  // Slide down, then close.
  function close() {
    setClosing(true);
    setTimeout(() => {
      setClosing(false);
      setDrag(0);
      closeNow();
    }, 260);
  }

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => e.key === "Escape" && close();
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  // Drag the sheet down to close it (only from the top of its list).
  function onTouchStart(e) {
    if (sheetRef.current && sheetRef.current.scrollTop > 0) return;
    start.current = e.touches[0].clientY;
  }
  function onTouchMove(e) {
    if (start.current === null) return;
    setDrag(Math.max(0, e.touches[0].clientY - start.current));
  }
  function onTouchEnd() {
    if (start.current === null) return;
    start.current = null;
    if (drag > 90) close();
    else setDrag(0);
  }

  if (!open) return null;
  return (
    <div className={`insights-layer${closing ? " is-closing" : ""}`} onClick={close}>
      <section
        ref={sheetRef}
        className={`insights-sheet${closing ? " is-closing" : ""}${drag ? " is-dragging" : ""}`}
        style={drag ? { transform: `translateY(${drag}px)` } : undefined}
        role="dialog"
        aria-label="Insights"
        onClick={(e) => e.stopPropagation()}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
      >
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
            {items.map((item, n) => (
              <li key={item.id} className={`insight tone-${item.tone}`} style={{ animationDelay: `${0.08 + n * 0.06}s` }}>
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
