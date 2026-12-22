import { useEffect, useRef } from "react";
import { Link, NavLink } from "react-router-dom";
import Modal from "./Modal";
import { MONTH_NAMES } from "../format";

// Pieces shared by the main pages, so they all look and work alike.

// Page title with round icon buttons: [{ label, Icon, onClick, main, on }]
export function ScreenHead({ title, actions = [] }) {
  return (
    <header className="screen-head">
      <h1>{title}</h1>
      <div className="screen-actions">
        {actions.filter(Boolean).map(({ label, Icon, onClick, main, on, disabled }) => (
          <button
            key={label}
            type="button"
            className={`round-btn${main ? " is-main" : ""}${on ? " is-on" : ""}`}
            onClick={onClick}
            disabled={disabled}
            aria-label={label}
            title={label}
          >
            <Icon width={20} height={20} />
          </button>
        ))}
      </div>
    </header>
  );
}

// A sheet of choices: [{ label, note, Icon, to, onClick, danger }]
export function MenuSheet({ title, items, onClose }) {
  return (
    <Modal title={title} onClose={onClose} closeOnBackdrop sheet>
      <MenuList items={items} onPick={onClose} />
    </Modal>
  );
}

export function MenuList({ items, onPick }) {
  return (
    <div className="menu-list">
      {items.filter(Boolean).map(({ label, note, Icon, to, onClick, danger }) => {
        const inside = (
          <>
            <span className="list-icon">
              <Icon />
            </span>
            <span className="list-text">
              <strong>{label}</strong>
              {note && <span>{note}</span>}
            </span>
          </>
        );
        const className = `list-row${danger ? " is-danger" : ""}`;
        return to ? (
          <Link key={label} to={to} className={className} onClick={onPick}>
            {inside}
          </Link>
        ) : (
          <button
            key={label}
            type="button"
            className={className}
            onClick={() => {
              onPick?.();
              onClick();
            }}
          >
            {inside}
          </button>
        );
      })}
    </div>
  );
}

const PLAN = [
  { to: "/budgets", label: "Budgets" },
  { to: "/recurring", label: "Bills" },
  { to: "/goals", label: "Goals" },
  { to: "/debts", label: "Debts" },
  { to: "/reports", label: "Reports" },
];

// Budgets, bills, goals, debts and reports sit together under the Plan tab.
export function PlanTabs() {
  const row = useRef(null);
  // They don't all fit on a small phone: bring the open one into view.
  useEffect(() => {
    const on = row.current?.querySelector(".is-on");
    if (on) row.current.scrollLeft = on.offsetLeft - (row.current.clientWidth - on.offsetWidth) / 2;
  }, []);
  return (
    <nav className="chip-row" aria-label="Plan" ref={row}>
      {PLAN.map((p) => (
        <NavLink key={p.to} to={p.to} className={({ isActive }) => `chip${isActive ? " is-on" : ""}`}>
          {p.label}
        </NavLink>
      ))}
    </nav>
  );
}

// ‹ December 2026 ›. latest: stop at this month.
export function MonthPicker({ month, year, onChange, latest = false }) {
  const now = new Date();
  const atLatest = latest && year === now.getFullYear() && month === now.getMonth() + 1;
  const move = (step) => {
    const d = new Date(year, month - 1 + step, 1);
    onChange(d.getMonth() + 1, d.getFullYear());
  };
  return (
    <div className="month-picker" role="group" aria-label="Month">
      <button type="button" onClick={() => move(-1)} aria-label="Previous month">
        ‹
      </button>
      <span aria-live="polite">
        {MONTH_NAMES[month - 1]} {year}
      </span>
      <button type="button" onClick={() => move(1)} aria-label="Next month" disabled={atLatest}>
        ›
      </button>
    </div>
  );
}

// A progress bar. tone: "" | "warn" | "over" | "goal"
export function Bar({ pct, tone = "", color, label }) {
  const width = Math.max(0, Math.min(100, pct || 0));
  return (
    <span className={`bar${tone ? ` bar-${tone}` : ""}`} role="img" aria-label={label || `${Math.round(pct || 0)}%`}>
      <span style={{ width: `${width}%`, ...(color ? { background: color } : {}) }} />
    </span>
  );
}
