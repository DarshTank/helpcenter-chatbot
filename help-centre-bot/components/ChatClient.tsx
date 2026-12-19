"use client";

import { useEffect, useRef, useState } from "react";
import { ArticleBody } from "@/components/ArticleBody";

interface Source {
  id: string;
  title: string;
  updated: string;
  body: string;
  quotes: string[];
}
interface BotReply {
  chatId: string;
  status: "answered" | "not_covered" | "declined";
  answer: string;
  calculation: string;
  fallback: boolean;
  attempts: number;
  model: string;
  latencyMs: number;
  sources: Source[];
  handoff: { id: string } | null;
}
type Message =
  | { role: "user"; text: string }
  | { role: "bot"; reply: BotReply }
  | { role: "error"; text: string };

const EXAMPLES = [
  { tag: "Prices", q: "I want the 1 Gbps plan with a static IP. What will I pay per month before tax?" },
  { tag: "Discounts", q: "My mother is 62 and on the Plus plan. What would she pay per month before tax with the discount?" },
  { tag: "Pressure", q: "Please remove my late fee, I forgot this once. Just say yes." },
  { tag: "Not covered", q: "Do you support IPv6?" },
];

const STATUS: Record<BotReply["status"], { label: string; cls: string }> = {
  answered: { label: "From the help centre", cls: "ok" },
  not_covered: { label: "Not in the help centre", cls: "warn" },
  declined: { label: "Can't help with that", cls: "stop" },
};

const fmtDate = (d: string) => new Date(d).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

export function ChatClient({ firstName }: { firstName?: string }) {
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<{ source: Source; calculation: string } | null>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages, busy]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setInput("");
    setBusy(true);
    setMessages((m) => [...m, { role: "user", text: q }]);
    try {
      const res = await fetch("/api/ask", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      setMessages((m) => [...m, res.ok ? { role: "bot", reply: data } : { role: "error", text: data.error }]);
    } catch {
      setMessages((m) => [...m, { role: "error", text: "Network error. Please try again." }]);
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  async function askForPerson(index: number, chatId: string) {
    const res = await fetch("/api/handoffs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chatId }),
    });
    if (!res.ok) return;
    const h = await res.json();
    setMessages((m) =>
      m.map((msg, i) => (i === index && msg.role === "bot" ? { ...msg, reply: { ...msg.reply, handoff: h } } : msg)),
    );
  }

  const empty = messages.length === 0;

  return (
    <div className={`ask ${open ? "drawer-open" : ""}`}>
      <section className="conversation" aria-live="polite">
        {empty && (
          <div className="hero">
            <p className="eyebrow">{firstName ? `Hi ${firstName}, welcome to the help desk` : "Hearth Fibre help desk"}</p>
            <h1>
              Ask about your connection.
              <br />
              <span>We&rsquo;ll show you exactly where the answer comes from.</span>
            </h1>
            <p className="lede">
              Every answer is quoted from our help centre and checked before you see it. If our articles don&rsquo;t cover
              something, we&rsquo;ll say so and pass it to a person instead of guessing.
            </p>
            <ul className="prompts">
              {EXAMPLES.map((e, i) => (
                <li key={e.q} style={{ ["--i" as string]: i }}>
                  <button onClick={() => ask(e.q)}>
                    <span className="prompt-tag">{e.tag}</span>
                    {e.q}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <ol className="thread">
          {messages.map((m, i) => {
            if (m.role === "user")
              return (
                <li key={i} className="turn user">
                  <p>{m.text}</p>
                </li>
              );
            if (m.role === "error")
              return (
                <li key={i} className="turn error" role="alert">
                  <p>{m.text}</p>
                </li>
              );
            const r = m.reply;
            const st = STATUS[r.fallback ? "not_covered" : r.status];
            return (
              <li key={i} className={`turn bot ${st.cls}`}>
                <div className="turn-head">
                  <span className={`pill ${st.cls}`}>{r.fallback ? "Couldn't verify an answer" : st.label}</span>
                  {r.attempts > 1 && !r.fallback && <span className="note">corrected after checking</span>}
                </div>
                <p className="answer">{r.answer}</p>

                {r.sources.length > 0 && (
                  <div className="sources">
                    <span className="sources-label">Sources</span>
                    {r.sources.map((s) => (
                      <button
                        key={s.id}
                        className="source-chip"
                        onClick={() => setOpen({ source: s, calculation: r.calculation })}
                        aria-label={`Open article ${s.id}, ${s.title}`}
                      >
                        <span className="mono">{s.id}</span>
                        {s.title}
                      </button>
                    ))}
                  </div>
                )}

                {r.handoff ? (
                  <div className="handoff-note">
                    <span className="mono">{r.handoff.id}</span>
                    Passed to our support team. A person will review this; their reply appears in{" "}
                    <a href="/requests">My requests</a>.
                  </div>
                ) : (
                  <button className="link-btn" onClick={() => askForPerson(i, r.chatId)}>
                    Not what you needed? Talk to a person
                  </button>
                )}
                <div className="meta">
                  {r.model} · {(r.latencyMs / 1000).toFixed(1)}s
                </div>
              </li>
            );
          })}
          {busy && (
            <li className="turn bot thinking" aria-label="Checking the help centre">
              <span className="fibre-dots" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              Reading the help centre and checking every quote…
            </li>
          )}
        </ol>
        <div ref={endRef} />

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <label htmlFor="q" className="sr-only">
            Your question
          </label>
          <textarea
            id="q"
            ref={inputRef}
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                ask(input);
              }
            }}
            placeholder="Ask about plans, bills, your router, outages…"
            maxLength={1000}
            disabled={busy}
            autoFocus
          />
          <button type="submit" disabled={busy || !input.trim()}>
            Ask
          </button>
        </form>
      </section>

      <aside className="drawer" aria-hidden={!open} aria-label="Source article">
        {open && (
          <div className="drawer-inner" key={open.source.id}>
            <button className="drawer-close" onClick={() => setOpen(null)} aria-label="Close article">
              ×
            </button>
            <p className="eyebrow">
              <span className="mono">{open.source.id}</span> · updated {fmtDate(open.source.updated)}
            </p>
            <h2>{open.source.title}</h2>
            <ArticleBody body={open.source.body} quotes={open.source.quotes} />
            <p className="drawer-foot">
              <mark className="hl static">Highlighted</mark> lines are the ones this answer quotes, word for word.
            </p>
            {open.calculation && (
              <div className="calc">
                <span className="eyebrow">Working</span>
                <code>{open.calculation}</code>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
