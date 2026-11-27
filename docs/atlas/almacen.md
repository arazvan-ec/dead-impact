# Almacén (`almacen`)

Ficha de `data/atlas/pantallas/almacen.json`. Origen: móvil del owner (2316x1080). Inglés: Storage chest.

**Cómo se reconoce:** texto «Disponer todo» en [450, 930, 400, 130]; texto «Tomar todo» en [100, 930, 380, 130].

Inventario del cofre: mochila y bolsillo a la izquierda, contenido del cofre a la derecha (en t20 la pestaña dice «Mineral • III»). Las regiones de los botones salen del fotograma t20 pasado a móvil (x2,25): orientativas, hay que recortarlas en el móvil (A3).

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `tomar-todo` | Botón «Tomar todo»: pasa el contenido del cofre a la mochila (inferido por oposición a «Disponer todo»). | región [113, 950, 349, 92]; toque (288, 996) (derivado de fotograma) | — |
| `disponer-todo` | Botón «Disponer todo»: deja en el cofre todo lo de la mochila. | región [473, 950, 349, 92]; toque (648, 996) (derivado de fotograma) | — |
| `cerrar` | Botón «CERRAR ✕» arriba a la derecha (la ✕ en (2251, 61); el texto CERRAR va en vertical bajo ella). | toque (2251, 61) | `campamento-hud` |

**Fuentes:** `docs/research/campamento-video.md`, `docs/research/campamento-video/t20.jpg`.
