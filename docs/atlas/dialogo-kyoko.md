# Kyoko (`dialogo-kyoko`)

Ficha de `data/atlas/pantallas/dialogo-kyoko.json`. Origen: móvil del owner (2316x1080). Inglés: Kyoko NPC dialogue.

**Cómo se reconoce:** texto «KYOKO» en [700, 780, 430, 90]; texto «Tienda de la Arena» en [1810, 340, 445, 115].

Diálogo con la NPC del Campamento: retrato a la izquierda, saludo abajo («Saludos, Dotado! ¿Comerciamos o quieres mejorar tu equipo?») y cuatro botones a la derecha. Aquí «Cerrar» NO está en (2251, 61) sino arriba a la derecha, en un botón distinto. Las regiones salen del fotograma t23 pasado a móvil (x2,25): orientativas (A3). Se abre con la mano, que junto a un NPC es un bocadillo.

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `tienda-arena` | Botón «Tienda de la Arena». **PELIGRO:** Abre una tienda: puede gastar monedas o gemas (inferido, sin medir). | región [1827, 356, 412, 86] (derivado de fotograma) | `desconocida` |
| `intercambiar` | Botón «Intercambiar». **PELIGRO:** Intercambio de objetos o monedas (inferido, sin medir). | región [1827, 468, 412, 86] (derivado de fotograma) | `desconocida` |
| `mejorar` | Botón «Mejorar»: abre MEJORA DE ARMA. | región [1827, 581, 412, 86]; toque (2033, 624) (derivado de fotograma) | `mejora-de-arma` |
| `reparar` | Botón «Reparar». **PELIGRO:** Reparar cuesta recursos o monedas (inferido, sin medir). | región [1827, 695, 412, 86] (derivado de fotograma) | `desconocida` |
| `cerrar` | Botón «Cerrar ✕» de la esquina superior derecha de este diálogo (distinto del CERRAR vertical de los paneles). | región [1976, 41, 266, 68]; toque (2109, 75) (derivado de fotograma) | `campamento-hud` |

**Fuentes:** `docs/research/campamento-video.md`, `docs/research/campamento-rutas.md`, `docs/research/campamento-video/t23.jpg`.
