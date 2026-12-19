/**
 * Firebase Admin SDK: the only way the app talks to Firestore and verifies sessions.
 * Server-only. The browser never reads or writes Firestore directly (firestore.rules denies it).
 */
import { cert, getApps, initializeApp, type App } from "firebase-admin/app";
import { getAuth, type Auth } from "firebase-admin/auth";
import { getFirestore, type Firestore } from "firebase-admin/firestore";
import { isAdminConfigured } from "./config";

let app: App | undefined;
let db: Firestore | undefined;

export class FirebaseNotConfiguredError extends Error {
  constructor() {
    super(
      "Firebase is not configured. Set FIREBASE_PROJECT_ID, FIREBASE_CLIENT_EMAIL and FIREBASE_PRIVATE_KEY (see README > Setup), or run the local emulators.",
    );
  }
}

function adminApp(): App {
  if (app) return app;
  if (!isAdminConfigured()) throw new FirebaseNotConfiguredError();
  const projectId = process.env.FIREBASE_PROJECT_ID || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID!;
  app =
    getApps()[0] ??
    initializeApp(
      process.env.FIREBASE_CLIENT_EMAIL && process.env.FIREBASE_PRIVATE_KEY
        ? {
            projectId,
            credential: cert({
              projectId,
              clientEmail: process.env.FIREBASE_CLIENT_EMAIL,
              // Env vars store the key with literal "\n"; turn them back into newlines.
              privateKey: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n"),
            }),
          }
        : { projectId }, // emulator mode: no credentials needed
    );
  return app;
}

export function adminAuth(): Auth {
  return getAuth(adminApp());
}

// Kept on globalThis: hot reload or a second server bundle re-runs this module, but
// firebase-admin keeps one Firestore per app, and settings() may only be applied once.
const g = globalThis as typeof globalThis & { __hearthFirestore?: Firestore };

export function firestore(): Firestore {
  if (db) return db;
  if (g.__hearthFirestore) return (db = g.__hearthFirestore);
  db = getFirestore(adminApp());
  try {
    db.settings({ ignoreUndefinedProperties: true });
  } catch {
    // Already initialized by an earlier copy of this module (same settings): reuse it.
  }
  g.__hearthFirestore = db;
  return db;
}
