"use client";

import { useState } from "react";
import type { Role } from "@/lib/auth/policy";

export function UserMenu({ email, name, role }: { email: string; name?: string; role: Role }) {
  const [busy, setBusy] = useState(false);
  async function signOut() {
    setBusy(true);
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.assign("/login");
  }
  return (
    <div className="user-menu">
      <span className={`role-badge ${role}`}>{role}</span>
      <span className="user-name" title={email}>
        {name || email}
      </span>
      <button className="link-btn" onClick={signOut} disabled={busy}>
        Sign out
      </button>
    </div>
  );
}
