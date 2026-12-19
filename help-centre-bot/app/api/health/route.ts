import { NextResponse } from "next/server";
import { isAdminConfigured, isClientConfigured } from "@/lib/firebase/config";
import { loadCorpus } from "@/lib/articles";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Deployment check: is everything configured? (No secrets in the response.) */
export async function GET() {
  const corpus = loadCorpus();
  const provider = (process.env.LLM_PROVIDER || "groq").toLowerCase();
  const llmKey = provider === "groq" ? !!process.env.GROQ_API_KEY : !!process.env.ANTHROPIC_API_KEY;
  const checks = {
    articles: corpus.all.length === 40,
    llm: llmKey,
    firebaseServer: isAdminConfigured(),
    firebaseClient: isClientConfigured(),
    agentEmails: !!process.env.AGENT_EMAILS,
  };
  const ok = Object.values(checks).every(Boolean);
  return NextResponse.json({ ok, provider, articlesInUse: corpus.active.length, checks }, { status: ok ? 200 : 503 });
}
