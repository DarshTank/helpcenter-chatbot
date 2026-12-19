/**
 * Handoff service: creating, requesting and resolving human handoffs.
 * All ownership rules live here (not in the routes), so they are tested once.
 */
import type { BotAnswer } from "./bot";
import { loadCorpus } from "./articles";
import { searchArticles } from "./search";
import { handoffReasons, priorityOf, reason, type HandoffReasonCode } from "./handoff";
import type { HandoffRecord, Repo } from "./db/types";

export interface Actor {
  uid: string;
  email: string;
}

/**
 * Create a handoff if the answer needs one (or `extra` reasons are given).
 * With a `key`, an existing handoff for that key is returned instead of a duplicate.
 */
export async function createHandoff(
  repo: Repo,
  answer: BotAnswer,
  opts: {
    source: HandoffRecord["source"];
    key?: string;
    customer?: Actor;
    chatId?: string;
    extra?: HandoffReasonCode[];
  },
): Promise<HandoffRecord | null> {
  const reasons = handoffReasons(answer);
  for (const code of opts.extra ?? []) if (!reasons.some((r) => r.code === code)) reasons.unshift(reason(code));
  if (reasons.length === 0) return null;

  if (opts.key) {
    const existing = await repo.findHandoffByKey(opts.key);
    if (existing) return existing;
  }

  const corpus = loadCorpus();
  const cited = new Set(answer.article_ids);
  const related = searchArticles(answer.question, corpus.active, 8)
    .filter((h) => !cited.has(h.id))
    .slice(0, 4);

  const handoff: HandoffRecord = {
    id: await repo.nextHandoffId(),
    key: opts.key,
    source: opts.source,
    customerId: opts.customer?.uid,
    customerEmail: opts.customer?.email,
    chatId: opts.chatId,
    createdAt: new Date().toISOString(),
    question: answer.question,
    priority: priorityOf(reasons),
    reasons,
    bot: {
      status: answer.status,
      answer: answer.answer,
      fallback: answer.fallback,
      citations: answer.citations,
      calculation: answer.calculation,
      rejected: answer.checks.rejected,
      preFlags: answer.checks.preFlags,
      model: `${answer.provider} / ${answer.model}`,
    },
    related,
    state: "open",
  };
  await repo.insertHandoff(handoff);
  if (opts.chatId) await repo.setChatHandoff(opts.chatId, handoff.id);
  return handoff;
}

export type RequestHumanResult =
  | { ok: true; handoff: HandoffRecord }
  | { ok: false; status: 404; error: string };

/**
 * Customer pressed "Talk to a person" on one of their chats.
 * Uses the server's stored answer, never text from the browser. Someone else's chat
 * is reported as "not found" so chat IDs cannot be probed.
 */
export async function requestHuman(repo: Repo, chatId: string, customer: Actor): Promise<RequestHumanResult> {
  const chat = chatId ? await repo.getChat(chatId) : null;
  if (!chat || chat.userId !== customer.uid) return { ok: false, status: 404, error: "Chat not found." };

  if (chat.handoffId) {
    const h = await repo.getHandoff(chat.handoffId);
    if (h) {
      if (!h.reasons.some((r) => r.code === "customer_requested")) {
        const reasons = [reason("customer_requested"), ...h.reasons];
        await repo.updateHandoff(h.id, { reasons, priority: priorityOf(reasons), state: "open" });
        return { ok: true, handoff: { ...h, reasons, priority: priorityOf(reasons), state: "open" } };
      }
      return { ok: true, handoff: h };
    }
  }
  const handoff = await createHandoff(repo, chat.result, {
    source: "chat",
    key: `chat:${chat.id}`,
    customer,
    chatId: chat.id,
    extra: ["customer_requested"],
  });
  return { ok: true, handoff: handoff! };
}

export async function resolveHandoff(repo: Repo, id: string, agent: Actor, reply: string, articles: string[]) {
  const text = reply.trim().slice(0, 4000);
  if (!text) return null;
  const valid = new Set(loadCorpus().all.map((a) => a.id));
  const patch: Partial<HandoffRecord> = {
    state: "resolved",
    agentReply: text,
    agentArticles: articles.filter((a) => valid.has(a)),
    resolvedAt: new Date().toISOString(),
    resolvedBy: { uid: agent.uid, email: agent.email },
  };
  await repo.updateHandoff(id, patch);
  return patch;
}

export async function reopenHandoff(repo: Repo, id: string) {
  await repo.updateHandoff(id, { state: "open" });
}

/** What a customer may see about their own handoffs (no internal checker notes or reasons). */
export function customerView(h: HandoffRecord) {
  return {
    id: h.id,
    question: h.question,
    createdAt: h.createdAt,
    state: h.state,
    botAnswer: h.bot.answer,
    agentReply: h.agentReply,
    resolvedAt: h.resolvedAt,
  };
}
