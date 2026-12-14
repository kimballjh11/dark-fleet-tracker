"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [["/", "Map"], ["/vessels", "Vessels"], ["/methodology", "Methodology"], ["/status", "Status"], ["/about", "About"]] as const;

// Underlines the tab for the page you are on. A vessel page counts as part of Vessels.
export default function MainNav() {
  const path = usePathname() ?? "/";
  return <nav aria-label="Main">{LINKS.map(([href, label]) => {
    const current = path === href ? "page" : href === "/vessels" && path.startsWith("/vessel/") ? "true" : undefined;
    return <Link key={href} href={href} aria-current={current}>{label}</Link>;
  })}</nav>;
}
