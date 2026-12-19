import type { Metadata } from "next";
import type { ReactNode } from "react";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Evidence Maker",
  description: "Tamper-evident witness",
  manifest: "/manifest.webmanifest",
  icons: { icon: "/icon.svg" },
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <header className="app-header">
          <nav className="app-nav" aria-label="Primary navigation">
            <Link className="brand" href="/">Evidence Maker</Link>
            <div className="nav-links">
              <Link href="/">Record</Link>
              <Link href="/library">Library</Link>
              <Link href="/verify">Verify</Link>
            </div>
          </nav>
        </header>
        <div className="app-shell">{children}</div>
      </body>
    </html>
  );
}
