/** Text helpers shared by the server checks and the browser (no Node imports here). */

/** Lower-case, unify quotes/dashes/spaces, drop markdown list markers and emphasis, collapse whitespace. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u2018\u2019\u201B]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2010-\u2015\u2212]/g, "-") // every dash/hyphen variant (gpt-oss writes U+2011)
    .replace(/[\u00A0\u2007\u202F]/g, " ") // non-breaking spaces
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-*]|\d+\.)\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** Split a quote on "..." into the fragments that must each appear in the article. */
export function quoteFragments(quote: string): string[] {
  return quote
    .split(/\.{3}|\u2026/)
    .map((f) => normalizeText(f).replace(/^["']|["']$/g, "").replace(/[.;:,]+$/, "").trim())
    .filter(Boolean);
}
