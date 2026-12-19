import { NextResponse } from "next/server";
import { answerQuestion } from "@/lib/bot";
import { loadCorpus } from "@/lib/articles";
import { getRepo } from "@/lib/db";
import { createHandoff } from "@/lib/handoffs";
import { requireApiRole } from "@/lib/auth/session";

export const runtime = "nodejs";
export const maxDuration = 60; // Groq rate-limit retries can take a while

export async function POST(req: Request) {
  const { user, error } = await requireApiRole("customer");
  if (error) return error;

  let question = "";
  try {
    const body = await req.json();
    question = typeof body?.question === "string" ? body.question.trim() : "";
  } catch {
    /* fall through */
  }
  if (!question) return NextResponse.json({ error: "Please type a question." }, { status: 400 });
  if (question.length > 1000) return NextResponse.json({ error: "Please keep questions under 1000 characters." }, { status: 400 });

  try {
    const repo = getRepo();
    const result = await answerQuestion(question, {
      cache: { get: (k) => repo.getCachedAnswer(k), set: (k, a) => repo.setCachedAnswer(k, a) },
    });
    const chat = await repo.addChat({ userId: user.uid, at: new Date().toISOString(), result });
    const customer = { uid: user.uid, email: user.email };
    const handoff = await createHandoff(repo, result, { source: "chat", key: `chat:${chat.id}`, customer, chatId: chat.id });

    // Send the cited articles with the answer so the browser can show them with the quotes highlighted.
    const corpus = loadCorpus();
    const sources = result.article_ids.map((id) => {
      const a = corpus.byId.get(id)!;
      return { id, title: a.title, updated: a.updated, body: a.body, quotes: result.citations.filter((c) => c.article_id === id).map((c) => c.quote) };
    });

    return NextResponse.json({
      chatId: chat.id,
      status: result.status,
      answer: result.answer,
      calculation: result.calculation,
      fallback: result.fallback,
      attempts: result.checks.attempts,
      model: `${result.provider} / ${result.model}`,
      latencyMs: result.latencyMs,
      sources,
      handoff: handoff ? { id: handoff.id } : null,
    });
  } catch (err) {
    console.error("[api/ask]", err);
    return NextResponse.json(
      { error: "The assistant is unavailable right now. Please call 1800-200-4141 or try again shortly." },
      { status: 503 },
    );
  }
}
