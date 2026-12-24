"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAccount } from "@/lib/account";
import { loginAvailable } from "@/lib/auth";
import Mark from "./Mark";

const LINKS = [
  ["/games", "Historial"],
  ["/tournaments", "Torneos"],
  ["/stats", "Clasificación"],
] as const;

export default function Nav() {
  const path = usePathname();
  const { userId, error, signIn } = useAccount();
  const link = (href: string, label: string) => (
    <Link key={href} href={href} aria-current={path === href ? "page" : path.startsWith(`${href}/`) || undefined}>{label}</Link>
  );
  return (
    <>
      <header className="nav">
        <Link className="wordmark" href="/"><Mark />AI Chess</Link>
        <nav aria-label="Principal">
          {LINKS.map(([href, label]) => link(href, label))}
          {userId && link("/account", "Cuenta")}
          {userId === null && loginAvailable && <button type="button" className="plain" onClick={signIn}>Entrar</button>}
        </nav>
      </header>
      {error && <p className="error nav-error" role="alert">{error}</p>}
    </>
  );
}
