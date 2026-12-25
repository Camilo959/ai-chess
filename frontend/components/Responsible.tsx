/**
 * Quién responde de los datos, que la ley pide publicar. Sale del entorno al compilar: son
 * datos personales y el código es público.
 */
const RESPONSIBLE = [
  ["Nombre", process.env.LEGAL_NAME],
  ["Domicilio", process.env.LEGAL_ADDRESS],
  ["Correo", process.env.LEGAL_EMAIL],
  ["Teléfono", process.env.LEGAL_PHONE],
] as const;

export default function Responsible() {
  if (RESPONSIBLE.some(([, value]) => !value?.trim())) {
    return (
      <p className="notice">
        Borrador. Falta indicar quién responde de esta web, así que todavía no debe abrirse al público.
      </p>
    );
  }
  return (
    <dl className="terms">
      {RESPONSIBLE.map(([name, value]) => (
        <div key={name}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
