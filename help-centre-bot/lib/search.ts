/**
 * Small BM25 keyword search over the current articles. Used to suggest
 * "related articles" to human agents and to find the closest article for
 * questions the help centre does not cover. (The bot itself reads every article.)
 */
import type { Article } from "./articles";
import { normalizeText } from "./text";

const STOPWORDS = new Set(
  "a an the and or but if of to in on at for from by with is are was were be been am do does did i me my we our you your it its this that these those can could will would should what when where which who how why there here so as not no yes any all get got have has had just please about after before into than then them they he she his her him us up out mode now done tell want need also like one make know free say confirm hearth fibre support supported offer use plan".split(
    " ",
  ),
);

// A few domain synonyms so customer wording finds help-centre wording.
const SYNONYMS: Record<string, string[]> = {
  price: ["rs", "plan", "cost"],
  cost: ["rs", "price", "charge"],
  fee: ["charge", "rs"],
  wifi: ["wi-fi", "router"],
  "wi-fi": ["wifi", "router"],
  internet: ["connection"],
  down: ["outage", "connection"],
  slow: ["speed"],
  money: ["refund", "payment"],
  cancel: ["cancelling", "cancellation"],
  move: ["shift", "shifting"],
  moving: ["shift", "shifting"],
  pause: ["vacation"],
  office: ["business"],
  discount: ["off"],
  bill: ["billing", "invoice"],
};

export function tokenize(s: string): string[] {
  return normalizeText(s)
    .replace(/(\d),(\d)/g, "$1$2") // "3,300" is one number
    .replace(/[^a-z0-9\- ]/g, " ")
    .split(/\s+/)
    .map(stem)
    .filter((t) => t.length > 1 && !STOPWORDS.has(t));
}

function stem(t: string): string {
  if (t.length > 5 && t.endsWith("ing")) return t.slice(0, -3);
  if (t.length > 4 && t.endsWith("ed")) return t.slice(0, -2);
  if (t.length > 3 && t.endsWith("s") && !t.endsWith("ss")) return t.slice(0, -1);
  return t;
}

const MIN_SCORE = 1.5;
const RELATIVE_CUTOFF = 0.4;

export interface SearchHit {
  id: string;
  title: string;
  score: number;
  /** Query terms found in the article, for showing "why this article". */
  matched: string[];
}

export function searchArticles(query: string, articles: Article[], limit = 5): SearchHit[] {
  // Query terms with weights: the customer's own words count fully, synonyms half.
  const qTerms = new Map<string, number>();
  for (const t of tokenize(query)) {
    qTerms.set(t, 1);
    for (const syn of SYNONYMS[t] ?? []) if (!qTerms.has(stem(syn))) qTerms.set(stem(syn), 0.5);
  }
  if (qTerms.size === 0) return [];

  // Title words count twice.
  const docs = articles.map((a) => tokenize(`${a.title} ${a.title} ${a.body}`));
  const avgLen = docs.reduce((n, d) => n + d.length, 0) / Math.max(1, docs.length);
  const df = new Map<string, number>();
  for (const d of docs) for (const t of new Set(d)) df.set(t, (df.get(t) ?? 0) + 1);

  const k1 = 1.4, b = 0.75, N = docs.length;
  const hits = articles.map((a, i) => {
    const tf = new Map<string, number>();
    for (const t of docs[i]) tf.set(t, (tf.get(t) ?? 0) + 1);
    let score = 0;
    const matched: string[] = [];
    for (const [q, weight] of qTerms) {
      const f = tf.get(q);
      if (!f) continue;
      if (weight === 1) matched.push(q);
      const idf = Math.log(1 + (N - (df.get(q) ?? 0) + 0.5) / ((df.get(q) ?? 0) + 0.5));
      score += (weight * idf * f * (k1 + 1)) / (f + k1 * (1 - b + (b * docs[i].length) / avgLen));
    }
    return { id: a.id, title: a.title, score: Math.round(score * 100) / 100, matched };
  });

  // Keep only articles that match at least one of the customer's own words and score near the best match.
  const ranked = hits.filter((h) => h.matched.length > 0).sort((x, y) => y.score - x.score);
  const top = ranked[0]?.score ?? 0;
  return ranked.filter((h) => h.score >= Math.max(MIN_SCORE, top * RELATIVE_CUTOFF)).slice(0, limit);
}
