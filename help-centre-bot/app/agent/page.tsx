import Link from "next/link";
import { getRepo, type HandoffRecord } from "@/lib/db";
import { requirePageRole } from "@/lib/auth/session";
import { loadCorpus } from "@/lib/articles";
import { ArticleBody } from "@/components/ArticleBody";
import { reopenAction, resolveAction } from "./actions";

export const dynamic = "force-dynamic";

type Filter = "open" | "resolved" | "all";

const STATUS_TEXT: Record<HandoffRecord["bot"]["status"], string> = {
  answered: "Answered",
  not_covered: "Not covered",
  declined: "Declined",
};

function ago(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

export default async function AgentPage({ searchParams }: { searchParams: Promise<{ id?: string; filter?: string }> }) {
  await requirePageRole("agent");
  const sp = await searchParams;
  const filter: Filter = sp.filter === "resolved" || sp.filter === "all" ? sp.filter : "open";
  const all = await getRepo().listHandoffs();
  const sorted = [...all].sort(
    (a, b) => (a.priority === b.priority ? b.createdAt.localeCompare(a.createdAt) : a.priority === "high" ? -1 : 1),
  );
  const list = sorted.filter((h) => filter === "all" || h.state === filter);
  const selected = list.find((h) => h.id === sp.id) ?? all.find((h) => h.id === sp.id) ?? list[0];
  const corpus = loadCorpus();
  const counts = { open: all.filter((h) => h.state === "open").length, resolved: all.filter((h) => h.state === "resolved").length };
  const href = (p: { id?: string; filter?: Filter }) => {
    const q = new URLSearchParams();
    if ((p.filter ?? filter) !== "open") q.set("filter", p.filter ?? filter);
    if (p.id) q.set("id", p.id);
    const s = q.toString();
    return `/agent${s ? `?${s}` : ""}`;
  };

  return (
    <div className="inbox">
      <aside className="queue" aria-label="Handoff queue">
        <div className="queue-head">
          <p className="eyebrow">Agent inbox</p>
          <h1>Passed from the bot</h1>
          <div className="tabs" role="tablist">
            {(["open", "resolved", "all"] as Filter[]).map((f) => (
              <Link key={f} href={href({ filter: f })} className={f === filter ? "active" : undefined} role="tab" aria-selected={f === filter}>
                {f === "open" ? `Open · ${counts.open}` : f === "resolved" ? `Resolved · ${counts.resolved}` : "All"}
              </Link>
            ))}
          </div>
        </div>
        {list.length === 0 ? (
          <p className="queue-empty">
            {all.length === 0 ? (
              <>
                Nothing here yet. Run <code>npm run answer</code> to load the batch questions the bot handed over, or
                wait for customers to ask something the help centre doesn&rsquo;t cover.
              </>
            ) : (
              "Nothing in this view."
            )}
          </p>
        ) : (
          <ul className="queue-list">
            {list.map((h) => (
              <li key={h.id}>
                <Link href={href({ id: h.id })} className={`ticket ${selected?.id === h.id ? "current" : ""}`}>
                  <span className="ticket-top">
                    <span className={`prio ${h.priority}`} aria-label={`${h.priority} priority`} />
                    <span className="mono">{h.id}</span>
                    <span className="ticket-src">{h.source === "batch" ? "batch" : "chat"}</span>
                    <span className="ticket-age">{ago(h.createdAt)}</span>
                  </span>
                  <span className="ticket-q">{h.question}</span>
                  <span className="ticket-reasons">
                    {h.state === "resolved" ? <span className="tag done">Resolved</span> : h.reasons.map((r) => <span key={r.code} className={`tag r-${r.code}`}>{r.label}</span>)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </aside>

      <section className="case">
        {!selected ? (
          <div className="case-empty">
            <p className="eyebrow">No case selected</p>
            <h2>The queue is clear.</h2>
          </div>
        ) : (
          <article key={selected.id}>
            <header className="case-head">
              <p className="eyebrow">
                <span className="mono">{selected.id}</span> · {selected.source === "batch" ? `batch question ${selected.key?.split(":")[1]}` : `live chat · ${selected.customerEmail ?? "customer"}`} ·{" "}
                {new Date(selected.createdAt).toLocaleString("en-IN")} · <span className={`prio-text ${selected.priority}`}>{selected.priority} priority</span>
              </p>
              <h2 className="case-q">&ldquo;{selected.question}&rdquo;</h2>
            </header>

            <div className="case-grid">
              <div className="case-main">
                <section className="panel">
                  <h3>Why the bot passed this on</h3>
                  <ul className="reasons">
                    {selected.reasons.map((r) => (
                      <li key={r.code} className={`r-${r.code}`}>
                        <strong>{r.label}</strong>
                        <span>{r.detail}</span>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="panel">
                  <h3>
                    What the bot told the customer <span className="tag">{selected.bot.fallback ? "Safe fallback" : STATUS_TEXT[selected.bot.status]}</span>
                  </h3>
                  <blockquote className="bot-said">{selected.bot.answer}</blockquote>
                  {selected.bot.calculation && <p className="calc-line">Working: <code>{selected.bot.calculation}</code></p>}
                  {selected.bot.rejected.length > 0 && (
                    <details className="rejected">
                      <summary>The answer checker rejected {selected.bot.rejected.length} draft{selected.bot.rejected.length > 1 ? "s" : ""}</summary>
                      <ol>
                        {selected.bot.rejected.map((probs, i) => (
                          <li key={i}>{probs.join("; ")}</li>
                        ))}
                      </ol>
                    </details>
                  )}
                  <p className="meta">{selected.bot.model}</p>
                </section>

                <section className="panel">
                  <h3>Articles the bot used</h3>
                  {selected.bot.citations.length === 0 ? (
                    <p className="muted">None. The bot found nothing in the help centre that answers this.</p>
                  ) : (
                    [...new Set(selected.bot.citations.map((c) => c.article_id))].map((id) => {
                      const a = corpus.byId.get(id);
                      if (!a) return null;
                      return (
                        <div key={id} className="art">
                          <p className="art-title">
                            <span className="mono">{id}</span> {a.title} <span className="muted">· updated {a.updated}</span>
                          </p>
                          <ArticleBody body={a.body} quotes={selected.bot.citations.filter((c) => c.article_id === id).map((c) => c.quote)} />
                        </div>
                      );
                    })
                  )}
                </section>
              </div>

              <div className="case-side">
                <section className="panel">
                  <h3>Related articles that may help</h3>
                  {selected.related.length === 0 ? (
                    <p className="muted">No related articles found. This looks like a real gap in the help centre.</p>
                  ) : (
                    selected.related.map((hit, i) => {
                      const a = corpus.byId.get(hit.id);
                      if (!a) return null;
                      return (
                        <details key={hit.id} className="related" open={i === 0}>
                          <summary>
                            <span className="mono">{hit.id}</span> {hit.title}
                            <span className="match">matched: {hit.matched.slice(0, 4).join(", ")}</span>
                          </summary>
                          <ArticleBody body={a.body} />
                        </details>
                      );
                    })
                  )}
                </section>

                <section className="panel reply">
                  {selected.state === "resolved" ? (
                    <>
                      <h3>Your reply</h3>
                      <blockquote className="agent-said">{selected.agentReply}</blockquote>
                      {selected.agentArticles && selected.agentArticles.length > 0 && (
                        <p className="muted">Based on: {selected.agentArticles.join(", ")}</p>
                      )}
                      <p className="muted">
                        Resolved {selected.resolvedAt && new Date(selected.resolvedAt).toLocaleString("en-IN")}
                        {selected.resolvedBy && ` by ${selected.resolvedBy.email}`}
                      </p>
                      <form action={reopenAction}>
                        <input type="hidden" name="id" value={selected.id} />
                        <button className="btn ghost">Reopen</button>
                      </form>
                    </>
                  ) : (
                    <form action={resolveAction}>
                      <h3>
                        <label htmlFor="reply">Reply to the customer</label>
                      </h3>
                      <input type="hidden" name="id" value={selected.id} />
                      <textarea id="reply" name="reply" rows={6} required placeholder="Write the answer the customer will receive…" />
                      {(selected.bot.citations.length > 0 || selected.related.length > 0) && (
                        <fieldset>
                          <legend>Articles you relied on</legend>
                          {[...new Set([...selected.bot.citations.map((c) => c.article_id), ...selected.related.map((r) => r.id)])].map((id) => (
                            <label key={id} className="check">
                              <input type="checkbox" name="articles" value={id} /> <span className="mono">{id}</span>{" "}
                              {corpus.byId.get(id)?.title}
                            </label>
                          ))}
                        </fieldset>
                      )}
                      <button className="btn">Send reply &amp; resolve</button>
                      <p className="hint">Replies to uncovered questions appear on the Help-centre health page as drafts for new articles.</p>
                    </form>
                  )}
                </section>
              </div>
            </div>
          </article>
        )}
      </section>
    </div>
  );
}
