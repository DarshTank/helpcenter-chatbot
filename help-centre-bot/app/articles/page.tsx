import { loadCorpus } from "@/lib/articles";
import { searchArticles } from "@/lib/search";
import { ArticleBody } from "@/components/ArticleBody";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function ArticlesPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requirePageRole("agent");
  const { q = "" } = await searchParams;
  const corpus = loadCorpus();
  const hits = q.trim() ? searchArticles(q, corpus.all, 40) : null;
  const shown = hits ? hits.map((h) => corpus.byId.get(h.id)!) : corpus.all;

  return (
    <div className="library">
      <header className="report-head">
        <p className="eyebrow">Help centre</p>
        <h1>All {corpus.all.length} articles</h1>
        <form className="search" role="search">
          <label htmlFor="q" className="sr-only">
            Search articles
          </label>
          <input id="q" name="q" defaultValue={q} placeholder="Search: refund, router, discount…" />
          <button className="btn">Search</button>
        </form>
        {hits && <p className="muted">{hits.length} matching articles for &ldquo;{q}&rdquo;</p>}
      </header>
      <div className="library-grid">
        {shown.map((a) => (
          <article key={a.id} id={a.id} className={`card ${a.supersededBy ? "is-old" : ""}`}>
            <p className="eyebrow">
              <span className="mono">{a.id}</span> · updated {a.updated}
              {a.supersededBy && <span className="tag r-verification_failed">out of date → {a.supersededBy}</span>}
            </p>
            <h2>{a.title}</h2>
            <ArticleBody body={a.body} />
          </article>
        ))}
      </div>
    </div>
  );
}
