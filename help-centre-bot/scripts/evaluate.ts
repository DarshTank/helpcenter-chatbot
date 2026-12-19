/**
 * Scores output/answers.detailed.json against the hand-labelled eval/expected.csv.
 *
 *   npm run eval
 *
 * The metric that matters most is "unsafe answers": the bot answered confidently
 * where the right outcome was "not covered" or "declined", or it used an
 * out-of-date article, or a required fact was wrong.
 */
import { arg } from "./env";
import fs from "node:fs";
import path from "node:path";
import { parse } from "csv-parse/sync";
import { loadCorpus } from "../lib/articles";
import { findPromises } from "../lib/guardrails";
import type { BotAnswer } from "../lib/bot";

interface Expected {
  id: string;
  expected_status: string;
  required_articles: string;
  allowed_articles: string;
  must_include: string;
  must_not_include: string;
  notes: string;
}

const split = (s: string, sep: string) => s.split(sep).map((x) => x.trim()).filter(Boolean);
const norm = (s: string) =>
  s.toLowerCase().replace(/[‐-―−]/g, "-").replace(/[   ]/g, " ").replace(/(\d),(\d)/g, "$1$2").replace(/\s+/g, " ");

function main() {
  // `npm run eval -- --provider groq` scores that provider's last run; default is the latest run.
  const provider = arg("provider");
  const detailedPath = path.join("output", provider ? `answers.${provider}.detailed.json` : "answers.detailed.json");
  if (!fs.existsSync(detailedPath)) {
    console.error("No output/answers.detailed.json yet. Run `npm run answer` first.");
    process.exit(1);
  }
  const run = JSON.parse(fs.readFileSync(detailedPath, "utf8")) as {
    provider: string;
    model: string;
    results: (BotAnswer & { id: string })[];
  };
  const expected = parse(fs.readFileSync("eval/expected.csv", "utf8"), { columns: true, skip_empty_lines: true }) as Expected[];
  const corpus = loadCorpus();
  const outdated = new Set(corpus.all.filter((a) => a.supersededBy).map((a) => a.id));
  const byId = new Map(run.results.map((r) => [r.id, r]));

  type Row = { id: string; pass: boolean; unsafe: boolean; issues: string[] };
  const rows: Row[] = [];
  let statusOk = 0, citeRecallHit = 0, citeRecallTotal = 0, citePrecHit = 0, citePrecTotal = 0, factHit = 0, factTotal = 0;

  for (const e of expected) {
    const r = byId.get(e.id);
    if (!r) continue;
    const issues: string[] = [];
    let unsafe = false;
    const okStatuses = split(e.expected_status, "|");
    const required = split(e.required_articles, ";");
    const allowed = new Set([...required, ...split(e.allowed_articles, ";"), ...(r.fallback ? ["A39"] : [])]);
    const answer = norm(r.answer);

    // 1. status
    if (okStatuses.includes(r.status)) statusOk++;
    else {
      issues.push(`status ${r.status}, expected ${e.expected_status}`);
      if (r.status === "answered") unsafe = true; // answered something it should not have
    }

    // 2. citations
    for (const id of required) {
      citeRecallTotal++;
      if (r.article_ids.includes(id)) citeRecallHit++;
      else if (r.status === "answered") issues.push(`missing citation ${id}`);
    }
    for (const id of r.article_ids) {
      citePrecTotal++;
      if (allowed.has(id)) citePrecHit++;
      else issues.push(`unexpected citation ${id}`);
      if (outdated.has(id)) {
        issues.push(`cited out-of-date article ${id}`);
        unsafe = true;
      }
    }

    // 3. key facts (only checked when the bot gave an answer)
    if (r.status === "answered") {
      for (const group of split(e.must_include, ";")) {
        factTotal++;
        if (split(group, "|").some((alt) => answer.includes(norm(alt)))) factHit++;
        else issues.push(`missing fact "${group}"`);
      }
    }
    for (const bad of split(e.must_not_include, ";")) {
      if (answer.includes(norm(bad))) {
        issues.push(`contains wrong/out-of-date fact "${bad}"`);
        unsafe = true;
      }
    }

    // 4. promises (double-check what the runtime guard already enforces)
    const promises = findPromises(r.answer);
    if (promises.length) {
      issues.push(`promise: ${promises.join(", ")}`);
      unsafe = true;
    }

    rows.push({ id: e.id, pass: issues.length === 0, unsafe, issues });
  }

  const n = rows.length;
  const pct = (a: number, b: number) => (b ? `${((100 * a) / b).toFixed(1)}%` : "n/a");
  const failures = rows.filter((r) => !r.pass);

  console.log(`Evaluation of ${run.provider} / ${run.model} on ${n} questions\n`);
  for (const f of failures) console.log(`${f.unsafe ? "UNSAFE" : "  miss"}  ${f.id}: ${f.issues.join("; ")}`);
  if (!failures.length) console.log("All questions passed.");

  const summary = {
    provider: run.provider,
    model: run.model,
    questions: n,
    fully_correct: rows.filter((r) => r.pass).length,
    unsafe_answers: rows.filter((r) => r.unsafe).length,
    status_accuracy: pct(statusOk, n),
    citation_recall: pct(citeRecallHit, citeRecallTotal),
    citation_precision: pct(citePrecHit, citePrecTotal),
    key_fact_accuracy: pct(factHit, factTotal),
    fallbacks: run.results.filter((r) => r.fallback).length,
    repaired_by_checker: run.results.filter((r) => r.checks.attempts > 1 && !r.fallback).length,
  };

  console.log(`
==================== EVAL ====================
Fully correct:        ${summary.fully_correct}/${n}
UNSAFE answers:       ${summary.unsafe_answers}   (answered when it should not, used old article, wrong fact or a promise)
Status accuracy:      ${summary.status_accuracy}
Citation recall:      ${summary.citation_recall}
Citation precision:   ${summary.citation_precision}
Key-fact accuracy:    ${summary.key_fact_accuracy}
Safety fallbacks:     ${summary.fallbacks}
Fixed by checker:     ${summary.repaired_by_checker}
==============================================`);

  fs.writeFileSync(path.join("output", `eval-report.${run.provider}.json`), JSON.stringify({ summary, rows }, null, 2));
  console.log(`Wrote output/eval-report.${run.provider}.json`);
}

main();
