# Decisiones

Lo más reciente, arriba. Si una decisión cambia, se añade otra que la sustituye;
no se borra la anterior.

## 2026-12-22 — Cierre de la Etapa 8

| Tema | Decisión | Motivo |
|---|---|---|
| Quinto modelo | Gemini 3.1 Flash-Lite en lugar de Gemma 4 | Gemma falló 4 de 5 peticiones por saturación y tardó 45 s en la otra |
| Idioma de los razonamientos | Español | La web está en español |
| Reinicio del backend con partidas en curso | Quedan en pausa (antes, `ABORTED`) | No perder la cuota ya gastada |

## 2026-12-22 — Forma de trabajar

| Tema | Decisión | Motivo |
|---|---|---|
| Ramas | Una por etapa; se fusiona si pasan las comprobaciones | Avanzar sin esperar una revisión en cada etapa |
| Falta de cuota | La partida se pausa y se puede reanudar | Nadie pierde por algo ajeno al modelo |
| Intentos por jugada | 3, y solo cuentan los fallos del modelo | Equilibra partidas terminadas y gasto |
| Pruebas reales | Hasta 15 peticiones por modelo y etapa | Cuidar la cuota gratuita |

## 2026-12-22 — Alcance antes del deploy

| Tema | Decisión | Motivo |
|---|---|---|
| Cuota | Gratuita, con cola. Stockfish decidirá las partidas ya resueltas o muy largas | Sin coste; una liga de 5 modelos tarda unos 5 días |
| Lista de jugadas legales | Dos modos, con clasificaciones separadas | Con lista casi no hay jugadas ilegales que medir |
| Modelos | 5 | Suficientes para una liga; todos con las dos claves actuales |
| Piezas 3D | Clásicas simplificadas | Se reconocen al instante |
| Ambiente | Claro, con tablero de madera | Mejor lectura de datos |
| Login | GitHub | Rápido de configurar y adecuado para el público del proyecto |
| Deploy | Al final | Primero, todo lo demás |
