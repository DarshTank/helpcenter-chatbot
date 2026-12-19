import type { Metadata } from "next";
import { Fraunces, Instrument_Sans, JetBrains_Mono } from "next/font/google";
import { Nav } from "@/components/Nav";
import { UserMenu } from "@/components/UserMenu";
import { getSessionUser } from "@/lib/auth/session";
import { getRepo } from "@/lib/db";
import "./globals.css";

// Fraunces: a warm, slightly old-style serif (the "hearth"). Instrument Sans: crisp and modern (the "fibre").
const display = Fraunces({ subsets: ["latin"], variable: "--font-display", axes: ["SOFT", "opsz"] });
const sans = Instrument_Sans({ subsets: ["latin"], variable: "--font-sans" });
const mono = JetBrains_Mono({ subsets: ["latin"], variable: "--font-mono", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "Hearth Fibre · Help",
  description: "Answers from the Hearth Fibre help centre, with the exact source for every claim.",
};

export const dynamic = "force-dynamic";

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const user = await getSessionUser();
  const openHandoffs =
    user?.role === "agent" ? (await getRepo().listHandoffs().catch(() => [])).filter((h) => h.state === "open").length : 0;

  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <body>
        <a className="skip" href="#main">
          Skip to content
        </a>
        <header className="masthead">
          <a href="/" className="wordmark" aria-label="Hearth Fibre help, home">
            <svg width="26" height="26" viewBox="0 0 32 32" aria-hidden="true">
              <path d="M16 3c2 5 8 8 8 15a8 8 0 0 1-16 0c0-4 2-6 4-8 0 3 1 5 3 5-1-5 0-9 1-12Z" fill="var(--ember)" />
              <path d="M2 27c5-3 9-3 14 0s9 3 14 0" stroke="var(--ink)" strokeWidth="1.6" fill="none" strokeLinecap="round" />
            </svg>
            <span>
              Hearth <em>Fibre</em>
            </span>
            <span className="wordmark-tag">{user?.role === "agent" ? "agent desk" : "help desk"}</span>
          </a>
          {user && (
            <div className="masthead-right">
              <Nav role={user.role} openHandoffs={openHandoffs} />
              <UserMenu email={user.email} name={user.name} role={user.role} />
            </div>
          )}
        </header>
        <main id="main">{children}</main>
      </body>
    </html>
  );
}
