/**
 * First line of access control (optimistic): runs before every page and API request.
 * Reads the role from the signed session cookie and sends people where they belong:
 *   - not signed in            -> /login (pages) or 401 (APIs)
 *   - signed in, wrong role    -> their own home page (pages) or 403 (APIs)
 * Every page, API route and server action checks again on the server (lib/auth/session.ts),
 * with revocation, so this is never the only check.
 */
import { NextResponse, type NextRequest } from "next/server";
import { decide, HOME } from "@/lib/auth/policy";
import { SESSION_COOKIE, verifySessionValue } from "@/lib/auth/verify";

export async function proxy(req: NextRequest) {
  const { pathname, search } = req.nextUrl;
  const user = await verifySessionValue(req.cookies.get(SESSION_COOKIE)?.value, false);

  // Already signed in: skip the login page.
  if (pathname === "/login" && user) return NextResponse.redirect(new URL(HOME[user.role], req.url));

  const d = decide(pathname, user?.role ?? null);
  switch (d.kind) {
    case "allow":
      return NextResponse.next();
    case "login":
      if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Please sign in." }, { status: 401 });
      return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(pathname + search)}`, req.url));
    case "forbidden":
      return NextResponse.json({ error: "You do not have access to this." }, { status: 403 });
    case "redirect":
      return NextResponse.redirect(new URL(d.to, req.url));
  }
}

export const config = {
  // Everything except Next.js internals and static files.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|css|js|txt|woff2?)$).*)"],
};
