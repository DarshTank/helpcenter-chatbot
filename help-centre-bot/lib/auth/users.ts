/** Users. Firestore `users/{uid}` keeps a record of everyone who signed in and their role. */
import type { Repo, UserRecord } from "../db/types";
import { roleForEmail, type Role } from "./policy";

export interface SignInIdentity {
  uid: string;
  email: string;
  name?: string;
  picture?: string;
}

/**
 * Called at every sign-in. Returns null (and saves nothing) when the email is not on the allowlist.
 * The role always comes from the allowlist, so the database can never grant more than the config allows.
 */
export async function upsertUserOnLogin(
  repo: Repo,
  id: SignInIdentity,
  env?: { agents?: string; customers?: string },
): Promise<UserRecord | null> {
  const role: Role | null = roleForEmail(id.email, env);
  if (!role) return null;
  const now = new Date().toISOString();
  const existing = await repo.getUser(id.uid);
  const user: UserRecord = {
    uid: id.uid,
    email: id.email.toLowerCase(),
    name: id.name ?? existing?.name,
    photoURL: id.picture ?? existing?.photoURL,
    role,
    createdAt: existing?.createdAt ?? now,
    lastLoginAt: now,
  };
  await repo.saveUser(user);
  return user;
}
