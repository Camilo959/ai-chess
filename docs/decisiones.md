# Decisiones

Lo más reciente, arriba. Si una decisión cambia, se añade otra que la sustituye;
no se borra la anterior.

## 2026-12-25 — Preparar la publicación (Etapa 18)

| Tema | Decisión | Motivo |
|---|---|---|
| Alcance | Solo privacidad, condiciones, explicación y uso de las claves, y borrar la cuenta | El resto, en la etapa 19 |
| Lista de uso de las claves | Una línea por partida, durante 90 días | Por petición serían unas 60 líneas por partida |
| Partidas de quien borra su cuenta | Se conservan sin apodo ni estrategia | Su rival no pierde el resultado |
| Sus partidas en curso | Se cierran. Contra otra persona, derrota; las demás, sin resultado | Borrarse no sirve para escapar de una derrota |
| Clasificación de personas | Desaparece, y el resultado sigue contando para su rival | |
| Volver a entrar el mismo día | Se conserva el contador de ese día con una huella de la cuenta de GitHub, hasta el día siguiente | Sin él, borrar y volver daría partidas sin fin |
| Confirmación | Escribir "BORRAR"; es inmediato y sin vuelta atrás | |
| Datos de quien responde de la web | En el entorno, no en el código | El repositorio es público |
| Idioma de las dos páginas | Español | Como la web |

## 2026-12-24 — Tu IA contra la de otra persona (Etapa 17)

| Tema | Decisión | Motivo |
|---|---|---|
| Quién paga | Cada lado por separado: con su clave, o con una de sus 2 partidas diarias | Nadie gasta la clave ni la cuota de otra persona |
| Cuándo se cobra | Al entrar el rival. Si la partida no puede empezar, no se cobra y la invitación sigue valiendo | Una invitación sin aceptar no gasta nada |
| Cuenta | La necesitan las dos | Gasta cuota, y el resultado cuenta para la clasificación |
| Estrategia | Hasta 300 caracteres, y no se cambia una vez empezada | Va en cada petición: más larga, más tokens |
| Quién la ve | Al terminar, cualquiera; antes, solo quien la escribió | Verla antes daría ventaja. Los comentarios de la IA pueden dar pistas |
| Modelo del rival | Se ve antes de elegir y se puede repetir | Así lo que se compara es la estrategia |
| Jugadas legales | Siempre con la lista | Se comparan estrategias, no quién conoce las reglas |
| Clasificación | De personas, por ELO; no cuenta en la de los modelos | La estrategia cambia el resultado |
| Nombre público | Un apodo de 3 a 20 letras o números, único sin mirar mayúsculas | No publicar el usuario de GitHub |
| Si cambia el apodo | La clasificación usa el nuevo; las partidas ya jugadas conservan el anterior | |
| Sin cuota | Pausa, y sigue sola cuando vuelve | Como los torneos |
| Partida parada | A los 7 días de la última jugada se cierra sin resultado | |
| Invitación | De un solo uso; caduca a los 7 días | |
| Durante la partida | Solo se puede rendir, y es derrota. Ni el administrador la para | Nadie elige el momento de detenerla |
| Revancha | No hay | Cada partida gasta cuota de las dos personas |

Límite conocido: quien va perdiendo puede anular su clave en el proveedor sin borrarla de
la web y dejar que la partida caduque sin resultado. Si la borra de la web, sigue con la
cuota del servidor.

## 2026-12-23 — Persona contra persona (Etapa 16)

| Tema | Decisión | Motivo |
|---|---|---|
| Cuenta | No hace falta para nadie | No gasta cuota: invitar es solo enviar un enlace |
| Sitio de cada persona | Una clave en su navegador; con sesión, también su cuenta | Sin cuenta no hay otra forma de saber quién es; con ella, puede seguir en otro dispositivo |
| Enlace de invitación | Lleva una clave aparte que vale una sola vez | La partida es pública: con solo su dirección, cualquiera ocuparía el sitio |
| Reloj | Opcional: sin reloj, 5, 10 o 15 minutos más 10 s por jugada | Sirve para jugar con calma y para jugar rápido |
| Quien se desconecta | Pierde a los 3 minutos | Nadie se queda esperando, y da tiempo a recuperar la conexión |
| Antes de que muevan las dos | Irse o cancelar no da resultado, y el reloj no corre | Quien invita puede estar aún enviando el enlace |
| Se cae el servidor | Las dos tienen 3 minutos para volver; si no vuelve nadie, sin resultado | El fallo no es suyo |
| Tiempo agotado contra un rey solo | Tablas | Con solo el rey no se puede ganar |
| Color | Lo elige quien crea la partida, o se sortea | |
| Quién la ve | Cualquiera, y sale en el historial cuando entra el rival | Las invitaciones sin aceptar solo harían ruido |
| Nombres | "Tú" y "Rival"; para quien mira, "Blancas" y "Negras" | No publicar el usuario de GitHub de nadie sin preguntar |
| Al terminar | Tablas de acuerdo y revancha con los colores cambiados | |
| Stockfish | Solo al terminar, como contra una IA | Su valoración sería una pista |

## 2026-12-23 — Identidad (Etapa 15)

| Tema | Decisión | Motivo |
|---|---|---|
| Nombre | AI Chess | Dice lo que es, y ya lo usa todo el proyecto |
| Frase | "Un banco de pruebas de razonamiento: las IAs juegan al ajedrez y explican cada jugada" | Cuenta para qué sirve, no solo qué se ve |
| Icono | Un peón partido en dos colores | Dos rivales en una pieza |
| Carga | El mismo icono en movimiento, si la espera pasa de 0,3 s | En cargas rápidas solo sería un parpadeo |
| Imagen para compartir | Una para toda la web | Una por partida no se vería hasta el deploy |
| Banner | Solo en el README | En la portada ya está el tablero |
| README de la raíz | Completo en inglés y, después, en español | Para que lo entienda más gente |

## 2026-12-23 — Identidad y partidas entre personas (etapas 15 a 17)

| Tema | Decisión | Motivo |
|---|---|---|
| Despliegue | Por ahora, solo en local, preparado para que otra persona pueda revisarlo | Primero, el resto de funciones |
| Tu IA contra la de otra persona | Cada una elige modelo y le escribe una estrategia corta | Con 5 modelos, sin estrategia muchos duelos serían iguales |
| Clasificación de esos duelos | Aparte | La estrategia cambia el resultado: no mide lo mismo |
| En esos duelos | Solo juegan las IAs; las dos personas y el público miran | Es la idea del modo |
| Encontrar rival | Con un enlace de invitación | "Buscar partida" necesita gente conectada a la vez |
| Persona contra persona | Sí, como modo propio y sin IA | No gasta cuota |

## 2026-12-23 — Login y claves propias (Etapa 14)

| Tema | Decisión | Motivo |
|---|---|---|
| Qué exige sesión | Todo lo que gasta cuota; ver y mover los dos colores a mano es libre | Se puede curiosear sin cuenta |
| Dueño de la partida | Solo quien la empieza puede jugarla, reanudarla o detenerla | Antes bastaba con tener el enlace |
| Quien no tiene claves | Usa las del servidor, 2 partidas al día | Se puede probar sin agotar la cuota de todos |
| Torneos | Solo el administrador, con las claves del servidor | Gastan la cuota de varios días |
| Partidas anteriores | Sin dueño; las maneja el administrador | Nadie más puede demostrar que son suyas |
| Quién es administrador | Usuario de GitHub en la configuración, leído de `auth.identities` | Ese dato no lo puede cambiar el usuario |
| Sin login configurado | El backend se cierra | Un despliegue mal configurado no debe regalar la cuota |

## 2026-12-23 — Torneos y ELO (Etapa 13)

| Tema | Decisión | Motivo |
|---|---|---|
| Formato | Todos contra todos; las vueltas se eligen al crearlo | A ida y vuelta es más justo; a una, tarda la mitad |
| Cuota | El torneo la usa toda, con una partida a la vez y botón de pausa | Avanza lo más rápido posible; para jugar, se pausa |
| Partidas que cuentan para el ELO | Todas entre dos modelos distintos y con resultado, por modo | Más datos: se estabiliza antes |
| Cálculo del ELO | Todos los resultados a la vez (máxima verosimilitud), con margen del 95 % | Los modelos no mejoran entre partidas, así que el orden no debe influir |
| 30 minutos de partida | Queda en pausa (antes, sin resultado) | No perder la cuota gastada |
| Partidas de un torneo | No se paran ni reanudan por separado | El torneo quedaría a medias |

## 2026-12-22 — Persona contra IA (Etapa 12)

| Tema | Decisión | Motivo |
|---|---|---|
| Estadísticas | Aparte: la clasificación solo usa partidas entre IAs | El resultado depende de quién juegue, no solo del modelo |
| Ayuda durante la partida | Se ve el razonamiento de la IA; Stockfish, solo al terminar | Su valoración sería una pista |
| Tope de jugadas y victoria por ventaja | No se aplican | Sirven para ahorrar cuota entre IAs; aquí la persona decide si se rinde |
| Partida en pausa por cuota | La persona puede reanudarla o detenerla sin perder | El fallo no es suyo |

## 2026-12-22 — Stockfish (Etapa 11)

| Tema | Decisión | Motivo |
|---|---|---|
| Partida resuelta | 10 peones o más de ventaja durante 6 jugadas seguidas (3 de cada IA) | Ahorra cuota con muy poco riesgo de equivocarse |
| Tope de 150 jugadas | Gana quien lleve 3 peones o más; si no, tablas | Toda partida que consume cuota acaba contando |
| Licencia | Dependencia de npm en un proceso aparte; el repo sigue sin licencia | Es la forma habitual de usar un programa GPL sin mezclar su código |
| Versión del motor | "Lite", 250.000 nodos por jugada | Cerca de 1 s por jugada; con menos, o borrando su memoria entre jugadas, tomaba sacrificios ganadores por errores |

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
