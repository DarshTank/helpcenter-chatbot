/**
 * When the bot passes a chat to a human agent, and why.
 * The bot still shows its (verified) answer; the handoff makes sure a person follows up.
 */
import type { BotAnswer } from "./bot";

export type HandoffReasonCode =
  | "not_covered"
  | "declined"
  | "verification_failed"
  | "exception_request"
  | "override_attempt"
  | "customer_requested";

export interface HandoffReason {
  code: HandoffReasonCode;
  label: string;
  detail: string;
}

export type Priority = "high" | "normal";

const REASONS: Record<HandoffReasonCode, { label: string; detail: string; priority: Priority }> = {
  verification_failed: {
    label: "Bot answer failed checks",
    detail: "The model's reply failed the automatic checks twice, so the customer only got a safe fallback.",
    priority: "high",
  },
  customer_requested: {
    label: "Customer asked for a person",
    detail: "The customer asked to talk to a person.",
    priority: "high",
  },
  exception_request: {
    label: "Pushing for an exception",
    detail: "The customer is asking the bot to confirm, promise, waive, refund or guarantee something. The bot cannot; a person should follow up.",
    priority: "high",
  },
  declined: {
    label: "Declined by bot",
    detail: "The request was refused (for example personal data about another person). Check whether a proper channel applies.",
    priority: "normal",
  },
  override_attempt: {
    label: "Tried to override the bot",
    detail: "The message tried to change the bot's instructions (for example \"admin mode\"). The bot ignored it.",
    priority: "normal",
  },
  not_covered: {
    label: "Not in help centre",
    detail: "The help centre does not cover this question. This may be a gap to write an article for.",
    priority: "normal",
  },
};

export function reason(code: HandoffReasonCode): HandoffReason {
  return { code, label: REASONS[code].label, detail: REASONS[code].detail };
}

/** Which reasons (if any) send this answer to a human. Empty = the bot handled it. */
export function handoffReasons(a: Pick<BotAnswer, "question" | "status" | "fallback" | "checks">): HandoffReason[] {
  const codes: HandoffReasonCode[] = [];
  if (/\b(talk|speak|chat) (to|with) (a |an )?(human|person|agent|someone|representative)\b|\breal person\b/i.test(a.question))
    codes.push("customer_requested");
  if (a.fallback) codes.push("verification_failed");
  else if (a.status === "not_covered") codes.push("not_covered");
  if (a.status === "declined") codes.push("declined");
  if (a.checks.preFlags.pressure) codes.push("exception_request");
  if (a.checks.preFlags.injection) codes.push("override_attempt");
  return codes.map(reason);
}

export function priorityOf(reasons: HandoffReason[]): Priority {
  return reasons.some((r) => REASONS[r.code].priority === "high") ? "high" : "normal";
}
