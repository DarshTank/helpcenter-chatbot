/**
 * Data model and repository interface. Firestore in the app (lib/db/firestore.ts),
 * in memory for tests (lib/db/memory.ts). Nothing else talks to the database.
 */
import type { BotAnswer } from "../bot";
import type { Role } from "../auth/policy";
import type { HandoffReason, Priority } from "../handoff";
import type { SearchHit } from "../search";

/** users/{uid} */
export interface UserRecord {
  uid: string;
  email: string;
  name?: string;
  photoURL?: string;
  /** Mirrors the allowlist (AGENT_EMAILS / CUSTOMER_EMAILS) at the user's last sign-in. */
  role: Role;
  createdAt: string;
  lastLoginAt: string;
}

/** chats/{id}: one customer question and the bot's full, verified answer. */
export interface ChatRecord {
  id: string;
  userId: string;
  at: string;
  handoffId?: string;
  result: BotAnswer;
}

/** handoffs/{H-0001}: a chat passed to a human agent. */
export interface HandoffRecord {
  id: string;
  /** Prevents duplicates, e.g. "batch:Q04" or "chat:<chatId>". */
  key?: string;
  source: "chat" | "batch";
  /** The customer who asked (empty for batch questions). Customers only ever see their own. */
  customerId?: string;
  customerEmail?: string;
  chatId?: string;
  createdAt: string;
  question: string;
  priority: Priority;
  reasons: HandoffReason[];
  bot: {
    status: BotAnswer["status"];
    answer: string;
    fallback: boolean;
    citations: BotAnswer["citations"];
    calculation: string;
    rejected: string[][];
    preFlags: BotAnswer["checks"]["preFlags"];
    model: string;
  };
  /** Articles that may help the agent (keyword search, excluding the ones the bot cited). */
  related: SearchHit[];
  state: "open" | "resolved";
  agentReply?: string;
  agentArticles?: string[];
  resolvedAt?: string;
  resolvedBy?: { uid: string; email: string };
}

export interface Repo {
  getUser(uid: string): Promise<UserRecord | null>;
  findUserByEmail(email: string): Promise<UserRecord | null>;
  saveUser(user: UserRecord): Promise<void>;

  addChat(chat: Omit<ChatRecord, "id">): Promise<ChatRecord>;
  getChat(id: string): Promise<ChatRecord | null>;
  setChatHandoff(chatId: string, handoffId: string): Promise<void>;
  listChats(limit?: number): Promise<ChatRecord[]>;

  /** Next readable ID (H-0001, H-0002, …), allocated atomically. */
  nextHandoffId(): Promise<string>;
  insertHandoff(h: HandoffRecord): Promise<void>;
  getHandoff(id: string): Promise<HandoffRecord | null>;
  findHandoffByKey(key: string): Promise<HandoffRecord | null>;
  listHandoffs(): Promise<HandoffRecord[]>;
  listHandoffsByCustomer(uid: string): Promise<HandoffRecord[]>;
  updateHandoff(id: string, patch: Partial<HandoffRecord>): Promise<void>;

  getCachedAnswer(key: string): Promise<BotAnswer | null>;
  setCachedAnswer(key: string, answer: BotAnswer): Promise<void>;
}
