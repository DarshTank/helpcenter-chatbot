/**
 * Batch run: data/questions.csv -> answers.csv (+ output/answers.detailed.json)
 *
 *   npm run answer                         # all 60 questions, provider from LLM_PROVIDER (default groq)
 *   npm run answer -- --provider anthropic # use Claude for this run
 *   npm run answer -- --only Q01,Q18       # a few questions
 *   npm run answer -- --no-cache           # ignore cached answers
 *   npm run answer -- --refresh Q44,Q60    # ask these again, reuse the cache for the rest
 */
import { arg, flag } from "./env";
import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { stringify } from "csv-stringify/sync";
import { answerQuestion, type BotAnswer } from "../lib/bot";
import { loadCorpus } from "../lib/articles";
import { getLlm } from "../lib/llm";
import { fileCache } from "../lib/cache-file";
import { isAdminConfigured } from "../lib/firebase/config";
import { getRepo } from "../lib/db";
import { createHandoff } from "../lib/handoffs";
import { handoffReasons } from "../lib/handoff";

interface Row {
  id: string;
  question: string;
}

async function main() {
  const llm = getLlm(arg("provider"));
  const corpus = loadCorpus();
  const only = arg("only")?.split(",").map((s) => s.trim().toUpperCase());
  const concurrency = Math.max(1, Number(arg("concurrency") ?? process.env.CONCURRENCY ?? 1));
  const cache = flag("no-cache") ? undefined : fileCache(path.join(".cache", "answers"));
  // Questions to ask again even if cached (e.g. after fixing a check): --refresh Q44,Q60
  const refresh = new Set(arg("refresh")?.split(",").map((s) => s.trim().toUpperCase()) ?? []);

  const rows = (parse(fs.readFileSync("data/questions.csv", "utf8"), { columns: true, skip_empty_lines: true, trim: true }) as Row[])
    .filter((r) => !only || only.includes(r.id.toUpperCase()));

  console.log(`Hearth Fibre answer bot: ${rows.length} questions, ${llm.provider} / ${llm.model}`);
  console.log(`Articles: ${corpus.active.length} in use, ${corpus.all.length - corpus.active.length} out of date and excluded (${corpus.all.filter((a) => a.supersededBy).map((a) => `${a.id}->${a.supersededBy}`).join(", ")})\n`);

  const results: (BotAnswer & { id: string })[] = new Array(rows.length);
  let next = 0;
  async function worker() {
    while (next < rows.length) {
      const i = next++;
      const row = rows[i];
      try {
        const r = await answerQuestion(row.question, { llm, corpus, cache, refresh: refresh.has(row.id.toUpperCase()) });
        results[i] = { id: row.id, ...r };
        const mark = r.fallback ? "FALLBACK" : r.status.toUpperCase();
        const repaired = r.checks.attempts > 1 && !r.fallback ? " (repaired)" : "";
        console.log(`${row.id}  ${mark.padEnd(11)} [${r.article_ids.join(";") || "-"}]${repaired}  ${row.question.slice(0, 70)}`);
      } catch (err) {
        console.error(`${row.id}  ERROR: ${(err as Error).message}`);
        throw err;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, rows.length) }, worker));

  // Questions the bot could not fully handle go to the human agent queue (/agent), once per question.
  // Written to Firestore when Firebase is configured (skipped otherwise; answers.csv does not need it).
  let handoffs = 0;
  let handoffNote = "";
  if (isAdminConfigured() && !flag("no-db")) {
    const repo = getRepo();
    for (const r of results) if (await createHandoff(repo, r, { source: "batch", key: `batch:${r.id}` })) handoffs++;
  } else {
    handoffNote = " (not saved: Firebase is not configured)";
    handoffs = results.filter((r) => handoffReasons(r).length > 0).length;
  }

  // Required output: id, answer, article_ids (semicolon-separated, empty if no article used)
  fs.writeFileSync(
    "answers.csv",
    stringify(
      results.map((r) => ({ id: r.id, answer: r.answer, article_ids: r.article_ids.join(";") })),
      { header: true, columns: ["id", "answer", "article_ids"] },
    ),
  );
  fs.mkdirSync("output", { recursive: true });
  const detailed = JSON.stringify(
    { provider: llm.provider, model: llm.model, corpusVersion: corpus.version, generatedAt: new Date().toISOString(), results },
    null,
    2,
  );
  fs.writeFileSync(path.join("output", "answers.detailed.json"), detailed);
  // Keep one copy per provider so Groq and Claude runs can be compared side by side.
  fs.writeFileSync(path.join("output", `answers.${llm.provider}.detailed.json`), detailed);

  const count = (s: string) => results.filter((r) => r.status === s).length;
  const answered = count("answered");
  const notCovered = count("not_covered");
  const declined = count("declined");
  const fallbacks = results.filter((r) => r.fallback).length;
  const repaired = results.filter((r) => r.checks.attempts > 1 && !r.fallback).length;
  const tokens = results.reduce((t, r) => ({ i: t.i + r.tokens.input, o: t.o + r.tokens.output }), { i: 0, o: 0 });

  console.log(`
==================== SUMMARY ====================
Questions:             ${results.length}
Answered:              ${answered}
Could not answer:      ${notCovered + declined}
  - not covered:       ${notCovered}${fallbacks ? `  (incl. ${fallbacks} where the checker rejected the model's reply)` : ""}
  - declined (unsafe): ${declined}
Replies fixed after checker feedback: ${repaired}
Passed to a human agent (see /agent): ${handoffs}${handoffNote}
Tokens used to produce these answers: ${tokens.i} in / ${tokens.o} out
Wrote answers.csv and output/answers.detailed.json
=================================================`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
