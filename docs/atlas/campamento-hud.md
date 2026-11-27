# Campamento (`campamento-hud`)

Ficha de `data/atlas/pantallas/campamento-hud.json`. Origen: móvil del owner (2316x1080). Inglés: Camp HUD.

**Cómo se reconoce:** texto «Toca para salir» en [135, 326, 248, 50].

Reconocedor: el rótulo «Toca para salir» bajo el minimapa, permanente en la base (campamento-video.md §Lo que el vídeo no enseña). Su región es el recuadro del fotograma t09 pasado a móvil (x2,25) y ensanchado: es orientativa, hay que recortarla en el móvil (A3). Al entrar sale ~1 s la tarjeta «CAMPAMENTO · Solo».

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `minimapa` | Minimapa arriba a la izquierda, centrado en el personaje. Tocarlo SALE de la base («Toca para salir»). **PELIGRO:** Tocar el minimapa sale del Campamento (cambia de localización): ningún flujo del Campamento debe pulsarlo. | región [108, 32, 277, 273] | `desconocida` |
| `toca-salir` | Rótulo «Toca para salir» bajo el minimapa. | región [135, 326, 248, 50] (derivado de fotograma) | — |
| `joystick` | Joystick flotante en la mitad izquierda: aparece donde se apoya el dedo. En reposo está en (367, 781), radio ~130. Se maneja con la acción walk, no con tap. | región [237, 651, 260, 260] | — |
| `mano` | Botón de mano («interactuar») que aparece junto a cualquier cosa interactuable (estación, cofre, NPC; junto a un NPC es un bocadillo en el mismo sitio). No sirve para saber a cuál has llegado: hay que leer el título del panel que abre. | toque (1728, 815) | `panel-estacion`, `ahumadero`, `almacen`, `dialogo-kyoko` |
| `insignia-produccion` | Insignia «hecho/total» sobre cada estación (p. ej. 18/20, 0/10). Flota en el mundo 3D y se mueve con la cámara. El primer toque de la mano recoge la producción. | — | — |
| `menu-lateral` | Botón redondo (≡) en el borde derecho que abre el menú lateral. Posición derivada del fotograma t09. | región [2210, 410, 68, 68]; toque (2244, 444) (derivado de fotograma) | `menu-lateral` |
| `arena-pvp` | Botón «Arena PvP» con la cuenta atrás «Hasta la partida», bajo el minimapa. Posición derivada del fotograma t09. **PELIGRO:** PvP: nunca se automatiza (plan A6, EULA §6.2.4). | región [108, 466, 230, 77] (derivado de fotograma) | — |

**Fuentes:** `docs/research/campamento-video.md`, `docs/research/campamento-rutas.md`, `src/config/settings.js`, `docs/research/campamento-video/t09.jpg`.
