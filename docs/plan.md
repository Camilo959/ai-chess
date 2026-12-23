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
| 13. Torneos y ELO | Cola que continúa sola cuando vuelve la cuota | Siguiente |
| 14. Login y API keys propias | GitHub; claves cifradas; solo quien crea la partida puede detenerla | Pendiente |
| 15. Deploy | Vercel + Railway o Render (1 instancia) + Supabase | Al final |

## Cosas que no se deben olvidar

- **Etapa 13:** el ELO será orientativo con pocas partidas; la web debe decirlo.
  Llegar al tope de tiempo (30 min) aún termina la partida sin resultado.
- **Etapa 14:** ahora cualquiera con el enlace puede mover o rendirse en la partida
  de otra persona.
- **Etapa 14:** antes de poner la clave pública de Supabase en el frontend hay que
  activar RLS en la tabla `games`; ahora está desactivado.
- **Etapa 15:** el paquete `stockfish` ocupa 196 MB instalado, aunque solo se usan
  2 MB; conviene borrar el resto en la imagen. Con poca CPU, cada jugada tardará
  hasta 3 s en analizarse.
- **Etapa 15:** `vitest` 3 tiene avisos de seguridad (solo afecta al desarrollo);
  arreglarlo exige pasar a la versión 5.

## Ideas para más adelante

Presencia y chat de espectadores, nombre de la apertura (ECO).
