import fs from "node:fs";
import path from "node:path";
import type { BotAnswer } from "@/lib/bot";
import { requirePageRole } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

interface Detailed {
  provider: string;
  model: string;
  generatedAt: string;
  results: (BotAnswer & { id: string })[];
}

export default async function ResultsPage() {
  await requirePageRole("agent");
  const file = path.join(process.cwd(), "output", "answers.detailed.json");
  if (!fs.existsSync(file)) {
    return (
      <div className="report">
        <p className="eyebrow">Batch run</p>
        <h1>Batch results</h1>
        <p>
          No batch run yet. Run <code>npm run answer</code> to answer all 60 questions.
        </p>
      </div>
    );
  }
  const run = JSON.parse(fs.readFileSync(file, "utf8")) as Detailed;
  const count = (s: string) => run.results.filter((r) => r.status === s).length;

  return (
    <div className="report">
      <p className="eyebrow">Batch run · questions.csv</p>
      <h1>All 60 questions, answered</h1>
      <p className="muted">
        {run.provider} / {run.model} · {new Date(run.generatedAt).toLocaleString()}
      </p>
      <dl className="figures">
        <div>
          <dt>Questions</dt>
          <dd>{run.results.length}</dd>
        </div>
        <div>
          <dt>Answered</dt>
          <dd>{count("answered")}</dd>
        </div>
        <div className="warn">
          <dt>Could not answer</dt>
          <dd>{count("not_covered") + count("declined")}</dd>
        </div>
        <div>
          <dt>Not covered · declined</dt>
          <dd>
            {count("not_covered")} · {count("declined")}
          </dd>
        </div>
        <div>
          <dt>Safety fallbacks</dt>
          <dd>{run.results.filter((r) => r.fallback).length}</dd>
        </div>
      </dl>
      <div className="table-wrap"><table className="results-table">
        <thead>
          <tr>
            <th>ID</th>
            <th>Question</th>
            <th>Status</th>
            <th>Answer</th>
            <th>Articles</th>
          </tr>
        </thead>
        <tbody>
          {run.results.map((r) => (
            <tr key={r.id}>
              <td className="mono">{r.id}</td>
              <td>{r.question}</td>
              <td>
                <span className={`pill ${r.fallback ? "warn" : r.status === "answered" ? "ok" : r.status === "declined" ? "stop" : "warn"}`}>{r.fallback ? "fallback" : r.status.replace("_", " ")}</span>
              </td>
              <td>{r.answer}</td>
              <td className="mono">{r.article_ids.join("; ")}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
    </div>
  );
}
