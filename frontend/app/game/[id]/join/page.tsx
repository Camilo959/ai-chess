import type { Metadata } from "next";
import JoinView from "@/components/JoinView";

const title = "Te invitan a una partida de ajedrez";
const description = "Abre el enlace y juega. No necesitas cuenta.";

export const metadata: Metadata = {
  title,
  description,
  // openGraph sustituye entero al de la web: sin `images` se perdería la imagen.
  openGraph: {
    type: "website",
    siteName: "AI Chess",
    locale: "es",
    title,
    description,
    images: [{ url: "/opengraph-image.png", width: 1200, height: 630, alt: "AI Chess: un tablero de madera a mitad de partida" }],
  },
  robots: { index: false },
};

/** Enlace de invitación a una partida entre personas. La clave va tras la almohadilla. */
export default async function JoinPage({ params }: PageProps<"/game/[id]/join">) {
  const { id } = await params;
  return <JoinView gameId={id} />;
}
