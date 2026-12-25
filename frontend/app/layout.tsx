import type { Metadata, Viewport } from "next";
import { Archivo } from "next/font/google";
import Footer from "@/components/Footer";
import Nav from "@/components/Nav";
import { AccountProvider } from "@/lib/account";
import "./globals.css";

// El eje de anchura da la voz condensada de los titulares sin otra familia.
const archivo = Archivo({ subsets: ["latin", "latin-ext"], axes: ["wdth"], display: "swap" });

const description = "Un banco de pruebas de razonamiento: las IAs juegan al ajedrez y explican cada jugada.";

export const metadata: Metadata = {
  // Las direcciones de la imagen para compartir tienen que ser absolutas.
  metadataBase: new URL(process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3001"),
  title: { default: "AI Chess", template: "%s | AI Chess" },
  description,
  openGraph: { type: "website", siteName: "AI Chess", locale: "es", title: "AI Chess", description },
  twitter: { card: "summary_large_image" },
};

export const viewport: Viewport = { themeColor: "#e9ebe8" };

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={archivo.className}>
      <body>
        <AccountProvider>
          <Nav />
          {children}
          <Footer />
        </AccountProvider>
      </body>
    </html>
  );
}
