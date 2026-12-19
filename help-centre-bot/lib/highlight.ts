/**
 * Turns an article body into blocks of sentences, marking the sentences a
 * quote came from. Pure functions, used by the chat drawer and the agent page.
 */
import { normalizeText, quoteFragments } from "./text";

export interface Sentence {
  text: string;
  highlight: boolean;
}
export interface Block {
  kind: "p" | "li" | "ol";
  sentences: Sentence[];
}

export function highlightArticle(body: string, quotes: string[]): Block[] {
  const fragments = quotes.flatMap(quoteFragments).filter((f) => f.split(" ").length >= 3);
  const blocks: Block[] = [];

  for (const raw of body.replace(/\r\n/g, "\n").split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const kind: Block["kind"] = /^[-*]\s+/.test(line) ? "li" : /^\d+\.\s+/.test(line) ? "ol" : "p";
    const content = line.replace(/^([-*]|\d+\.)\s+/, "");
    const parts = content.split(/(?<=[.!?])\s+(?=[A-Z0-9])/);
    blocks.push({
      kind,
      sentences: parts.map((text) => {
        const n = normalizeText(text).replace(/[.;:,]+$/, "");
        const highlight = fragments.some((f) => f.includes(n) || n.includes(f));
        return { text, highlight };
      }),
    });
  }
  return blocks;
}
