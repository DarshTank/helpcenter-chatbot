import Link from "next/link";
import { buildInsights } from "@/lib/insights";
import { loadCorpus } from "@/lib/articles";
import { getRepo } from "@/lib/db";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function InsightsPage() {
  await requirePageRole("agent");
  const i = await buildInsights(getRepo());
  const corpus = loadCorpus();
  const maxCited = Math.max(1, ...i.usage.map((u) => u.cited));
  const usage = [...i.usage].sort((a, b) => b.cited - a.cited || a.id.localeCompare(b.id));
  const t = i.totals;

  return (
    <div className="report">
      <header className="report-head">
        <p className="eyebrow">Help-centre health</p>
        <h1>What the bot learned about our help centre</h1>
        <p className="lede">
          Every question the bot can&rsquo;t answer, every article that contradicts another, and every article nobody needs
          shows the content team where to work. Built from{" "}
          {i.batch ? (
            <>
              the batch run ({i.batch.model}) and {t.liveChats} live chat{t.liveChats === 1 ? "" : "s"}
            </>
          ) : (
            `${t.liveChats} live chats (no batch run yet)`
          )}
          . Also available as Markdown with <code>npm run report</code>.
        </p>
      </header>

      <dl className="figures">
        <div>
          <dt>Questions seen</dt>
          <dd>{t.questions}</dd>
        </div>
        <div>
          <dt>Answered from articles</dt>
          <dd>{t.answered}</dd>
        </div>
        <div className="warn">
          <dt>Not covered</dt>
          <dd>{t.notCovered}</dd>
        </div>
        <div className="stop">
          <dt>Declined</dt>
          <dd>{t.declined}</dd>
        </div>
        <div>
          <dt>Fixed by checker</dt>
          <dd>{t.repaired}</dd>
        </div>
        <div>
          <dt>Open handoffs</dt>
          <dd>
            <Link href="/agent">{t.handoffsOpen}</Link>
          </dd>
        </div>
      </dl>

      <section className="chapter">
        <div className="chapter-label">
          <span className="num">01</span>
          <h2>Out-of-date articles</h2>
          <p>Retire or rewrite these. The bot already refuses to use them.</p>
        </div>
        <div className="chapter-body">
          {i.outdated.map((o) => (
            <div key={o.id} className="versus">
              <div className="old">
                <p className="eyebrow">
                  <span className="mono">{o.id}</span> · {o.updated} · out of date
                </p>
                <h3>{o.title}</h3>
                <p>{corpus.byId.get(o.id)?.body.split("\n").map((l) => l.replace(/^\s*([-*]|\d+\.)\s+/, "").trim()).filter(Boolean).slice(0, 5).join(" · ")}</p>
              </div>
              <div className="arrow" aria-hidden="true">
                →
              </div>
              <div className="new">
                <p className="eyebrow">
                  <span className="mono">{o.newId}</span> · {o.newUpdated} · current
                </p>
                <h3>{o.newTitle}</h3>
                <p>{o.reason}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="chapter">
        <div className="chapter-label">
          <span className="num">02</span>
          <h2>Gaps</h2>
          <p>Customers asked these and no article answers them. Each one is a candidate for a new article.</p>
        </div>
        <div className="chapter-body">
          {i.gaps.length === 0 ? (
            <p className="muted">No gaps yet.</p>
          ) : (
            <ul className="gaps">
              {i.gaps.map((g) => (
                <li key={g.ref + g.question}>
                  <p className="gap-q">
                    <span className="mono">{g.ref}</span> &ldquo;{g.question}&rdquo;
                  </p>
                  <p className="gap-meta">
                    {g.closest ? (
                      <>
                        Closest article: <span className="mono">{g.closest.id}</span> {g.closest.title}, which doesn&rsquo;t answer it
                      </>
                    ) : (
                      "No related article at all"
                    )}
                    {g.fallback && " · bot reply failed checks"}
                  </p>
                  {g.agentReply && (
                    <p className="draft">
                      <span className="eyebrow">Agent&rsquo;s answer, a draft for the new article</span>
                      {g.agentReply}
                    </p>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      <section className="chapter">
        <div className="chapter-label">
          <span className="num">03</span>
          <h2>Which articles do the work</h2>
          <p>
            Times each article was cited. The most-cited ones matter most to keep accurate.{" "}
            {i.neverCited.length > 0 && `${i.neverCited.length} current articles were never needed.`}
          </p>
        </div>
        <div className="chapter-body">
          <ol className="bars">
            {usage.map((u) => (
              <li key={u.id} className={u.outdated ? "is-old" : u.cited === 0 ? "is-zero" : undefined}>
                <span className="mono">{u.id}</span>
                <span className="bar-title">
                  {u.title}
                  {u.outdated && <em> · out of date</em>}
                </span>
                <span className="bar-track">
                  <span className="bar-fill" style={{ width: `${(u.cited / maxCited) * 100}%` }} />
                </span>
                <span className="bar-n">{u.cited}</span>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="chapter">
        <div className="chapter-label">
          <span className="num">04</span>
          <h2>What the checker caught</h2>
          <p>Model replies that were rejected before any customer saw them.</p>
        </div>
        <div className="chapter-body">
          {i.checkerCatches.length === 0 ? (
            <p className="muted">Nothing was rejected.</p>
          ) : (
            <ul className="catches">
              {i.checkerCatches.map((c) => (
                <li key={c.ref}>
                  <p>
                    <span className="mono">{c.ref}</span> {c.question}{" "}
                    <span className={`tag ${c.outcome === "repaired" ? "done" : "r-verification_failed"}`}>
                      {c.outcome === "repaired" ? "corrected by the model" : "safe fallback shown"}
                    </span>
                  </p>
                  <ul>
                    {[...new Set(c.problems)].map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>
    </div>
  );
}
