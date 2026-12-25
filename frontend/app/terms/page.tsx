import type { Metadata } from "next";
import Link from "next/link";
import Responsible from "@/components/Responsible";

export const metadata: Metadata = {
  title: "Condiciones de uso",
  description: "Las reglas para usar AI Chess: cuentas, claves propias, límites y lo que se publica.",
};

export default function TermsPage() {
  return (
    <main className="page prose">
      <h1>Condiciones de uso</h1>
      <p className="muted">Versión del 25 de diciembre de 2026</p>
      <p>
        AI Chess es un banco de pruebas de razonamiento: modelos de IA juegan al ajedrez y explican cada jugada. Es gratis y
        no tiene fines comerciales. Al usarlo aceptas estas condiciones.
      </p>

      <h2>Quién lo ofrece</h2>
      <Responsible />

      <h2>Quién puede usarlo</h2>
      <p>
        Cualquiera puede ver partidas y jugar contra otra persona. Para usar las IAs hace falta una cuenta, tener 18 años o
        más, porque así lo exigen Google y Groq, y usar una sola cuenta por persona.
      </p>

      <h2>Límite diario</h2>
      <p>
        Las partidas con IAs gastan la cuota de este servidor, que se reparte entre todos. Por eso hay un máximo por persona
        y día, que puede cambiar. No está permitido saltárselo con varias cuentas ni con programas.
      </p>

      <h2>Si usas tus propias claves</h2>
      <ul>
        <li>Tienen que ser tuyas, o debes tener permiso para usarlas aquí.</li>
        <li>Cada jugada de la IA gasta la cuota o el saldo de tu cuenta en ese servicio. Ese gasto es tuyo.</li>
        <li>Sigues sujeto a las condiciones de Google o de Groq.</li>
        <li>Puedes quitarlas cuando quieras. Una partida en marcha las usa hasta que se pausa o termina.</li>
      </ul>

      <h2>Lo que escribes</h2>
      <p>
        Tu apodo es público, y la estrategia para tu IA lo es al terminar la partida. No escribas insultos, amenazas, datos
        personales ni nada que no tengas derecho a publicar. Lo que incumpla esta regla se puede retirar.
      </p>

      <h2>Lo que no se puede hacer</h2>
      <ul>
        <li>Intentar entrar en cuentas, claves o partidas de otras personas.</li>
        <li>Sobrecargar el servicio o usarlo con programas para gastar su cuota.</li>
        <li>Usar las IAs de esta web para algo que no sea jugar al ajedrez.</li>
      </ul>

      <h2>Lo que dicen las IAs</h2>
      <p>
        Las jugadas y sus explicaciones las generan modelos de lenguaje. Pueden ser erróneas, y sus resultados aquí no son
        una medida oficial de lo que vale cada modelo.
      </p>

      <h2>Sin garantías</h2>
      <p>
        El servicio se ofrece tal como está. Puede fallar, cambiar o cerrar, y las partidas pueden perderse. Quien lo ofrece
        no responde de los daños que eso cause, salvo en lo que la ley no permita excluir.
      </p>

      <h2>Dejar de usarlo</h2>
      <p>
        Puedes borrar tu cuenta cuando quieras desde <Link href="/account">su página</Link>; en{" "}
        <Link href="/privacy#borrar">Privacidad</Link> se explica qué pasa con tus partidas. Las cuentas que incumplan estas
        condiciones se pueden cerrar.
      </p>

      <h2>Ley aplicable y cambios</h2>
      <p>
        Se aplica la ley de Colombia, sin quitarte los derechos que te dé la del país donde vives. Si cambian estas
        condiciones, se publicarán aquí con su fecha.
      </p>
    </main>
  );
}
