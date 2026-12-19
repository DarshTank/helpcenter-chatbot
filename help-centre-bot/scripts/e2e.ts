/**
 * End-to-end access-control test against a running app + the Firebase emulators.
 *
 *   npm run emulators            # terminal 1
 *   npm run dev:emulators        # terminal 2
 *   npm run e2e                  # terminal 3   (BASE_URL defaults to http://localhost:3000)
 *
 * Signs in a customer and an agent through the real Google sign-in flow (emulated),
 * then checks that each role can reach only its own pages and APIs.
 */
const BASE = process.env.BASE_URL ?? "http://localhost:3000";
const AUTH_EMU = "http://127.0.0.1:9099";
const API_KEY = "demo-key";

let failures = 0;
function check(name: string, ok: boolean, detail = "") {
  console.log(`${ok ? "  ok  " : "  FAIL"}  ${name}${ok ? "" : `  ${detail}`}`);
  if (!ok) failures++;
}

/** Emulated "Sign in with Google": returns an ID token and refresh token. */
async function googleSignIn(sub: string, email: string) {
  const res = await fetch(`${AUTH_EMU}/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=${API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      postBody: `id_token=${encodeURIComponent(JSON.stringify({ sub, email, email_verified: true, name: email.split("@")[0] }))}&providerId=google.com`,
      requestUri: "http://localhost",
      returnSecureToken: true,
    }),
  });
  if (!res.ok) throw new Error(`emulator sign-in failed: ${await res.text()}`);
  const d = await res.json();
  return { idToken: d.idToken as string, refreshToken: d.refreshToken as string };
}

async function refreshIdToken(refreshToken: string) {
  const res = await fetch(`${AUTH_EMU}/securetoken.googleapis.com/v1/token?key=${API_KEY}`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=refresh_token&refresh_token=${refreshToken}`,
  });
  return (await res.json()).id_token as string;
}

/** Same steps as the login page: post the token, refresh once if the role claim was just set, keep the cookie. */
async function login(sub: string, email: string) {
  const t = await googleSignIn(sub, email);
  const post = (idToken: string) =>
    fetch(`${BASE}/api/auth/session`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ idToken }) });
  let res = await post(t.idToken);
  let body = await res.json();
  if (body.refresh) {
    res = await post(await refreshIdToken(t.refreshToken));
    body = await res.json();
  }
  const cookie = res.ok ? (res.headers.get("set-cookie")?.split(";")[0] ?? "") : "";
  return { cookie, role: body.role as string, redirect: body.redirect as string };
}

async function get(path: string, cookie = "") {
  const res = await fetch(`${BASE}${path}`, { headers: cookie ? { cookie } : {}, redirect: "manual" });
  return { status: res.status, location: res.headers.get("location") ?? "" };
}
async function post(path: string, body: unknown, cookie = "") {
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
    body: JSON.stringify(body),
    redirect: "manual",
  });
  return { status: res.status, json: await res.json().catch(() => ({})) };
}
const path = (loc: string) => (loc ? new URL(loc, BASE).pathname : "");

async function main() {
  console.log(`E2E access control against ${BASE}\n`);

  console.log("Signed out");
  for (const p of ["/", "/requests", "/agent", "/insights", "/results", "/articles"]) {
    const r = await get(p);
    check(`${p} -> login`, r.status === 307 && path(r.location) === "/login", `${r.status} ${r.location}`);
  }
  check("POST /api/ask -> 401", (await post("/api/ask", { question: "hi" })).status === 401);
  check("/login is public", (await get("/login")).status === 200);
  check("forged cookie is rejected", (await get("/agent", "__session=forged.token.value")).status === 307);

  console.log("\nCustomer (signed in with Google)");
  const alice = await login("google-alice", "alice@example.com");
  check("role is customer, lands on /", alice.role === "customer" && alice.redirect === "/", JSON.stringify(alice));
  for (const p of ["/", "/requests"]) check(`${p} allowed`, (await get(p, alice.cookie)).status === 200);
  for (const p of ["/agent", "/insights", "/results", "/articles"]) {
    const r = await get(p, alice.cookie);
    check(`${p} blocked (redirect home)`, r.status === 307 && path(r.location) === "/", `${r.status} ${r.location}`);
  }

  const ask = await post("/api/ask", { question: "Do you support IPv6?" }, alice.cookie);
  check("customer can ask", ask.status === 200 && typeof ask.json.chatId === "string", JSON.stringify(ask.json).slice(0, 200));
  check("uncovered question creates a handoff", !!ask.json.handoff?.id, JSON.stringify(ask.json.handoff));

  const ask2 = await post("/api/ask", { question: "How much is the 300 Mbps plan?" }, alice.cookie);
  check("covered question answered without handoff", ask2.status === 200 && ask2.json.status === "answered" && !ask2.json.handoff);
  const human = await post("/api/handoffs", { chatId: ask2.json.chatId }, alice.cookie);
  check("customer can ask for a person on own chat", human.status === 200 && !!human.json.id, JSON.stringify(human.json));

  console.log("\nSecond customer");
  const bob = await login("google-bob", "bob@example.com");
  const steal = await post("/api/handoffs", { chatId: ask2.json.chatId }, bob.cookie);
  check("cannot hand off another customer's chat (404)", steal.status === 404, `${steal.status}`);

  console.log("\nAgent (email in AGENT_EMAILS)");
  const agent = await login("google-agent", "agent@example.com");
  check("role is agent, lands on /agent", agent.role === "agent" && agent.redirect === "/agent", JSON.stringify(agent));
  for (const p of ["/agent", "/insights", "/results", "/articles"]) check(`${p} allowed`, (await get(p, agent.cookie)).status === 200);
  for (const p of ["/", "/requests"]) {
    const r = await get(p, agent.cookie);
    check(`${p} blocked (redirect to /agent)`, r.status === 307 && path(r.location) === "/agent", `${r.status} ${r.location}`);
  }
  check("agent cannot call the chat API (403)", (await post("/api/ask", { question: "hi" }, agent.cookie)).status === 403);
  check("agent cannot request handoffs (403)", (await post("/api/handoffs", { chatId: "x" }, agent.cookie)).status === 403);

  console.log("\nSign-in protections");
  const stranger = await login("google-stranger", "stranger@example.com");
  check("email not on any allowlist is refused", !stranger.cookie && !stranger.role, JSON.stringify(stranger));
  const bad = await fetch(`${BASE}/api/auth/session`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://evil.example" },
    body: JSON.stringify({ idToken: "x" }),
  });
  check("cross-origin sign-in rejected (403)", bad.status === 403);
  check("garbage ID token rejected (401)", (await post("/api/auth/session", { idToken: "not-a-token" })).status === 401);
  const out = await fetch(`${BASE}/api/auth/logout`, { method: "POST", headers: { cookie: alice.cookie } });
  check("logout clears the cookie", /__session=;/.test(out.headers.get("set-cookie") ?? ""));

  console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll access-control checks passed.");
  process.exit(failures ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
