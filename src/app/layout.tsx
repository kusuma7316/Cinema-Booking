import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import { Suspense } from "react";

import { AccountNav } from "./account-nav";
import "./globals.css";

const sans = Geist({ subsets: ["latin"], variable: "--font-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--font-mono" });

export const metadata: Metadata = {
  title: { default: "Cinema Booking", template: "%s · Cinema Booking" },
  description: "Book cinema and theatre seats at The Regent.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en-GB" className={`${sans.variable} ${mono.variable}`}>
      <body>
        <header className="site-header">
          <div className="container">
            <Link href="/productions" className="site-brand" aria-label="Cinema Booking, what's on">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                <path d="M5 11V8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v3" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                <path d="M3 13a2 2 0 0 1 4 0v2h10v-2a2 2 0 0 1 4 0v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" fill="currentColor" />
              </svg>
              <span className="site-brand-name">Cinema Booking</span>
            </Link>
            <nav className="site-nav" aria-label="Main">
              <Link href="/productions">What&apos;s on</Link>
              {/* Reads the session cookie, so it streams in behind its own boundary. */}
              <Suspense fallback={null}>
                <AccountNav />
              </Suspense>
            </nav>
          </div>
        </header>
        {children}
      </body>
    </html>
  );
}
