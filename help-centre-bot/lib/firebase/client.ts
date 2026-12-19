"use client";

/** Firebase in the browser: used only for "Sign in with Google". */
import { getApps, initializeApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, type Auth } from "firebase/auth";
import { authEmulatorHost, publicFirebaseConfig } from "./config";

let auth: Auth | undefined;

export function clientAuth(): Auth {
  if (auth) return auth;
  const app: FirebaseApp = getApps()[0] ?? initializeApp(publicFirebaseConfig);
  auth = getAuth(app);
  if (authEmulatorHost) connectAuthEmulator(auth, `http://${authEmulatorHost}`, { disableWarnings: true });
  return auth;
}
