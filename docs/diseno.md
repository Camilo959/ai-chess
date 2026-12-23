# Dirección visual

Aplicada en la Etapa 9. Toda pantalla nueva sigue estas reglas.

## Idea

Una sala de torneo: el tablero manda y, a su lado, la planilla donde se anota la
partida. La referencia es la identidad de
[World Chess, de Pentagram](https://www.pentagram.com/work/world-chess/story):
blanco y negro, con roble, nogal y metal en los tableros.

## Lo que no se hace

- Degradados púrpura, glassmorphism ni la fuente Inter.
- Portada centrada con tres tarjetas debajo.
- Emojis como iconos.
- Efectos que distraigan de la partida: partículas, brillos, cámara en movimiento.

## Interfaz

- Ambiente claro. El color lo pone la madera del tablero.
- Tipografía: Archivo, una sola familia, con cifras alineadas en tablas y jugadas.
- Un único acento rojo, solo para lo que importa: turno, directo y errores graves.
- Tablas y líneas finas en lugar de tarjetas.
- Tiene que funcionar bien en el móvil.

## Tablero 3D

- React Three Fiber. Piezas clásicas simplificadas, generadas por código: sin
  modelos descargados ni licencias de terceros.
- La pieza se eleva, se desliza y se posa en unos 250 ms. La capturada se encoge
  en su casilla.
- La pieza sostenida flota sobre el tablero, pegada al puntero, y deja su sombra.
- Cámara fija e inclinada, con una vista casi cenital opcional.
- Solo se dibuja cuando algo cambia, y la densidad de píxeles se limita a 2.
- Tablero 2D para equipos sin WebGL y para quien lo prefiera.
- Con "reducir movimiento" activado en el sistema, sin animaciones.
