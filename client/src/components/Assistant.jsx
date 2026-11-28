import { useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import api from "../api";
import { useAuth } from "../context/AuthContext";
import { IconSparkle } from "./icons";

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
const SUGGESTIONS = [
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
  const navigate = useNavigate();
  const [status, setStatus] = useState(null);
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(load);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const listRef = useRef(null);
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

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    inputRef.current?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  // Hidden entirely until an API key is configured on the server.
  if (!status?.configured) return null;

  async function ask(question) {
    const text = question.trim();
    if (!text || busy) return;
    setError("");
    setDraft("");
    const next = [...messages, { role: "user", content: text }];
    setMessages(next);
    setBusy(true);
    try {
      const res = await api.post("/ai/chat", {
        messages: recentHistory(next).map(({ role, content }) => ({ role, content })),
      });
      const sources = Array.isArray(res.data.sources) ? res.data.sources : [];
      setMessages((current) => [...current, { role: "assistant", content: res.data.reply, ...(sources.length ? { sources } : {}) }]);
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

  function startOver() {
    setMessages([]);
    setError("");
  }

  return (
    <>
      <button
        type="button"
        className={`assistant-fab${open ? " is-open" : ""}`}
        onClick={() => setOpen((o) => !o)}
        aria-label={open ? "Close the money assistant" : "Ask the money assistant"}
        aria-expanded={open}
        aria-controls="assistant-panel"
      >
        <IconSparkle width={22} height={22} />
      </button>

      {open && (
        <section id="assistant-panel" className="assistant-panel" role="dialog" aria-label="Money assistant">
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
                    <p>Ask about your spending, budgets, bills or savings. Answers come from your own KoboPath data, and it can check prices online, like “Can I afford a ₦45,000 phone?”</p>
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
