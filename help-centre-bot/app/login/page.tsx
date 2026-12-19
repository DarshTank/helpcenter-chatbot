"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { GoogleAuthProvider, inMemoryPersistence, setPersistence, signInWithPopup, signOut } from "firebase/auth";
import { clientAuth } from "@/lib/firebase/client";
import { isClientConfigured } from "@/lib/firebase/config";
import { decide, isRole } from "@/lib/auth/policy";

async function createSession(idToken: string) {
  const res = await fetch("/api/auth/session", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ idToken }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Sign-in failed.");
  return data as { refresh?: boolean; role?: string; redirect?: string };
}

function LoginForm() {
  const params = useSearchParams();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const configured = isClientConfigured();

  async function signIn() {
    setBusy(true);
    setError("");
    try {
      const auth = clientAuth();
      // The browser keeps no Firebase login of its own: the server's httpOnly cookie is the session.
      await setPersistence(auth, inMemoryPersistence);
      const cred = await signInWithPopup(auth, new GoogleAuthProvider());
      let session = await createSession(await cred.user.getIdToken());
      if (session.refresh) session = await createSession(await cred.user.getIdToken(true)); // role claim was just set
      await signOut(auth);

      // Go back to the page the user wanted, but only if their role may open it.
      const next = params.get("next");
      const safeNext =
        next && next.startsWith("/") && !next.startsWith("//") && isRole(session.role) && decide(next.split("?")[0], session.role).kind === "allow"
          ? next
          : null;
      window.location.assign(safeNext ?? session.redirect ?? "/");
    } catch (err) {
      const msg = (err as { code?: string; message?: string }).code === "auth/popup-closed-by-user" ? "" : (err as Error).message;
      setError(msg);
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <div className="login-card">
        <p className="eyebrow">Hearth Fibre help desk</p>
        <h1>Sign in to get help</h1>
        <p className="lede">
          Customers can ask questions and see replies from our team. Support agents are taken straight to the agent inbox.
        </p>
        {configured ? (
          <button className="google-btn" onClick={signIn} disabled={busy}>
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
              <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
              <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
              <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
              <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
            </svg>
            {busy ? "Signing in…" : "Continue with Google"}
          </button>
        ) : (
          <p className="setup-note" role="alert">
            Sign-in is not set up yet. Add the <code>NEXT_PUBLIC_FIREBASE_*</code> values to the environment (see README &gt; Setup).
          </p>
        )}
        {error && (
          <p className="login-error" role="alert">
            {error}
          </p>
        )}
        <p className="fine">We only use your Google name and email address to identify you.</p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense>
      <LoginForm />
    </Suspense>
  );
}
