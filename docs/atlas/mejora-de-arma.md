# MEJORA DE ARMA (`mejora-de-arma`)

Ficha de `data/atlas/pantallas/mejora-de-arma.json`. Origen: móvil del owner (2316x1080). Inglés: Weapon upgrade.

**Cómo se reconoce:** texto «MEJORA DE ARMA» en [90, 15, 330, 75].

Se llega con «Mejorar» de Kyoko. Dos pestañas (arma y armadura), objetos por NIVEL, detalle a la derecha («Elige un objeto para mejorar») y un botón gris abajo a la derecha. Regiones del fotograma t24 pasado a móvil (x2,25): orientativas (A3). Adónde lleva ✕ no se vio.

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `titulo` | Título «MEJORA DE ARMA» arriba a la izquierda. | región [101, 23, 293, 59] (derivado de fotograma) | — |
| `boton-mejorar` | Botón ancho abajo a la derecha, gris mientras no hay objeto elegido. **PELIGRO:** Mejorar gasta materiales o monedas (inferido; el texto del botón no se vio). | región [1661, 952, 500, 90] (derivado de fotograma) | — |
| `cerrar` | Botón «CERRAR ✕» arriba a la derecha (la ✕ en (2251, 61); el texto CERRAR va en vertical bajo ella). | toque (2251, 61) | `desconocida` |

**Fuentes:** `docs/research/campamento-video.md`, `docs/research/campamento-rutas.md`, `docs/research/campamento-video/t24.jpg`.
