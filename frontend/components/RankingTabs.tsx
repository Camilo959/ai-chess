"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

/** Las dos clasificaciones: la de los modelos y la de las personas con su IA. */
export default function RankingTabs() {
  const path = usePathname();
  return (
    <nav className="tabs" aria-label="Clasificaciones">
      {[["/stats", "Modelos"], ["/stats/players", "Personas"]].map(([href, label]) => (
        <Link key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</Link>
      ))}
    </nav>
  );
}
