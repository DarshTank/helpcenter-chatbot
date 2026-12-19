import { NextResponse } from "next/server";
import { adminAuth } from "@/lib/firebase/admin";
import { isAdminConfigured } from "@/lib/firebase/config";
import { getRepo } from "@/lib/db";
import { upsertUserOnLogin } from "@/lib/auth/users";
import { HOME } from "@/lib/auth/policy";
import { SESSION_COOKIE, SESSION_MAX_AGE_SEC } from "@/lib/auth/verify";

export const runtime = "nodejs";

/**
 * Exchange a fresh Firebase ID token (from "Sign in with Google") for an httpOnly session cookie.
 * 1. verify the ID token (and that it is not revoked), and that the sign-in happened in the last 5 minutes
 * 2. check the email allowlist (AGENT_EMAILS / CUSTOMER_EMAILS); anyone else is refused, and create/update users/{uid}
 * 3. if the token's role claim is missing or stale, set it and ask the browser to refresh the token
 * 4. otherwise mint the session cookie, which then carries the role
 */
export async function POST(req: Request) {
  if (!isAdminConfigured()) return NextResponse.json({ error: "Sign-in is not configured on this server." }, { status: 503 });

  // CSRF: only accept same-origin requests.
  const origin = req.headers.get("origin");
  if (origin && origin !== new URL(req.url).origin) return NextResponse.json({ error: "Bad origin." }, { status: 403 });

  let idToken = "";
  try {
    idToken = String((await req.json())?.idToken ?? "");
  } catch {
    /* fall through */
  }
  if (!idToken) return NextResponse.json({ error: "Missing token." }, { status: 400 });

  try {
    const auth = adminAuth();
    const decoded = await auth.verifyIdToken(idToken, true);
    if (Date.now() / 1000 - decoded.auth_time > 5 * 60) {
      return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
    }
    if (!decoded.email || decoded.email_verified === false) {
      return NextResponse.json({ error: "Your Google account needs a verified email address." }, { status: 403 });
    }

    const user = await upsertUserOnLogin(getRepo(), {
      uid: decoded.uid,
      email: decoded.email,
      name: decoded.name as string | undefined,
      picture: decoded.picture,
    });

    if (!user) {
      return NextResponse.json(
        { error: `${decoded.email} does not have access to this app. Ask the administrator to add it.` },
        { status: 403 },
      );
    }

    if (decoded.role !== user.role) {
      await auth.setCustomUserClaims(decoded.uid, { role: user.role });
      return NextResponse.json({ refresh: true }); // browser calls getIdToken(true) and posts again
    }

    const cookie = await auth.createSessionCookie(idToken, { expiresIn: SESSION_MAX_AGE_SEC * 1000 });
    const res = NextResponse.json({ role: user.role, redirect: HOME[user.role] });
    res.cookies.set(SESSION_COOKIE, cookie, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
      maxAge: SESSION_MAX_AGE_SEC,
    });
    return res;
  } catch (err) {
    console.error("[auth/session]", err);
    return NextResponse.json({ error: "Sign-in failed. Please try again." }, { status: 401 });
  }
}
