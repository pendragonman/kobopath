import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { IconSparkle } from "./icons";
import { formatMoney } from "../format";
import { OPEN_ASSISTANT } from "./BottomNav";

// Pages that show transactions listen for this and reload.
const CHANGED_EVENT = "kobopath:transactions-changed";

// Floating "Ask KoboPath" button + chat panel, on every signed-in page.
// The conversation lives in this tab only (sessionStorage) and the last few
// turns are sent with each question; the server looks the figures up.

const STORAGE_KEY = "kobopath-assistant";
const MAX_TURNS = 12;
// The server accepts up to 20 messages; send the latest 19, starting with a question.
const SEND_LIMIT = 19;

function recentHistory(messages) {
  const recent = messages.slice(-SEND_LIMIT);
  return recent[0]?.role === "assistant" ? recent.slice(1) : recent;
}

// What the person did with each card, so the assistant doesn't ask again.
const CARD_NOTE = { done: "confirmed and saved", cancelled: "cancelled", pending: "not confirmed yet", saving: "being saved" };
function forServer(message) {
  if (message.role !== "assistant" || !message.proposals?.length) return { role: message.role, content: message.content };
  const notes = message.proposals.map((p) => `(Card: ${p.action} ${p.after?.description || p.before?.description || ""} — ${CARD_NOTE[p.state] || p.state}${p.after?.account ? `, account ${p.after.account}` : ""}.)`);
  return { role: "assistant", content: `${message.content}\n\n${notes.join("\n")}` };
}

const YES = /^(yes|yeah|yep|yh|ok(ay)?|sure|confirm(ed)?|go ahead|record it|save it|do it|add it|correct|that'?s right)\b/i;
const NO = /^(no|nope|cancel|don'?t|stop|leave it)\b/i;
const SUGGESTIONS = [
  "I spent ₦4,500 on suya with cash",
  "How much have I spent this month?",
  "What are my biggest expenses?",
  "Am I on track with my budgets?",
  "What bills are due soon?",
];

function load() {
  try {
    return JSON.parse(sessionStorage.getItem(STORAGE_KEY)) || [];
  } catch {
    return [];
  }
}

// Web pages the answer drew on (when the assistant searched the web).
function Sources({ items }) {
  return (
    <div className="assistant-sources">
      <span className="assistant-sources-label">From the web</span>
      {items.map((s) => {
        let host = s.url;
        try {
          host = new URL(s.url).hostname.replace(/^www\./, "");
        } catch {
          // keep the raw url
        }
        return (
          <a key={s.url} href={s.url} target="_blank" rel="noopener noreferrer" title={s.title}>
            {host}
          </a>
        );
      })}
    </div>
  );
}

const DONE = { add: "Added", edit: "Changed", delete: "Deleted" };
const ASK = { add: "Add this?", edit: "Change this?", delete: "Delete this?" };
const prettyDay = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";

function TxLines({ t, currency, struck }) {
  return (
    <div className={`proposal-tx${struck ? " is-old" : ""}`}>
      <strong className={t.type === "INCOME" ? "amount-positive" : "amount-negative"}>
        {t.type === "INCOME" ? "+" : "−"}
        {formatMoney(t.amount, currency)}
      </strong>
      <span>{t.description || t.category}</span>
      <span className="muted small">
        {[t.category, t.account, prettyDay(t.date)].filter(Boolean).join(" · ")}
      </span>
    </div>
  );
}

// A change the assistant suggested. Nothing is saved until Confirm.
function ProposalCard({ proposal, currency, accounts, onUpdate, onConfirm }) {
  const { action, before, after, state = "pending", error } = proposal;
  const choosing = action !== "delete" && (state === "pending" || state === "saving") && accounts;
  const confirm = onConfirm;

  return (
    <div className={`proposal-card is-${state}`}>
      <p className="proposal-title">{state === "done" ? `✓ ${DONE[action]}` : state === "cancelled" ? "Cancelled" : ASK[action]}</p>
      {action === "edit" ? (
        <>
          <TxLines t={before} currency={currency} struck />
          <span className="proposal-arrow" aria-hidden="true">↓</span>
          <TxLines t={after} currency={currency} />
        </>
      ) : (
        <TxLines t={action === "delete" ? before : after} currency={currency} struck={action === "delete" && state === "done"} />
      )}
      {choosing && (
        <label className="proposal-account">
          <span>{proposal.accountId ? "Account" : "Which account?"}</span>
          <select
            value={proposal.accountId ?? ""}
            onChange={(e) => onUpdate({ accountId: e.target.value || null })}
            disabled={state === "saving"}
          >
            <option value="">No account</option>
            {accounts.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {error && <p className="proposal-error">{error}</p>}
      {(state === "pending" || state === "saving") && (
        <div className="proposal-actions">
          <button type="button" className="btn btn-secondary btn-small" onClick={() => onUpdate({ state: "cancelled" })} disabled={state === "saving"}>
            Cancel
          </button>
          <button type="button" className={`btn btn-small ${action === "delete" ? "btn-danger" : "btn-primary"}`} onClick={confirm} disabled={state === "saving"}>
            {state === "saving" ? "Saving…" : action === "delete" ? "Delete" : "Confirm"}
          </button>
        </div>
      )}
    </div>
  );
}

// Plain text with "- " bullet lines; nothing is rendered as HTML.
function Reply({ text }) {
  const blocks = [];
  let list = null;
  for (const raw of text.replace(/\*\*/g, "").split("\n")) {
    const line = raw.trim();
    if (/^[-•]\s+/.test(line)) {
      if (!list) blocks.push((list = []));
      list.push(line.replace(/^[-•]\s+/, ""));
    } else {
      list = null;
      if (line) blocks.push(line);
    }
  }
  return blocks.map((block, i) =>
    Array.isArray(block) ? (
      <ul key={i}>
        {block.map((item, j) => (
          <li key={j}>{item}</li>
        ))}
      </ul>
    ) : (
      <p key={i}>{block}</p>
    )
  );
}

function Assistant() {
  const { user, logout } = useAuth();
  const currency = user?.currency || "NGN";
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(load);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [accounts, setAccounts] = useState(null);
  const listRef = useRef(null);
  const panelRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    api
      .get("/ai/status")
      .then((res) => setStatus(res.data))
      .catch(() => setStatus(null));
  }, [user?.id]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-MAX_TURNS * 2)));
    } catch {
      // Storage can be unavailable (private mode); the chat still works.
    }
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  // The "Ask" tab in the bottom bar opens (or closes) the assistant.
  useEffect(() => {
    const toggle = () => setOpen((o) => !o);
    window.addEventListener(OPEN_ASSISTANT, toggle);
    return () => window.removeEventListener(OPEN_ASSISTANT, toggle);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    // Only jump into the text box where there's a real keyboard. On phones
    // the on-screen keyboard waits until the box itself is tapped.
    const hasKeyboard = window.matchMedia?.("(hover: hover) and (pointer: fine)").matches;
    if (hasKeyboard) inputRef.current?.focus();
    else panelRef.current?.focus({ preventScroll: true });
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Accounts for the cards' account picker, loaded when a card first needs it.
  const needsAccounts = messages.some((m) => m.proposals?.some((p) => p.state === "pending" && p.action !== "delete"));
  useEffect(() => {
    if (!needsAccounts || accounts) return;
    api
      .get("/accounts")
      .then((res) => setAccounts(res.data.items.filter((a) => !a.archived)))
      .catch(() => setAccounts([]));
  }, [needsAccounts, accounts]);

  // Pre-select the account the assistant suggested, once accounts are known.
  useEffect(() => {
    if (!accounts) return;
    setMessages((current) =>
      current.map((m) =>
        !m.proposals
          ? m
          : {
              ...m,
              proposals: m.proposals.map((p) =>
                p.accountId !== undefined || p.action === "delete"
                  ? p
                  : { ...p, accountId: accounts.find((a) => a.name === p.after?.account)?.id || null }
              ),
            }
      )
    );
  }, [accounts, messages.length]);

  // Hidden entirely until an API key is configured on the server.
  if (!status?.configured) return null;

  async function ask(question) {
    const text = question.trim();
    if (!text || busy) return;
    setError("");
    setDraft("");
    // "Yes" / "No" to waiting cards: act on them directly, no AI call.
    const lastIndex = messages.length - 1;
    const waiting = messages[lastIndex]?.role === "assistant" ? (messages[lastIndex].proposals || []).filter((p) => p.state === "pending") : [];
    if (waiting.length && (YES.test(text) || NO.test(text))) {
      const yes = YES.test(text);
      setMessages((current) => [...current, { role: "user", content: text }, { role: "assistant", content: yes ? "Saving it now." : "Okay, I’ve cancelled it." }]);
      messages[lastIndex].proposals.forEach((p, j) => {
        if (p.state !== "pending") return;
        if (yes) confirmProposal(lastIndex, j);
        else updateProposal(lastIndex, j, { state: "cancelled" });
      });
      return;
    }

    const next = [...messages, { role: "user", content: text }];
    setMessages(next);
    setBusy(true);
    try {
      const res = await api.post("/ai/chat", {
        messages: recentHistory(next).map(forServer),
      });
      const sources = Array.isArray(res.data.sources) ? res.data.sources : [];
      const proposals = Array.isArray(res.data.proposals) ? res.data.proposals.map((p) => ({ ...p, state: "pending" })) : [];
      setMessages((current) => [
        ...current,
        { role: "assistant", content: res.data.reply, ...(sources.length ? { sources } : {}), ...(proposals.length ? { proposals } : {}) },
      ]);
    } catch (err) {
      const status = err.response?.status;
      setError(
        err.response?.data?.error ||
          (status === 504 || err.code === "ECONNABORTED"
            ? "The assistant took too long to answer. Try a shorter or more specific question."
            : !err.response
              ? "Couldn’t reach KoboPath. Check your connection and try again."
              : "Something went wrong. Try again.")
      );
      // Drop the unanswered question so the history keeps alternating.
      setMessages((current) => current.slice(0, -1));
      setDraft(text);
    } finally {
      setBusy(false);
    }
  }

  async function confirmProposal(messageIndex, proposalIndex) {
    const p = messages[messageIndex]?.proposals?.[proposalIndex];
    if (!p || p.state !== "pending") return;
    updateProposal(messageIndex, proposalIndex, { state: "saving", error: "" });
    try {
      const body = { token: p.token };
      if (p.action !== "delete" && p.accountId !== undefined) body.accountId = p.accountId;
      await api.post("/ai/confirm", body);
      const accountName = accounts?.find((a) => a.id === p.accountId)?.name ?? (p.accountId === null ? null : p.after?.account);
      updateProposal(messageIndex, proposalIndex, {
        state: "done",
        error: "",
        ...(p.after ? { after: { ...p.after, account: accountName ?? null } } : {}),
      });
      window.dispatchEvent(new Event(CHANGED_EVENT));
    } catch (err) {
      updateProposal(messageIndex, proposalIndex, { state: "pending", error: err.response?.data?.error || "Couldn’t save that. Try again." });
    }
  }

  function updateProposal(messageIndex, proposalIndex, change) {
    setMessages((current) =>
      current.map((m, i) =>
        i !== messageIndex ? m : { ...m, proposals: m.proposals.map((p, j) => (j === proposalIndex ? { ...p, ...change } : p)) }
      )
    );
  }

  function startOver() {
    setMessages([]);
    setError("");
  }

  return (
    <>
      <button
        type="button"
        className={`assistant-fab ${open ? "is-open" : "is-closed"}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close the money assistant" : "Ask the money assistant"}
        aria-expanded={open}
        aria-controls="assistant-panel"
      >
        <IconSparkle width={22} height={22} />
      </button>

      {open && (
        <section id="assistant-panel" className="assistant-panel" role="dialog" aria-label="Money assistant" ref={panelRef} tabIndex={-1}>
          <header className="assistant-head">
            <span className="assistant-title">
              <IconSparkle width={16} height={16} /> Ask KoboPath
            </span>
            <span className="assistant-head-actions">
              {messages.length > 0 && (
                <button type="button" className="link-inline" onClick={startOver}>
                  New chat
                </button>
              )}
              <button type="button" className="icon-btn" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </span>
          </header>

          {status.demo ? (
            <div className="assistant-empty">
              <p>
                The money assistant answers questions about your own spending, budgets and bills.
                It’s available once you create your free account.
              </p>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => {
                  logout();
                  navigate("/signup");
                }}
              >
                Create your free account
              </button>
            </div>
          ) : (
            <>
              <div className="assistant-messages" ref={listRef} aria-live="polite">
                {messages.length === 0 && (
                  <div className="assistant-empty">
                    <p>Ask about your spending, budgets, bills or savings, or tell it what you spent and it’ll add it for you to confirm. It can also check prices online, like “Can I afford a ₦45,000 phone?”</p>
                    <div className="assistant-chips">
                      {SUGGESTIONS.map((s) => (
                        <button key={s} type="button" className="assistant-chip" onClick={() => ask(s)}>
                          {s}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {messages.map((m, i) => (
                  <div key={i} className={`assistant-msg ${m.role}`}>
                    {m.role === "assistant" ? <Reply text={m.content} /> : <p>{m.content}</p>}
                    {m.sources?.length > 0 && <Sources items={m.sources} />}
                    {m.proposals?.map((p, j) => (
                      <ProposalCard
                        key={j}
                        proposal={p}
                        currency={currency}
                        accounts={accounts}
                        onUpdate={(change) => updateProposal(i, j, change)}
                        onConfirm={() => confirmProposal(i, j)}
                      />
                    ))}
                  </div>
                ))}
                {busy && (
                  <div className="assistant-msg assistant is-typing" aria-label="Looking at your numbers">
                    <span />
                    <span />
                    <span />
                  </div>
                )}
                {error && <p className="assistant-error" role="alert">{error}</p>}
              </div>

              <form
                className="assistant-input"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(draft);
                }}
              >
                <input
                  ref={inputRef}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  placeholder="Ask about your money…"
                  maxLength={500}
                  aria-label="Your question"
                />
                <button type="submit" className="btn btn-primary" disabled={busy || !draft.trim()}>
                  Ask
                </button>
              </form>
              <p className="assistant-foot">AI can make mistakes. Check important figures.</p>
            </>
          )}
        </section>
      )}
    </>
  );
}

export default Assistant;
