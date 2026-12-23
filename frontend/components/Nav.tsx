"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  ["/games", "Historial"],
  ["/tournaments", "Torneos"],
  ["/stats", "Modelos"],
] as const;

export default function Nav() {
  const path = usePathname();
  return (
    <header className="nav">
      <Link className="wordmark" href="/">AI Chess</Link>
      <nav aria-label="Principal">
        {LINKS.map(([href, label]) => (
          <Link key={href} href={href} aria-current={path === href ? "page" : path.startsWith(`${href}/`) || undefined}>{label}</Link>
        ))}
      </nav>
    </header>
  );
}
