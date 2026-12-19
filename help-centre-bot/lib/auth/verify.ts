/** Verifies a session cookie value. No Next.js request APIs here, so proxy.ts can use it too. */
import { adminAuth } from "../firebase/admin";
import { isAdminConfigured } from "../firebase/config";
import { isRole, roleForEmail, type Role } from "./policy";

export const SESSION_COOKIE = "__session"; // the cookie name Firebase Hosting / App Hosting forwards
export const SESSION_MAX_AGE_SEC = 5 * 24 * 60 * 60; // 5 days

export interface SessionUser {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
  role: Role;
}

/**
 * @param checkRevoked true on every page/API/action (also catches sessions revoked in Firebase);
 *                     false in proxy.ts (fast, optimistic). Both re-check the email allowlist.
 */
export async function verifySessionValue(value: string | undefined, checkRevoked: boolean): Promise<SessionUser | null> {
  if (!value || !isAdminConfigured()) return null;
  try {
    const d = await adminAuth().verifySessionCookie(value, checkRevoked);
    if (!isRole(d.role) || !d.email) return null;
    // The allowlist is re-checked on every request: a removed or changed email loses access immediately.
    if (roleForEmail(d.email) !== d.role) return null;
    return { uid: d.uid, email: d.email, name: d.name as string | undefined, picture: d.picture, role: d.role };
  } catch {
    return null;
  }
}
