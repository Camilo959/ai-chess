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
| 17. Tu IA contra la de otra persona | Modelo y estrategia por persona, cada clave solo en su lado, clasificación aparte | Siguiente |
| 18. Preparar la publicación | Privacidad, condiciones, uso de claves y borrado de cuenta | Pendiente |
| 19. Deploy | Vercel + Railway o Render (1 instancia) + Supabase | Más adelante: por ahora, solo en local |

## Por decidir

- **Etapa 17:** largo máximo de la estrategia y si el rival la ve antes, al final o
  nunca; qué pasa si solo uno de los dos tiene clave propia.

## Cosas que no se deben olvidar

- **Etapa 17:** las partidas con IA tienen un solo dueño (`ownerId`), del que salen los
  permisos, el límite diario y las claves. Harán falta dos, uno por color. Las de la
  etapa 16 ya los tienen (`duel.white` y `duel.black`), con su invitación.
- **Etapa 17:** la estrategia la escribe una persona y llega al modelo: hay que
  limitarla y tratarla como texto ajeno, no como una orden del árbitro.
- **Etapa 18:** al borrar una cuenta, quitar también su id de `games.duel`.
- **Etapa 19:** añadir el dominio definitivo en la app de GitHub y en Supabase
  (pasos 1 y 3 de [login.md](login.md)).
- **Etapa 19:** poner el dominio en `NEXT_PUBLIC_SITE_URL` al compilar la web. Sin él, la
  imagen para compartir apunta a `localhost` y no se ve.
- **Etapa 19:** los torneos solo avanzan con el backend encendido. Un plan que lo
  duerma sin visitas (el gratuito de Render, por ejemplo) los detendría.
- **Etapa 19:** cada actualización del backend corta las partidas entre personas: tienen
  3 minutos para volver. Mejor desplegar sin partidas en curso.
- **Etapa 19:** el paquete `stockfish` ocupa 196 MB instalado, aunque solo se usan
  2 MB; conviene borrar el resto en la imagen. Con poca CPU, cada jugada tardará
  hasta 3 s en analizarse.
- **Etapa 19:** `vitest` 3 tiene avisos de seguridad (solo afecta al desarrollo);
  arreglarlo exige pasar a la versión 5.

## Ideas para más adelante

Presencia y chat de espectadores, nombre de la apertura (ECO).
