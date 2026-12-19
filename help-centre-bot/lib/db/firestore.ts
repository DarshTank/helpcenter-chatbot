/**
 * Firestore implementation of the repository (Admin SDK, server-side only).
 *
 * Collections: users, chats, handoffs, answerCache, counters.
 * All queries use single-field filters or none, so Firestore's automatic
 * indexes are enough: no composite indexes to deploy.
 */
import type { Firestore } from "firebase-admin/firestore";
import { firestore } from "../firebase/admin";
import type { BotAnswer } from "../bot";
import type { ChatRecord, HandoffRecord, Repo, UserRecord } from "./types";

const byNewest = <T extends { createdAt?: string; at?: string }>(a: T, b: T) =>
  (b.createdAt ?? b.at ?? "").localeCompare(a.createdAt ?? a.at ?? "");

export class FirestoreRepo implements Repo {
  constructor(private readonly db: Firestore = firestore()) {}

  private users = () => this.db.collection("users");
  private chats = () => this.db.collection("chats");
  private handoffs = () => this.db.collection("handoffs");
  private cache = () => this.db.collection("answerCache");

  async getUser(uid: string) {
    const s = await this.users().doc(uid).get();
    return s.exists ? (s.data() as UserRecord) : null;
  }
  async findUserByEmail(email: string) {
    const q = await this.users().where("email", "==", email.toLowerCase()).limit(1).get();
    return q.empty ? null : (q.docs[0].data() as UserRecord);
  }
  async saveUser(user: UserRecord) {
    await this.users().doc(user.uid).set({ ...user, email: user.email.toLowerCase() });
  }

  async addChat(chat: Omit<ChatRecord, "id">) {
    const ref = this.chats().doc();
    const record: ChatRecord = { ...chat, id: ref.id };
    await ref.set(record);
    return record;
  }
  async getChat(id: string) {
    const s = await this.chats().doc(id).get();
    return s.exists ? (s.data() as ChatRecord) : null;
  }
  async setChatHandoff(chatId: string, handoffId: string) {
    await this.chats().doc(chatId).update({ handoffId });
  }
  async listChats(limit = 1000) {
    const q = await this.chats().orderBy("at", "desc").limit(limit).get();
    return q.docs.map((d) => d.data() as ChatRecord);
  }

  async nextHandoffId() {
    const ref = this.db.collection("counters").doc("handoffs");
    const n = await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      const next = ((snap.data()?.value as number | undefined) ?? 0) + 1;
      tx.set(ref, { value: next });
      return next;
    });
    return `H-${String(n).padStart(4, "0")}`;
  }
  async insertHandoff(h: HandoffRecord) {
    await this.handoffs().doc(h.id).create(h); // fails if the ID already exists
  }
  async getHandoff(id: string) {
    const s = await this.handoffs().doc(id).get();
    return s.exists ? (s.data() as HandoffRecord) : null;
  }
  async findHandoffByKey(key: string) {
    const q = await this.handoffs().where("key", "==", key).limit(1).get();
    return q.empty ? null : (q.docs[0].data() as HandoffRecord);
  }
  async listHandoffs() {
    const q = await this.handoffs().orderBy("createdAt", "desc").limit(500).get();
    return q.docs.map((d) => d.data() as HandoffRecord);
  }
  async listHandoffsByCustomer(uid: string) {
    const q = await this.handoffs().where("customerId", "==", uid).get();
    return q.docs.map((d) => d.data() as HandoffRecord).sort(byNewest);
  }
  async updateHandoff(id: string, patch: Partial<HandoffRecord>) {
    await this.handoffs().doc(id).update(patch);
  }

  async getCachedAnswer(key: string) {
    const s = await this.cache().doc(key).get();
    return s.exists ? (s.data()!.answer as BotAnswer) : null;
  }
  async setCachedAnswer(key: string, answer: BotAnswer) {
    await this.cache().doc(key).set({ answer, at: new Date().toISOString() });
  }
}
