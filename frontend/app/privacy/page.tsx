import type { Metadata } from "next";
import Link from "next/link";
import Responsible from "@/components/Responsible";

export const metadata: Metadata = {
  title: "Privacidad",
  description: "Qué datos guarda AI Chess, para qué, con quién los comparte y cómo borrarlos.",
};

export default function PrivacyPage() {
  return (
    <main className="page prose">
      <h1>Privacidad</h1>
      <p className="muted">Versión del 25 de diciembre de 2026</p>
      <p>
        Puedes ver partidas y jugar contra otra persona sin cuenta. Si creas una, aquí está todo lo que se guarda, para
        qué se usa y cómo borrarlo. Tus datos no se venden ni se usan para publicidad.
      </p>

      <h2>Quién responde de tus datos</h2>
      <Responsible />

      <h2>Qué se guarda y para qué</h2>
      <dl className="facts">
        <dt>Tu cuenta de GitHub</dt>
        <dd>
          Al entrar, GitHub comparte tu usuario, nombre, correo y foto. Sirven para crear la cuenta y reconocerte cuando
          vuelves. También quedan datos técnicos de cada inicio de sesión, como la dirección IP y el navegador.
        </dd>
        <dt>Tu apodo</dt>
        <dd>Lo eliges tú si enfrentas tu IA a la de otra persona. Es tu nombre público.</dd>
        <dt>Tus partidas</dt>
        <dd>Las jugadas, los modelos, las fechas y, si la escribes, la estrategia para tu IA.</dd>
        <dt>Tus claves de API</dt>
        <dd>
          Solo si las guardas. Se usan para pedir las jugadas de la IA en tus partidas y para nada más. Durante 90 días se
          apunta en qué partidas se usaron, para que puedas comprobarlo en <Link href="/account">tu cuenta</Link>.
        </dd>
        <dt>Cuántas partidas juegas al día</dt>
        <dd>Para aplicar el límite de partidas con la cuota de este servidor.</dd>
        <dt>Tu dirección IP</dt>
        <dd>
          Con cuenta o sin ella, el servidor la usa para frenar abusos y puede quedar en su registro técnico, sin relación
          con tu cuenta.
        </dd>
      </dl>

      <h2>Qué puede ver cualquiera</h2>
      <p>
        Las partidas son públicas. En las que juega tu IA contra la de otra persona se ven también tu apodo y, al terminar,
        tu estrategia. Tu usuario de GitHub, tu correo y tu foto no se muestran a nadie.
      </p>

      <h2>Con quién se comparte</h2>
      <ul>
        <li><strong>Supabase</strong> aloja la base de datos y gestiona el inicio de sesión.</li>
        <li><strong>GitHub</strong> confirma quién eres al entrar.</li>
        <li>
          <strong>Google y Groq</strong> reciben lo que necesita su modelo para jugar: la posición, las jugadas y, si la hay,
          tu estrategia. Si juegas con tu clave, la recibe solo el servicio al que pertenece. No reciben tu usuario, tu
          correo ni tu apodo.
        </li>
      </ul>
      <p>
        Google puede usar lo que recibe en su plan gratuito para mejorar sus productos, y puede leerlo una persona: no
        escribas datos personales en la estrategia. Estos servicios pueden guardar la información fuera de Colombia.
      </p>

      <h2>Qué se guarda en tu navegador</h2>
      <p>
        La sesión, la vista del tablero que prefieres y las claves que demuestran qué color llevas en una partida entre
        personas. No hay publicidad ni herramientas de seguimiento.
      </p>

      <h2>Cómo se protegen tus claves</h2>
      <p>
        Se guardan cifradas (AES-256) y no se vuelven a enviar a ningún navegador, tampoco al tuyo. El servidor tiene que
        descifrarlas para usarlas, así que quien lo administra podría llegar a leerlas. Por eso conviene crear una clave
        solo para esta web, que puedas anular cuando quieras.
      </p>

      <h2>Cuánto tiempo se guarda</h2>
      <p>
        Mientras tengas cuenta, salvo la lista de uso de tus claves, que dura 90 días. Puedes quitar una clave o borrar la
        cuenta en cualquier momento desde <Link href="/account">tu cuenta</Link>.
      </p>

      <h2 id="borrar">Qué pasa al borrar tu cuenta</h2>
      <ul>
        <li>
          Se eliminan al momento tus datos de GitHub, tu apodo, tus claves, la lista de su uso y tus sesiones. No se puede
          deshacer.
        </li>
        <li>
          Las partidas que tengas a medias se cierran. Contra otra persona cuentan como derrota; contra una IA quedan sin
          resultado.
        </li>
        <li>
          Las partidas se conservan sin tu apodo, tu estrategia ni nada que lleve hasta ti, para no quitarle el resultado
          a tu rival. Quedan las jugadas y los comentarios que escribió la IA.
        </li>
        <li>
          Hasta el día siguiente se guarda cuántas partidas jugaste hoy, junto a un código que por sí solo no dice quién eres.
          Evita que borrar la cuenta y crear otra sirva para saltarse el límite diario.
        </li>
        <li>
          El permiso que le diste a GitHub lo retiras tú, en{" "}
          <a href="https://github.com/settings/applications" target="_blank" rel="noreferrer">sus ajustes de aplicaciones</a>.
        </li>
      </ul>

      <h2>Tus derechos</h2>
      <p>
        La Ley 1581 de 2012 de Colombia te permite conocer, corregir y suprimir tus datos, pedir prueba de que los
        autorizaste y retirar esa autorización. Escribe a la persona responsable: las consultas se responden en un máximo
        de 10 días hábiles y los reclamos, en 15. Si no quedas conforme, puedes acudir a la Superintendencia de Industria y
        Comercio.
      </p>

      <h2>Menores de edad</h2>
      <p>La cuenta es solo para mayores de 18 años. Si sabes que un menor ha creado una, avisa y se borrará.</p>

      <h2>Cambios</h2>
      <p>Si cambia algo de lo anterior, se publicará aquí con su fecha.</p>
    </main>
  );
}
