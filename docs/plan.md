# Plan

Objetivo: que AI Chess sea un banco de pruebas de razonamiento para IAs. No solo
quién gana, sino quién juega mejor, quién inventa jugadas y quién explica una
cosa y hace otra.

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 1 a 7 | Árbitro, IAs, tiempo real, persistencia, límites | Hecha |
| 8. Base | Pausa y reanudación, telemetría, dos modos, 5 modelos | Hecha |
| 9. Interfaz y tablero 3D | Rediseño completo según [diseno.md](diseno.md) | Hecha |
| 10. Replay y PGN | Repasar la partida jugada a jugada con el razonamiento | Hecha |
| 11. Stockfish | Evaluación, errores y precisión, calculados en el backend y guardados | Hecha |
| 12. Humano vs IA | Elegir color y rival, rendirse, estadísticas aparte | Hecha |
| 13. Torneos y ELO | Liga que continúa sola cuando vuelve la cuota | Hecha |
| 14. Login y API keys propias | GitHub; límite diario; claves cifradas; cada partida es de quien la crea | Hecha |
| 15. Identidad | Nombre, icono, icono de carga, imagen para compartir, banner y README en la raíz | Hecha |
| 16. Persona contra persona | Enlace de invitación, un dueño por color, reloj opcional, tablas y revancha | Hecha |
| 17. Tu IA contra la de otra persona | Modelo y estrategia por persona, cada clave solo en su lado, clasificación aparte | Hecha |
| 18. Preparar la publicación | Privacidad, condiciones, uso de claves y borrado de cuenta | Hecha |
| 19. Antes de abrir al público | Aceptación y edad, clave de un solo uso, denuncias, países, licencia y plan de incidentes | Pendiente |
| 20. Deploy | Vercel + Railway o Render (1 instancia) + Supabase | Más adelante: por ahora, solo en local |

## Por decidir

Todo, de la etapa 19. Entre paréntesis, lo recomendado:

- Cuándo se aceptan las condiciones y se declara la edad (la primera vez que se entra).
- Si una clave se puede usar en una sola partida sin guardarla (que elija cada persona).
- Qué se hace con los apodos y las estrategias ofensivos, que son públicos (denunciar y que
  el administrador los oculte).
- Gemini en Europa, Suiza y Reino Unido, donde no se permite su cuota gratuita (que la
  persona declare su país y allí no se ofrezca).
- Licencia del código (MIT).

## Cosas que no se deben olvidar

- **Siempre:** si se guarda algún dato más de una persona, borrarlo también en `deleteUser` o
  `forgetUser` y contarlo en `/privacy`.
- **Etapa 19:** sin la casilla de aceptación no se debe abrir la web al público. Hay que
  guardar la fecha y la versión aceptada, y borrarlas con la cuenta.
- **Etapa 20:** rellenar `LEGAL_*` al compilar la web y que un abogado revise `/privacy` y
  `/terms`.
- **Etapa 20:** añadir el dominio definitivo en la app de GitHub y en Supabase
  (pasos 1 y 3 de [login.md](login.md)).
- **Etapa 20:** poner el dominio en `NEXT_PUBLIC_SITE_URL` al compilar la web. Sin él, la
  imagen para compartir apunta a `localhost` y no se ve.
- **Etapa 20:** los torneos solo avanzan con el backend encendido. Un plan que lo
  duerma sin visitas (el gratuito de Render, por ejemplo) los detendría.
- **Etapa 20:** cada actualización del backend corta las partidas entre personas: tienen
  3 minutos para volver. Mejor desplegar sin partidas en curso.
- **Etapa 20:** el paquete `stockfish` ocupa 196 MB instalado, aunque solo se usan
  2 MB; conviene borrar el resto en la imagen. Con poca CPU, cada jugada tardará
  hasta 3 s en analizarse.
- **Etapa 20:** `vitest` 3 tiene avisos de seguridad (solo afecta al desarrollo);
  arreglarlo exige pasar a la versión 5.

## Ideas para más adelante

Presencia y chat de espectadores, nombre de la apertura (ECO).
