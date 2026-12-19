import { FirestoreRepo } from "./firestore";
import type { Repo } from "./types";

export type { Repo, UserRecord, ChatRecord, HandoffRecord } from "./types";

let repo: Repo | undefined;

/** The app's database (Firestore). Throws FirebaseNotConfiguredError if Firebase env vars are missing. */
export function getRepo(): Repo {
  return (repo ??= new FirestoreRepo());
}
