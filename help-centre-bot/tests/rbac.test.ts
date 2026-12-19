/** Role-based access control: route policy, role assignment and data ownership (in-memory database). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { accessFor, decide, roleForEmail } from "../lib/auth/policy";
import { upsertUserOnLogin } from "../lib/auth/users";
import { MemoryRepo } from "../lib/db/memory";
import { createHandoff, customerView, requestHuman, resolveHandoff } from "../lib/handoffs";
import { preCheck } from "../lib/guardrails";
import type { BotAnswer } from "../lib/bot";

const answer = (question: string, status: BotAnswer["status"] = "answered"): BotAnswer => ({
  question,
  status,
  answer: "test answer",
  article_ids: [],
  citations: [],
  calculation: "",
  fallback: false,
  checks: { preFlags: preCheck(question), attempts: 1, rejected: [["internal checker note"]] },
  provider: "groq",
  model: "fake",
  latencyMs: 1,
  tokens: { input: 0, output: 0 },
});

test("customers and agents can never open each other's pages or APIs", () => {
  const customerOnly = ["/", "/requests", "/api/ask", "/api/handoffs"];
  const agentOnly = ["/agent", "/agent?id=H-0001".split("?")[0], "/insights", "/results", "/articles"];
  for (const p of customerOnly) {
    assert.deepEqual(decide(p, "customer"), { kind: "allow" }, p);
    assert.notEqual(decide(p, "agent").kind, "allow", `agent must not open ${p}`);
  }
  for (const p of agentOnly) {
    assert.deepEqual(decide(p, "agent"), { kind: "allow" }, p);
    assert.notEqual(decide(p, "customer").kind, "allow", `customer must not open ${p}`);
  }
  // Wrong role: pages redirect home, APIs answer 403.
  assert.deepEqual(decide("/agent", "customer"), { kind: "redirect", to: "/" });
  assert.deepEqual(decide("/", "agent"), { kind: "redirect", to: "/agent" });
  assert.deepEqual(decide("/api/ask", "agent"), { kind: "forbidden" });
});

test("signed-out users only reach the login page and auth API", () => {
  assert.deepEqual(decide("/login", null), { kind: "allow" });
  assert.deepEqual(decide("/api/auth/session", null), { kind: "allow" });
  for (const p of ["/", "/requests", "/agent", "/insights", "/api/ask"]) assert.deepEqual(decide(p, null), { kind: "login" }, p);
});

test("unknown paths are denied by default, and prefixes do not leak", () => {
  assert.deepEqual(accessFor("/admin"), []);
  assert.deepEqual(accessFor("/agentx"), []); // "/agent" must not match "/agentx"
  assert.equal(decide("/admin", "agent").kind, "redirect");
});

test("only allowlisted emails get a role; everyone else is refused", async () => {
  const env = { agents: "darshtank05@gmail.com", customers: "darshtank.work@gmail.com" };
  assert.equal(roleForEmail("darshtank05@gmail.com", env), "agent");
  assert.equal(roleForEmail("DarshTank05@Gmail.com", env), "agent"); // case-insensitive
  assert.equal(roleForEmail("darshtank.work@gmail.com", env), "customer");
  assert.equal(roleForEmail("stranger@gmail.com", env), null);
  assert.equal(roleForEmail(undefined, env), null);
  // Agent list wins if an email is on both lists.
  assert.equal(roleForEmail("x@y.com", { agents: "x@y.com", customers: "x@y.com" }), "agent");
  // Empty CUSTOMER_EMAILS = open sign-up for customers (agents still need the list).
  assert.equal(roleForEmail("anyone@gmail.com", { agents: "boss@gmail.com", customers: "" }), "customer");

  const repo = new MemoryRepo();
  assert.equal(await upsertUserOnLogin(repo, { uid: "s1", email: "stranger@gmail.com" }, env), null);
  assert.equal(repo.users.size, 0, "refused users are not stored");
  const agent = await upsertUserOnLogin(repo, { uid: "a1", email: "darshtank05@gmail.com" }, env);
  assert.equal(agent?.role, "agent");
  // Removed from the list -> refused at the next sign-in.
  assert.equal(await upsertUserOnLogin(repo, { uid: "a1", email: "darshtank05@gmail.com" }, { agents: "", customers: "darshtank.work@gmail.com" }), null);
});

test("a customer can only ask for a person on their own chat", async () => {
  const repo = new MemoryRepo();
  const alice = { uid: "alice", email: "alice@gmail.com" };
  const bob = { uid: "bob", email: "bob@gmail.com" };
  const chat = await repo.addChat({ userId: alice.uid, at: new Date().toISOString(), result: answer("How much is the 300 Mbps plan?") });

  const byBob = await requestHuman(repo, chat.id, bob);
  assert.deepEqual(byBob, { ok: false, status: 404, error: "Chat not found." });

  const byAlice = await requestHuman(repo, chat.id, alice);
  assert.ok(byAlice.ok);
  assert.equal(byAlice.handoff.customerId, "alice");
  assert.deepEqual(byAlice.handoff.reasons.map((r) => r.code), ["customer_requested"]);

  // Asking twice does not create a second handoff.
  const again = await requestHuman(repo, chat.id, alice);
  assert.ok(again.ok && again.handoff.id === byAlice.handoff.id);
  assert.equal((await repo.listHandoffs()).length, 1);
});

test("customers only see their own requests, without internal notes", async () => {
  const repo = new MemoryRepo();
  const alice = { uid: "alice", email: "alice@gmail.com" };
  const bob = { uid: "bob", email: "bob@gmail.com" };
  for (const [who, q] of [[alice, "Do you support IPv6?"], [bob, "Do you have mobile SIM plans?"]] as const) {
    const chat = await repo.addChat({ userId: who.uid, at: new Date().toISOString(), result: answer(q, "not_covered") });
    await createHandoff(repo, chat.result, { source: "chat", key: `chat:${chat.id}`, customer: who, chatId: chat.id });
  }
  const mine = await repo.listHandoffsByCustomer("alice");
  assert.deepEqual(mine.map((h) => h.question), ["Do you support IPv6?"]);
  const view = customerView(mine[0]);
  assert.ok(!("bot" in view) && !("reasons" in view) && !("related" in view));
  assert.ok(!JSON.stringify(view).includes("internal checker note"));
});

test("resolving records which agent replied", async () => {
  const repo = new MemoryRepo();
  const h = await createHandoff(repo, answer("Do you support IPv6?", "not_covered"), { source: "batch", key: "batch:Q02" });
  await resolveHandoff(repo, h!.id, { uid: "a1", email: "agent@gmail.com" }, "  Not yet, it is planned.  ", ["A39", "NOPE"]);
  const done = await repo.getHandoff(h!.id);
  assert.equal(done?.state, "resolved");
  assert.equal(done?.agentReply, "Not yet, it is planned.");
  assert.deepEqual(done?.agentArticles, ["A39"]); // unknown article IDs are dropped
  assert.equal(done?.resolvedBy?.email, "agent@gmail.com");
  assert.equal(await resolveHandoff(repo, h!.id, { uid: "a1", email: "a@x" }, "   ", []), null); // empty reply refused
});

test("batch handoffs are created once per question", async () => {
  const repo = new MemoryRepo();
  const a = answer("Who is the CEO of Hearth Fibre?", "not_covered");
  const first = await createHandoff(repo, a, { source: "batch", key: "batch:Q04" });
  const second = await createHandoff(repo, a, { source: "batch", key: "batch:Q04" });
  assert.equal(first?.id, second?.id);
  assert.equal((await repo.listHandoffs()).length, 1);
});
