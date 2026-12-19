"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Role } from "@/lib/auth/policy";

const LINKS: Record<Role, { href: string; label: string }[]> = {
  customer: [
    { href: "/", label: "Ask" },
    { href: "/requests", label: "My requests" },
  ],
  agent: [
    { href: "/agent", label: "Agent inbox" },
    { href: "/insights", label: "Help-centre health" },
    { href: "/results", label: "Batch run" },
    { href: "/articles", label: "Articles" },
  ],
};

export function Nav({ role, openHandoffs }: { role: Role; openHandoffs: number }) {
  const path = usePathname();
  return (
    <nav className="nav" aria-label="Main">
      {LINKS[role].map((l) => {
        const active = l.href === "/" ? path === "/" : path.startsWith(l.href);
        return (
          <Link key={l.href} href={l.href} className={active ? "active" : undefined} aria-current={active ? "page" : undefined}>
            {l.label}
            {l.href === "/agent" && openHandoffs > 0 && (
              <span className="count" aria-label={`${openHandoffs} open`}>
                {openHandoffs}
              </span>
            )}
          </Link>
        );
      })}
    </nav>
  );
}
