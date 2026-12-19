/** In-memory repository with the same behaviour as Firestore. Used by the tests. */
import type { BotAnswer } from "../bot";
import type { ChatRecord, HandoffRecord, Repo, UserRecord } from "./types";

const clone = <T>(x: T): T => structuredClone(x);

export class MemoryRepo implements Repo {
  users = new Map<string, UserRecord>();
  chats = new Map<string, ChatRecord>();
  handoffs = new Map<string, HandoffRecord>();
  cache = new Map<string, BotAnswer>();
  private counter = 0;
  private chatSeq = 0;

  async getUser(uid: string) {
    const u = this.users.get(uid);
    return u ? clone(u) : null;
  }
  async findUserByEmail(email: string) {
    return clone([...this.users.values()].find((u) => u.email === email.toLowerCase()) ?? null);
  }
  async saveUser(user: UserRecord) {
    this.users.set(user.uid, clone({ ...user, email: user.email.toLowerCase() }));
  }

  async addChat(chat: Omit<ChatRecord, "id">) {
    const record = { ...clone(chat), id: `chat-${++this.chatSeq}` };
    this.chats.set(record.id, record);
    return clone(record);
  }
  async getChat(id: string) {
    const c = this.chats.get(id);
    return c ? clone(c) : null;
  }
  async setChatHandoff(chatId: string, handoffId: string) {
    const c = this.chats.get(chatId);
    if (c) c.handoffId = handoffId;
  }
  async listChats(limit = 1000) {
    return [...this.chats.values()].sort((a, b) => b.at.localeCompare(a.at)).slice(0, limit).map(clone);
  }

  async nextHandoffId() {
    return `H-${String(++this.counter).padStart(4, "0")}`;
  }
  async insertHandoff(h: HandoffRecord) {
    if (this.handoffs.has(h.id)) throw new Error(`handoff ${h.id} exists`);
    this.handoffs.set(h.id, clone(h));
  }
  async getHandoff(id: string) {
    const h = this.handoffs.get(id);
    return h ? clone(h) : null;
  }
  async findHandoffByKey(key: string) {
    return clone([...this.handoffs.values()].find((h) => h.key === key) ?? null);
  }
  async listHandoffs() {
    return [...this.handoffs.values()].sort((a, b) => b.createdAt.localeCompare(a.createdAt)).map(clone);
  }
  async listHandoffsByCustomer(uid: string) {
    return (await this.listHandoffs()).filter((h) => h.customerId === uid);
  }
  async updateHandoff(id: string, patch: Partial<HandoffRecord>) {
    const h = this.handoffs.get(id);
    if (!h) throw new Error(`handoff ${id} not found`);
    Object.assign(h, clone(patch));
  }

  async getCachedAnswer(key: string) {
    const a = this.cache.get(key);
    return a ? clone(a) : null;
  }
  async setCachedAnswer(key: string, answer: BotAnswer) {
    this.cache.set(key, clone(answer));
  }
}
