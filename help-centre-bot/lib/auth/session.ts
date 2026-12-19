/** Session helpers for pages, API routes and server actions (the real, authoritative checks). */
import { cache } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { NextResponse } from "next/server";
import { HOME, type Role } from "./policy";
import { SESSION_COOKIE, verifySessionValue, type SessionUser } from "./verify";

export type { SessionUser };

/** The signed-in user, verified with Firebase (including revocation). Cached per request. */
export const getSessionUser = cache(async (): Promise<SessionUser | null> => {
  const jar = await cookies();
  return verifySessionValue(jar.get(SESSION_COOKIE)?.value, true);
});

/** For pages: the user if they have the role, otherwise redirect (login, or their own home). */
export async function requirePageRole(role: Role): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user) redirect("/login");
  if (user.role !== role) redirect(HOME[user.role]);
  return user;
}

/** For API routes: the user, or a 401/403 response to return. */
export async function requireApiRole(role: Role): Promise<{ user: SessionUser; error?: never } | { user?: never; error: NextResponse }> {
  const user = await getSessionUser();
  if (!user) return { error: NextResponse.json({ error: "Please sign in." }, { status: 401 }) };
  if (user.role !== role) return { error: NextResponse.json({ error: "You do not have access to this." }, { status: 403 }) };
  return { user };
}

/** For server actions: the user or an exception (actions are POSTs that bypass page rendering). */
export async function requireActionRole(role: Role): Promise<SessionUser> {
  const user = await getSessionUser();
  if (!user || user.role !== role) throw new Error("Forbidden");
  return user;
}
