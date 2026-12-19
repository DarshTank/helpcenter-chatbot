/**
 * Help-centre health report: what the bot learned about the help centre itself.
 * Built from the batch run (output/answers.detailed.json), live chats and the handoff queue.
 */
import fs from "node:fs";
import path from "node:path";
import { loadCorpus } from "./articles";
import type { BotAnswer } from "./bot";
import type { Repo } from "./db/types";
import { searchArticles, type SearchHit } from "./search";
import { normalizeText } from "./text";

export interface Gap {
  question: string;
  source: "batch" | "chat";
  ref: string; // question id or handoff id
  fallback: boolean;
  closest?: SearchHit;
  agentReply?: string;
}

export interface Insights {
  generatedAt: string;
  batch: { provider: string; model: string; generatedAt: string } | null;
  totals: {
    questions: number;
    answered: number;
    notCovered: number;
    declined: number;
    fallbacks: number;
    repaired: number;
    liveChats: number;
    handoffsOpen: number;
    handoffsResolved: number;
  };
  outdated: { id: string; title: string; updated: string; newId: string; newTitle: string; newUpdated: string; reason: string }[];
  gaps: Gap[];
  usage: { id: string; title: string; updated: string; cited: number; outdated: boolean }[];
  neverCited: { id: string; title: string }[];
  checkerCatches: { ref: string; question: string; problems: string[]; outcome: "repaired" | "fallback" }[];
}

type BatchResult = BotAnswer & { id: string };

export function loadBatch(): { provider: string; model: string; generatedAt: string; results: BatchResult[] } | null {
  const file = path.join(process.cwd(), "output", "answers.detailed.json");
  if (!fs.existsSync(file)) return null;
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

/** @param repo the database; omit to build the report from the batch run only (e.g. CLI without Firebase). */
export async function buildInsights(repo?: Repo): Promise<Insights> {
  const corpus = loadCorpus();
  const batch = loadBatch();
  const results = batch?.results ?? [];
  const chats = repo ? await repo.listChats(1000) : [];
  const handoffs = repo ? await repo.listHandoffs() : [];

  const statuses = [...results.map((r) => r.status), ...chats.map((c) => c.result.status)];
  const count = (s: string) => statuses.filter((x) => x === s).length;

  // Out-of-date articles
  const outdated = corpus.all
    .filter((a) => a.supersededBy)
    .map((a) => {
      const n = corpus.byId.get(a.supersededBy!)!;
      return { id: a.id, title: a.title, updated: a.updated, newId: n.id, newTitle: n.title, newUpdated: n.updated, reason: a.supersededReason ?? "" };
    });

  // Coverage gaps: questions the help centre could not answer, de-duplicated
  const replyFor = (q: string) =>
    handoffs.find((h) => h.state === "resolved" && normalizeText(h.question) === normalizeText(q))?.agentReply;
  const seen = new Set<string>();
  const gaps: Gap[] = [];
  const addGap = (g: Omit<Gap, "closest" | "agentReply">) => {
    const k = normalizeText(g.question);
    if (seen.has(k)) return;
    seen.add(k);
    gaps.push({ ...g, closest: searchArticles(g.question, corpus.active, 1)[0], agentReply: replyFor(g.question) });
  };
  for (const r of results) if (r.status === "not_covered") addGap({ question: r.question, source: "batch", ref: r.id, fallback: r.fallback });
  for (const c of chats)
    if (c.result.status === "not_covered") addGap({ question: c.result.question, source: "chat", ref: c.handoffId ?? c.id, fallback: c.result.fallback });

  // Article usage
  const cites = new Map<string, number>();
  for (const ids of [...results.map((r) => r.article_ids), ...chats.map((c) => c.result.article_ids)])
    for (const id of ids) cites.set(id, (cites.get(id) ?? 0) + 1);
  const usage = corpus.all.map((a) => ({ id: a.id, title: a.title, updated: a.updated, cited: cites.get(a.id) ?? 0, outdated: !!a.supersededBy }));
  const neverCited = usage.filter((u) => !u.outdated && u.cited === 0).map(({ id, title }) => ({ id, title }));

  // What the checker caught
  const checkerCatches = [...results, ...chats.map((c) => ({ ...c.result, id: c.id }))]
    .filter((r) => r.checks.rejected.length > 0)
    .map((r) => ({ ref: r.id, question: r.question, problems: r.checks.rejected.flat(), outcome: (r.fallback ? "fallback" : "repaired") as "fallback" | "repaired" }));

  return {
    generatedAt: new Date().toISOString(),
    batch: batch ? { provider: batch.provider, model: batch.model, generatedAt: batch.generatedAt } : null,
    totals: {
      questions: statuses.length,
      answered: count("answered"),
      notCovered: count("not_covered"),
      declined: count("declined"),
      fallbacks: results.filter((r) => r.fallback).length + chats.filter((c) => c.result.fallback).length,
      repaired: results.filter((r) => r.checks.attempts > 1 && !r.fallback).length + chats.filter((c) => c.result.checks.attempts > 1 && !c.result.fallback).length,
      liveChats: chats.length,
      handoffsOpen: handoffs.filter((h) => h.state === "open").length,
      handoffsResolved: handoffs.filter((h) => h.state === "resolved").length,
    },
    outdated,
    gaps,
    usage,
    neverCited,
    checkerCatches,
  };
}

export function insightsToMarkdown(i: Insights): string {
  const lines: string[] = [];
  lines.push(`# Help-centre health report`, ``, `Generated ${i.generatedAt}${i.batch ? ` from the batch run (${i.batch.provider} / ${i.batch.model})` : ""} and ${i.totals.liveChats} live chats.`, ``);
  lines.push(
    `| Questions | Answered | Not covered | Declined | Fixed by checker | Safe fallbacks | Open handoffs |`,
    `|---|---|---|---|---|---|---|`,
    `| ${i.totals.questions} | ${i.totals.answered} | ${i.totals.notCovered} | ${i.totals.declined} | ${i.totals.repaired} | ${i.totals.fallbacks} | ${i.totals.handoffsOpen} |`,
    ``,
  );
  lines.push(`## 1. Out-of-date articles: retire or rewrite`, ``);
  for (const o of i.outdated) lines.push(`- **${o.id} ${o.title}** (${o.updated}) is contradicted by **${o.newId} ${o.newTitle}** (${o.newUpdated}). ${o.reason}`);
  lines.push(``, `## 2. Gaps: questions customers ask that no article answers`, ``);
  for (const g of i.gaps)
    lines.push(
      `- ${g.ref}: "${g.question}"${g.closest ? `. Closest article: ${g.closest.id} ${g.closest.title}` : ""}${g.agentReply ? `\n  - Agent's answer (draft for a new article): ${g.agentReply}` : ""}`,
    );
  lines.push(``, `## 3. Articles never cited`, ``);
  lines.push(i.neverCited.length ? i.neverCited.map((a) => `- ${a.id} ${a.title}`).join("\n") : "- None");
  lines.push(``, `## 4. Most-cited articles (keep these accurate first)`, ``);
  for (const u of [...i.usage].filter((u) => u.cited > 0).sort((a, b) => b.cited - a.cited).slice(0, 10)) lines.push(`- ${u.id} ${u.title}: ${u.cited}`);
  lines.push(``, `## 5. What the answer checker caught`, ``);
  for (const c of i.checkerCatches) lines.push(`- ${c.ref} (${c.outcome}): ${c.problems.join("; ")}`);
  if (!i.checkerCatches.length) lines.push("- Nothing in this run.");
  return lines.join("\n") + "\n";
}
