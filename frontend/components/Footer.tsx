import Link from "next/link";

export default function Footer() {
  return (
    <footer className="footer">
      <nav aria-label="Legal">
        <Link href="/privacy">Privacidad</Link>
        <Link href="/terms">Condiciones de uso</Link>
      </nav>
    </footer>
  );
}
