import { highlightArticle } from "@/lib/highlight";

/** An article with the quoted sentences marked. Works in server and client components. */
export function ArticleBody({ body, quotes = [] }: { body: string; quotes?: string[] }) {
  const blocks = highlightArticle(body, quotes);
  let mark = 0;
  const render = (b: (typeof blocks)[number]) =>
    b.sentences.map((s, j) => (
      <span key={j}>
        {j > 0 && " "}
        {s.highlight ? (
          <mark className="hl" style={{ ["--i" as string]: mark++ }}>
            {s.text}
          </mark>
        ) : (
          s.text
        )}
      </span>
    ));

  // Group consecutive list items into one list.
  const out: React.ReactNode[] = [];
  for (let i = 0; i < blocks.length; ) {
    const kind = blocks[i].kind;
    if (kind === "p") {
      out.push(<p key={i}>{render(blocks[i])}</p>);
      i++;
      continue;
    }
    const items: React.ReactNode[] = [];
    const start = i;
    while (i < blocks.length && blocks[i].kind === kind) {
      items.push(<li key={i}>{render(blocks[i])}</li>);
      i++;
    }
    out.push(kind === "ol" ? <ol key={start}>{items}</ol> : <ul key={start}>{items}</ul>);
  }
  return <div className="article-body">{out}</div>;
}
