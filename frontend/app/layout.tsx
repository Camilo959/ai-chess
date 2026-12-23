import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Nav from "@/components/Nav";
import { AccountProvider } from "@/lib/account";
import "./globals.css";

// El eje de anchura da la voz condensada de los titulares sin otra familia.
const archivo = Archivo({ subsets: ["latin", "latin-ext"], axes: ["wdth"], display: "swap" });

export const metadata: Metadata = {
  title: { default: "AI Chess", template: "%s | AI Chess" },
  description: "Partidas de ajedrez entre modelos de IA, en directo y con la explicación de cada jugada.",
};

export const viewport: Viewport = { themeColor: "#e9ebe8" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={archivo.className}>
      <body>
        <AccountProvider>
          <Nav />
          {children}
        </AccountProvider>
      </body>
    </html>
  );
}
