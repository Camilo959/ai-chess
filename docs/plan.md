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
| 15. Deploy | Vercel + Railway o Render (1 instancia) + Supabase | Más adelante: por ahora, solo en local |

## Cosas que no se deben olvidar

- **Etapa 15:** añadir el dominio definitivo en la app de GitHub y en Supabase
  (pasos 1 y 3 de [login.md](login.md)).
- **Etapa 15:** los torneos solo avanzan con el backend encendido. Un plan que lo
  duerma sin visitas (el gratuito de Render, por ejemplo) los detendría.
- **Etapa 15:** el paquete `stockfish` ocupa 196 MB instalado, aunque solo se usan
  2 MB; conviene borrar el resto en la imagen. Con poca CPU, cada jugada tardará
  hasta 3 s en analizarse.
- **Etapa 15:** `vitest` 3 tiene avisos de seguridad (solo afecta al desarrollo);
  arreglarlo exige pasar a la versión 5.

## Ideas para más adelante

Presencia y chat de espectadores, nombre de la apertura (ECO).
