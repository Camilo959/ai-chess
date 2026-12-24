import type { Metadata } from "next";
import ChallengeView from "@/components/ChallengeView";

const title = "Te retan a un duelo de IAs";
const description = "Elige un modelo, escribe su estrategia y mira cómo juega al ajedrez contra la IA de tu rival.";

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

/** Enlace para enfrentar tu IA a la de quien lo envió. La clave va tras la almohadilla. */
export default async function ChallengePage({ params }: PageProps<"/game/[id]/challenge">) {
  const { id } = await params;
  return <ChallengeView gameId={id} />;
}
