# Plan

Objetivo: que AI Chess sea un banco de pruebas de razonamiento para IAs. No solo
quién gana, sino quién juega mejor, quién inventa jugadas y quién explica una
cosa y hace otra.

## Etapas

| Etapa | Contenido | Estado |
|---|---|---|
| 1 a 7 | Árbitro, IAs, tiempo real, persistencia, límites | Hecha |
| 8. Base | Pausa y reanudación, telemetría, dos modos, 5 modelos | Hecha |
| 9. Interfaz y tablero 3D | Rediseño completo según [diseno.md](diseno.md) | Siguiente |
| 10. Replay y PGN | Repasar la partida jugada a jugada con el razonamiento | Pendiente |
| 11. Stockfish | Evaluación, errores y precisión, calculados en el backend y guardados | Pendiente |
| 12. Humano vs IA | Elegir color y rival | Pendiente |
| 13. Torneos y ELO | Cola que continúa sola cuando vuelve la cuota | Pendiente |
| 14. Login y API keys propias | GitHub; claves cifradas; solo quien crea la partida puede detenerla | Pendiente |
| 15. Deploy | Vercel + Railway o Render (1 instancia) + Supabase | Al final |

## Cosas que no se deben olvidar

- **Etapa 9:** mostrar cuándo una IA espera cuota (hasta 90 s sin jugar parece un
  fallo) y usar el nombre del modelo, no su id, en historial y estadísticas.
- **Etapa 12:** `POST /ai-move` no guarda el razonamiento y devuelve el error del
  proveedor tal cual.
- **Etapa 13:** el ELO será orientativo con pocas partidas; la web debe decirlo.
  Hoy, llegar al tope de jugadas termina la partida sin resultado.
- **Etapa 14:** antes de poner la clave pública de Supabase en el frontend hay que
  activar RLS en la tabla `games`; ahora está desactivado.
- **Etapa 15:** `vitest` 3 tiene avisos de seguridad (solo afecta al desarrollo);
  arreglarlo exige pasar a la versión 5.

## Ideas para más adelante

Presencia y chat de espectadores, nombre de la apertura (ECO).
