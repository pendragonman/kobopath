import { useRef, useState } from "react";
import Money from "./Money";
import { useCategories } from "../context/CategoriesContext";
import { dayKey } from "../format";
import { IconCheck, IconTransactions, IconTrash } from "./icons";

// Payments, shown the same way on every page: a coloured letter, who it was,
// the category and account, and the amount. Only money coming in is coloured.

const shortDay = (iso) =>
  new Date(`${dayKey(iso)}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export const txTitle = (t) => t.merchant || t.description || t.category;

const OPEN_X = -84;

// Swipe a row left to reveal Delete; tap it to open.
export function TxRow({ t, currency, onOpen, onDelete, selecting = false, selected = false, showDate = false }) {
  const { colorOf } = useCategories();
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const touch = useRef(null);
  const moved = useRef(false);
  const swipe = Boolean(onDelete) && !selecting;

  function onTouchStart(e) {
    if (!swipe) return;
    const p = e.touches[0];
    touch.current = { x: p.clientX, y: p.clientY, from: x, sideways: null };
    moved.current = false;
  }
  function onTouchMove(e) {
    const start = touch.current;
    if (!start) return;
    const p = e.touches[0];
    const dx = p.clientX - start.x;
    const dy = p.clientY - start.y;
    if (start.sideways === null && Math.hypot(dx, dy) > 8) {
      start.sideways = Math.abs(dx) > Math.abs(dy) * 1.3;
      setDragging(start.sideways);
    }
    if (!start.sideways) return;
    moved.current = true;
    setX(Math.max(OPEN_X - 24, Math.min(0, start.from + dx)));
  }
  function onTouchEnd() {
    if (!touch.current) return;
    touch.current = null;
    setDragging(false);
    setX((now) => (now < OPEN_X / 2 ? OPEN_X : 0));
  }

  function onClick() {
    if (moved.current) {
      moved.current = false;
      return;
    }
    if (x) setX(0);
    else onOpen(t);
  }

  const transfer = Boolean(t.transferGroupId);
  const income = t.type === "INCOME";
  const title = txTitle(t);
  const color = transfer ? "#64748b" : colorOf(t.category) || "#64748b";
  const meta = [transfer ? "Transfer" : t.category, t.account?.name, showDate ? shortDay(t.date) : null].filter(Boolean).join(" · ");

  return (
    <li className={`tx-row${selected ? " is-selected" : ""}`}>
      {swipe && x !== 0 && (
        <button
          type="button"
          className="tx-swipe-delete"
          onClick={() => {
            setX(0);
            onDelete(t);
          }}
          aria-label={`Delete ${title}`}
        >
          <IconTrash />
          Delete
        </button>
      )}
      <button
        type="button"
        className={`list-row tx-main${dragging ? " is-dragging" : ""}`}
        style={x ? { transform: `translateX(${x}px)` } : undefined}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onClick={onClick}
        aria-pressed={selecting ? selected : undefined}
      >
        {selecting ? (
          <span className={`tx-check${selected ? " is-on" : ""}`} aria-hidden="true">
            {selected && <IconCheck />}
          </span>
        ) : (
          <span className="tx-letter" style={{ background: `color-mix(in srgb, ${color} 82%, #000)` }} aria-hidden="true">
            {transfer ? <IconTransactions /> : /[\p{L}\p{N}]/u.exec(title || "")?.[0].toUpperCase() || "₦"}
          </span>
        )}
        <span className="list-text">
          <strong>{title}</strong>
          <span>{meta}</span>
        </span>
        <span className={`list-amount${income && !transfer ? " is-in" : ""}`}>
          <Money amount={t.amount} currency={currency} sign={income ? "+" : "−"} />
        </span>
      </button>
    </li>
  );
}
