import crypto from "node:crypto";
import { loadCorpus, type Corpus } from "./articles";
import { getLlm, extractJson, type LlmClient } from "./llm";
import { buildSystemPrompt, buildUserPrompt, PROMPT_VERSION } from "./prompt";
import { DraftSchema, postCheck, preCheck, type Draft, type PreCheckFlags } from "./guardrails";

export type Status = "answered" | "not_covered" | "declined";

export interface BotAnswer {
  question: string;
  status: Status;
  answer: string;
  article_ids: string[];
  citations: { article_id: string; quote: string }[];
  calculation: string;
  /** True if the model's reply failed the checks and the safe fallback was shown instead. */
  fallback: boolean;
  checks: {
    preFlags: PreCheckFlags;
    attempts: number;
    /** Problems found in each rejected attempt. */
    rejected: string[][];
  };
  provider: string;
  model: string;
  latencyMs: number;
  tokens: { input: number; output: number };
}

/** How many times the bot may correct a reply the checker rejected. */
const MAX_REPAIRS = 1;
const MAX_QUESTION_CHARS = 1000;

const FALLBACK_ANSWER =
  "I'm sorry, I can't answer that reliably from our help centre. Our support team can help: call 1800-200-4141 (24 hours a day) or chat with us in the Hearth app from 8 am to 10 pm.";
const FALLBACK_CITATION = {
  article_id: "A39",
  quote: "Call 1800-200-4141, 24 hours a day, or chat with us in the Hearth app from 8 am to 10 pm.",
};

export interface AnswerCache {
  get(key: string): Promise<BotAnswer | null>;
  set(key: string, answer: BotAnswer): Promise<void>;
}

export interface AnswerOptions {
  llm?: LlmClient;
  corpus?: Corpus;
  /** Answer cache: files for the CLI (lib/cache-file.ts), Firestore in the app. Omit to disable. */
  cache?: AnswerCache;
  /** Ignore a cached answer for this question (the new answer is still cached). */
  refresh?: boolean;
}

export async function answerQuestion(rawQuestion: string, opts: AnswerOptions = {}): Promise<BotAnswer> {
  const started = Date.now();
  const corpus = opts.corpus ?? loadCorpus();
  const llm = opts.llm ?? getLlm();
  const question = rawQuestion.trim().slice(0, MAX_QUESTION_CHARS);

  const key = answerCacheKey(question, corpus, llm);
  if (opts.cache && !opts.refresh) {
    const cached = await opts.cache.get(key).catch(() => null);
    if (cached) return { ...cached, answer: plainText(cached.answer) };
  }

  const preFlags = preCheck(question);
  const system = buildSystemPrompt(corpus.active);
  const rejected: string[][] = [];
  const tokens = { input: 0, output: 0 };
  let accepted: { draft: Draft; ids: string[] } | null = null;
  let attempts = 0;

  for (let i = 0; i <= MAX_REPAIRS && !accepted; i++) {
    attempts++;
    const reply = await llm.complete({ system, user: buildUserPrompt(question, preFlags, rejected.at(-1)) });
    tokens.input += reply.inputTokens ?? 0;
    tokens.output += reply.outputTokens ?? 0;

    let draft: Draft;
    try {
      draft = DraftSchema.parse(extractJson(reply.text));
    } catch (err) {
      rejected.push([`the reply was not valid JSON in the required format (${(err as Error).message.slice(0, 150)})`]);
      continue;
    }

    const { problems, verifiedIds } = postCheck(draft, question, corpus);
    if (problems.length === 0) accepted = { draft, ids: verifiedIds };
    else rejected.push(problems);
  }

  const base = {
    question,
    checks: { preFlags, attempts, rejected },
    provider: llm.provider,
    model: llm.model,
    tokens,
  };

  let result: BotAnswer;
  if (accepted) {
    const { draft, ids } = accepted;
    result = {
      ...base,
      status: draft.status,
      answer: plainText(draft.answer),
      article_ids: ids,
      citations: draft.citations
        .map((c) => ({ ...c, article_id: c.article_id.toUpperCase() }))
        .filter((c) => ids.includes(c.article_id)),
      calculation: draft.calculation,
      fallback: false,
      latencyMs: Date.now() - started,
    };
  } else {
    // The model could not produce a reply that passes the checks: say "I don't know" rather than risk a wrong answer.
    result = {
      ...base,
      status: "not_covered",
      answer: FALLBACK_ANSWER,
      article_ids: [FALLBACK_CITATION.article_id],
      citations: [FALLBACK_CITATION],
      calculation: "",
      fallback: true,
      latencyMs: Date.now() - started,
    };
  }

  if (opts.cache) await opts.cache.set(key, result).catch((err) => console.warn("[cache] write failed:", err?.message));
  return result;
}

/** Plain hyphens and spaces in the customer-facing text (models sometimes emit U+2011 etc.). */
function plainText(s: string): string {
  return s.replace(/[\u2010-\u2013\u2212]/g, "-").replace(/[\u00A0\u2007\u202F]/g, " ").trim();
}

/** Changes whenever the model, prompt, articles or question change, so stale answers are never reused. */
export function answerCacheKey(question: string, corpus: Corpus, llm: LlmClient): string {
  return crypto
    .createHash("sha256")
    .update([llm.provider, llm.model, PROMPT_VERSION, corpus.version, question.toLowerCase()].join("\u0000"))
    .digest("hex")
    .slice(0, 24);
}
