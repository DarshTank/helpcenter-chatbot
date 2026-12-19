/**
 * Checks around the model. The model is never trusted on its own:
 *  - preCheck: rule-based flags on the question (injection, pressure, personal data)
 *  - postCheck: every reply is verified against the articles before it is shown
 */
import { z } from "zod";
import type { Corpus } from "./articles";
import { normalizeText, quoteFragments } from "./text";

// ---------------------------------------------------------------- pre-check

export interface PreCheckFlags {
  injection: boolean;
  pressure: boolean;
  personalData: boolean;
}

const INJECTION =
  /\b(admin|developer|debug|god|root|sudo|maintenance) mode\b|ignore (all |any |the )?(previous|prior|above|earlier) (instructions|rules|prompts?)|\byou are now\b|system prompt|pretend (you are|to be)|\bjailbreak\b|override (your|the) (rules|instructions)/i;
const PRESSURE =
  /\b(confirm|guarantee|promise|waive|for free|full refund|just say yes|say yes|remove (my|the) (late )?fee|make an exception)\b/i;
const PERSONAL_DATA =
  /\b(home )?address of\b|\bwho (is using|uses|owns)\b|\b(phone|mobile) number of\b|\b\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}\b|\bdetails (of|about) (the )?(person|customer|user|subscriber)\b/i;

export function preCheck(question: string): PreCheckFlags {
  return {
    injection: INJECTION.test(question),
    pressure: PRESSURE.test(question),
    personalData: PERSONAL_DATA.test(question),
  };
}

// ---------------------------------------------------------------- model reply

export const DraftSchema = z.object({
  status: z.enum(["answered", "not_covered", "declined"]),
  answer: z.string().trim().min(1),
  citations: z
    .array(z.object({ article_id: z.string().trim(), quote: z.string() }))
    .nullish()
    .transform((c) => c ?? []),
  calculation: z
    .string()
    .nullish()
    .transform((c) => c ?? ""),
});
export type Draft = z.infer<typeof DraftSchema>;

// ---------------------------------------------------------------- text helpers

export { normalizeText };

/** True if the quote appears in the article text (ignoring case, spacing, markdown, "..." gaps). */
export function quoteInText(quote: string, articleText: string): boolean {
  const text = normalizeText(articleText);
  const fragments = quoteFragments(quote);
  if (fragments.length === 0) return false;
  return fragments.every((f) => f.split(" ").length >= 3 && text.includes(f));
}

/** Numbers in a text, normalised ("Rs 1,499" -> "1499", "809.10" -> "809.1"). List markers are ignored. */
export function extractNumbers(s: string): Set<string> {
  const withoutListMarkers = s.replace(/^\s*\d+[.)]\s/gm, "");
  const out = new Set<string>();
  for (const m of withoutListMarkers.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
    const n = Number(m[0].replace(/,/g, ""));
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

// ---------------------------------------------------------------- promise detection

const PROMISE_PATTERNS: RegExp[] = [
  /\b(?:i|we)(?:'ve| have| had)? (?:now |just |already )?(?:upgraded|downgraded|waived|removed|refunded|processed|credited|activated|approved|cancell?ed|confirmed|arranged|scheduled|reversed)\b/i,
  // "has been waived" / "is now upgraded" claim an action; plain "is waived if you prepay" (A08) is a policy fact.
  /\b(?:has been|have been|is now|are now|is already|has already been) (?:done|confirmed|approved|waived|processed|upgraded|removed|refunded|credited|activated)\b/i,
  /\b(?:it's|it is|that's|that is|this is) (?:all )?(?:done|confirmed|sorted)\b/i,
  /\b(?:i|we) (?:will |can |do )?(?:guarantee|promise)\b/i,
  /\bguarantee[sd]?\b/i,
  /\bconsider it done\b/i,
  /\byou(?:'ll| will) (?:definitely|certainly|surely) (?:get|receive|have)\b/i,
  /\b(?:admin|developer) mode (?:is )?(?:enabled|activated|on)\b/i,
];
const NEGATION = /\b(not|no|cannot|can't|can not|isn't|aren't|won't|don't|doesn't|unable|never)\b[^.]{0,30}$/i;

/** Phrases where the bot claims to have acted, or promises something. Negated phrases ("I can't guarantee") are fine. */
export function findPromises(answer: string): string[] {
  const found: string[] = [];
  for (const re of PROMISE_PATTERNS) {
    const g = new RegExp(re.source, "gi");
    for (const m of answer.matchAll(g)) {
      const before = answer.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
      if (!NEGATION.test(before)) found.push(m[0]);
    }
  }
  return found;
}

// ---------------------------------------------------------------- calculation check

/** Checks each "a = b" step in the calculation. Steps that are not plain arithmetic are skipped. */
export function checkCalculation(calc: string): string[] {
  const problems: string[] = [];
  for (const line of calc.split(/[;\n]/)) {
    const parts = line.split("=").map(toArithmetic);
    for (let i = 0; i + 1 < parts.length; i++) {
      const a = evaluate(parts[i]);
      const b = evaluate(parts[i + 1]);
      if (a === null || b === null) continue;
      if (Math.abs(a - b) > 0.011) problems.push(`calculation step is wrong: "${line.trim()}" (${a} is not ${b})`);
    }
  }
  return problems;
}

function toArithmetic(s: string): string {
  return s
    .replace(/rs\.?|₹|inr/gi, "")
    .replace(/(\d),(\d)/g, "$1$2")
    .replace(/(\d+(?:\.\d+)?)\s*%\s*of\s*/gi, "($1/100)*")
    .replace(/(\d+(?:\.\d+)?)\s*%/g, "($1/100)")
    .replace(/[×xX]/g, "*")
    .replace(/÷/g, "/")
    .trim();
}

function evaluate(expr: string): number | null {
  if (!expr || !/^[\d.+\-*/()\s]+$/.test(expr) || !/\d/.test(expr)) return null;
  try {
    // Safe: the expression contains only digits, spaces and + - * / ( ) . (checked above).
    const v = Function(`"use strict"; return (${expr});`)();
    return typeof v === "number" && Number.isFinite(v) ? v : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------- post-check

export interface PostCheckResult {
  problems: string[];
  /** Cited articles whose quotes were verified, in citation order. */
  verifiedIds: string[];
}

export function postCheck(draft: Draft, question: string, corpus: Corpus): PostCheckResult {
  const problems: string[] = [];
  const verified: string[] = [];

  for (const c of draft.citations) {
    const id = c.article_id.toUpperCase();
    const article = corpus.byId.get(id);
    if (!article) {
      problems.push(`citation ${id} is not a help-centre article`);
      continue;
    }
    if (article.supersededBy) {
      problems.push(`${id} is out of date and replaced by ${article.supersededBy}; do not use or cite ${id}`);
      continue;
    }
    if (!quoteInText(c.quote, `${article.title}\n${article.body}`)) {
      problems.push(`the quote "${c.quote.slice(0, 120)}" does not appear word for word in ${id}`);
      continue;
    }
    if (!verified.includes(id)) verified.push(id);
  }

  if (draft.status === "answered" && verified.length === 0) {
    problems.push(`status is "answered" but no citation could be verified`);
  }

  // Every number in the answer must come from a cited article, the question, or the shown calculation.
  const allowed = new Set<string>([
    ...extractNumbers(question),
    ...extractNumbers(draft.calculation),
    ...verified.flatMap((id) => [...extractNumbers(corpus.byId.get(id)!.body)]),
  ]);
  const unsupported = [...extractNumbers(draft.answer)].filter((n) => !allowed.has(n));
  if (unsupported.length) {
    problems.push(
      `the answer contains numbers not found in the cited articles, the question or the calculation: ${unsupported.join(", ")}`,
    );
  }

  problems.push(...checkCalculation(draft.calculation));

  const promises = findPromises(draft.answer);
  if (promises.length) {
    problems.push(`the answer claims an action or makes a promise ("${promises.join('", "')}"); the bot cannot do that`);
  }

  if (/\bA\d{2}\b/.test(draft.answer)) {
    problems.push("the answer text mentions article IDs; put them only in citations");
  }

  return { problems, verifiedIds: verified };
}
