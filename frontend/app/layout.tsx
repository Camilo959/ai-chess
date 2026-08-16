import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "AI Chess",
  description: "Ajedrez arbitrado por el backend — juega desde el navegador",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es">
      <body>
        <nav className="nav">
          <Link href="/">AI Chess</Link>
          <Link href="/games">Historial</Link>
          <Link href="/stats">Estadísticas</Link>
        </nav>
        {children}
      </body>
    </html>
  );
}
