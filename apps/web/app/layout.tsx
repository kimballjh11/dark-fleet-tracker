import type { Metadata, Viewport } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";
export const metadata: Metadata = { title: { default: "Dark Fleet Tracker", template: "%s | Dark Fleet Tracker" }, description: "Tankers on sanctions lists and unusual vessel activity, with sources and limits shown." };
export const viewport: Viewport = { themeColor: "#07090c" };
export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>
    <a className="skip" href="#main">Skip to content</a>
    <header className="top"><Link href="/" className="brand">DARK FLEET TRACKER</Link><nav aria-label="Main"><Link href="/vessels">Vessels</Link><Link href="/methodology">Methodology</Link><Link href="/status">Status</Link><Link href="/about">About</Link></nav></header>
    <main id="main">{children}</main>
  </body></html>;
}
