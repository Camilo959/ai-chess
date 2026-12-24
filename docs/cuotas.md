# Cuotas de las APIs de IA

Datos de diciembre de 2026, plan gratuito.

| Modelo | Id en el backend | Límite | Tiempo por jugada | Tokens por jugada |
|---|---|---|---|---|
| Gemini 3.5 Flash-Lite | `gemini` | Sin dato oficial; unas 500 al día según terceros | 1 a 3 s | ~310 |
| Gemini 3.1 Flash-Lite | `gemini-3.1` | Sin comprobar | ~1 s | ~310 |
| GPT-OSS 120B | `groq` | 100 al día, 10 por minuto | 1 a 2 s | 700 a 1.500 |
| GPT-OSS 20B | `gpt-oss-20b` | 100 al día, 10 por minuto | 0,4 a 2,5 s | 600 a 2.500 |
| Qwen 3.8 27B | `qwen` | 100 al día, 10 por minuto | ~0,8 s | ~570 |

Tiempos y tokens medidos en aperturas, con 3 o 4 jugadas por modelo: son
orientativos y suben según avanza la partida.

Con una estrategia escrita por una persona, cada petición lleva unos 540 a 760 tokens de
entrada en la apertura.

- **Groq** cuenta por modelo y recupera la cuota poco a poco: una petición cada
  14 min 24 s. También limita a 8.000 tokens por minuto y 200.000 al día.
  [Tabla oficial](https://console.groq.com/docs/rate-limits).
- **Gemini** no publica sus límites gratuitos ni los indica en las respuestas. Se
  ven en AI Studio, en la página de límites del proyecto.

Una partida de 60 jugadas gasta unas 60 peticiones por bando: con Groq, más o
menos una partida al día por modelo.

## Qué hace el backend cuando algo falla

| Fallo | Reacción |
|---|---|
| Jugada ilegal o respuesta ilegible | Culpa del modelo: gasta uno de sus 3 intentos. Al tercero pierde |
| Límite por minuto, o espera de hasta 90 s | Espera y sigue solo |
| Cuota diaria, o espera mayor | Partida en pausa |
| Red caída, timeout o error del proveedor | 3 reintentos (2, 8 y 32 s) y, si sigue, en pausa |
| Clave o modelo incorrectos | En pausa a la primera: repetir no lo arregla |
| El backend se apaga o se cae | En pausa |
| La partida lleva 30 min | En pausa |

Una partida en pausa se reanuda con el botón de la partida o con
`POST /games/:id/resume-ai-loop`.

## En un torneo

Las reanuda el torneo. Mientras un modelo no tiene cuota, juega las partidas de los
demás. Vuelve a intentarlo cuando indica el proveedor; si no lo dice, al cabo de
1 hora (cuota) o de 15 minutos (servicio caído).

Una liga de 5 modelos a ida y vuelta son 20 partidas, 8 por modelo: unos 8 días con
Groq si duran 60 jugadas, menos si Stockfish las decide antes.

## Tu IA contra la de otra persona

El backend revisa cada minuto las partidas en pausa y reanuda las que ya pueden seguir,
con las mismas esperas que un torneo y empezando por la que más tiempo lleva parada. Con
7 días sin jugadas, la cierra sin resultado.
