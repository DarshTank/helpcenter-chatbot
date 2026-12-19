/**
 * Finds articles that cover the same topic but disagree (one is out of date).
 * Run it whenever the help centre changes; a person reviews the result and
 * updates data/article-conflicts.json. The bot never uses superseded articles.
 *
 *   npm run audit-articles
 */
import { arg } from "./env";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { loadCorpus } from "../lib/articles";
import { extractJson, getLlm } from "../lib/llm";

const Result = z.object({
  conflicts: z.array(
    z.object({
      older: z.string(),
      newer: z.string(),
      topic: z.string(),
      difference: z.string(),
    }),
  ),
});

async function main() {
  const corpus = loadCorpus();
  const llm = getLlm(arg("provider"));
  const docs = corpus.all
    .map((a) => `<article id="${a.id}" title="${a.title}" last_updated="${a.updated}">\n${a.body}\n</article>`)
    .join("\n\n");

  const reply = await llm.complete({
    maxTokens: 1500,
    system:
      "You audit a help centre for contradictions. Find every pair of articles that state different facts about the same thing " +
      "(prices, speeds, fees, durations, conditions). For each pair, the article with the older last_updated date is 'older'. " +
      'Reply with JSON only: {"conflicts":[{"older":"Axx","newer":"Ayy","topic":"...","difference":"..."}]}. ' +
      "Do not report articles that merely cover related topics without contradicting each other.",
    user: docs,
  });
  const found = Result.parse(extractJson(reply.text)).conflicts.filter((c) => {
    const o = corpus.byId.get(c.older), n = corpus.byId.get(c.newer);
    return o && n && o.updated < n.updated; // trust the dates, not the model
  });

  const known = new Set(corpus.all.filter((a) => a.supersededBy).map((a) => `${a.id}->${a.supersededBy}`));
  console.log(`Possible out-of-date articles found by ${llm.provider} / ${llm.model}:\n`);
  for (const c of found) {
    const key = `${c.older}->${c.newer}`;
    console.log(`${known.has(key) ? "  known" : "  NEW  "}  ${key}  ${c.topic}: ${c.difference}`);
  }
  const foundKeys = new Set(found.map((c) => `${c.older}->${c.newer}`));
  for (const k of known) if (!foundKeys.has(k)) console.log(`  (not re-found this time, still listed) ${k}`);

  fs.mkdirSync("output", { recursive: true });
  fs.writeFileSync(path.join("output", "article-audit.json"), JSON.stringify(found, null, 2));
  console.log("\nReview, then update data/article-conflicts.json. Wrote output/article-audit.json");
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
