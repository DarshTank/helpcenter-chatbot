/**
 * Role-based access policy: the single source of truth for who may open what.
 * Pure (no I/O) so it is shared by proxy.ts, pages, API routes and the tests.
 */

export type Role = "customer" | "agent";
export const ROLES: Role[] = ["customer", "agent"];

/** Where each role lands after login, and where it is sent if it opens a page it may not see. */
export const HOME: Record<Role, string> = { customer: "/", agent: "/agent" };

type Rule = { prefix: string; exact?: boolean; access: "public" | Role[] };

// First match wins. Customers and agents never share a page or an API.
const RULES: Rule[] = [
  { prefix: "/login", access: "public" },
  { prefix: "/api/auth", access: "public" }, // session create / logout
  { prefix: "/api/health", access: "public" },

  // Customer area
  { prefix: "/", exact: true, access: ["customer"] },
  { prefix: "/requests", access: ["customer"] },
  { prefix: "/api/ask", access: ["customer"] },
  { prefix: "/api/handoffs", access: ["customer"] },

  // Agent area
  { prefix: "/agent", access: ["agent"] },
  { prefix: "/insights", access: ["agent"] },
  { prefix: "/results", access: ["agent"] },
  { prefix: "/articles", access: ["agent"] },
];

/** Who may access a path. Unknown paths are denied to everyone (secure by default). */
export function accessFor(pathname: string): "public" | Role[] {
  for (const r of RULES) {
    if (r.exact ? pathname === r.prefix : pathname === r.prefix || pathname.startsWith(r.prefix.endsWith("/") ? r.prefix : `${r.prefix}/`)) {
      return r.access;
    }
  }
  return [];
}

export type Decision =
  | { kind: "allow" }
  | { kind: "login" } // not signed in
  | { kind: "redirect"; to: string } // signed in, wrong role: send to own home
  | { kind: "forbidden" }; // signed in, wrong role, API call

export function decide(pathname: string, role: Role | null): Decision {
  const access = accessFor(pathname);
  if (access === "public") return { kind: "allow" };
  if (!role) return { kind: "login" };
  if (access.includes(role)) return { kind: "allow" };
  return pathname.startsWith("/api/") ? { kind: "forbidden" } : { kind: "redirect", to: HOME[role] };
}

export function isRole(x: unknown): x is Role {
  return x === "customer" || x === "agent";
}

function emailList(raw: string | undefined): string[] {
  return (raw ?? "")
    .split(/[,\s]+/)
    .map((e) => e.trim().toLowerCase())
    .filter(Boolean);
}

/**
 * The access allowlist. AGENT_EMAILS and CUSTOMER_EMAILS (comma separated) are the single
 * authority on who may use the app and as what. An email on neither list gets no role (null)
 * and cannot sign in. The check runs at sign-in AND on every request, so removing an email
 * from the list takes effect immediately, even for an existing session.
 * If CUSTOMER_EMAILS is left empty, any Google account may sign in as a customer.
 */
export function roleForEmail(
  email: string | undefined,
  env: { agents?: string; customers?: string } = { agents: process.env.AGENT_EMAILS, customers: process.env.CUSTOMER_EMAILS },
): Role | null {
  if (!email) return null;
  const e = email.toLowerCase();
  if (emailList(env.agents).includes(e)) return "agent";
  const customers = emailList(env.customers);
  if (customers.length === 0 || customers.includes(e)) return "customer";
  return null;
}
