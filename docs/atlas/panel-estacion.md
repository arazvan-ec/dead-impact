# Panel de estación («NOMBRE • NIVEL») (`panel-estacion`)

Ficha de `data/atlas/pantallas/panel-estacion.json`. Origen: móvil del owner (2316x1080). Inglés: Production station panel.

**Cómo se reconoce:** texto «Se puede crear» en [280, 221, 330, 50].

Un solo diseño para FUNDICIÓN • VII, BANCO DE CARPINTERO • VII y MESA DE COSTURA • VII (todas a nivel VII, recetas en orden: lingote de cobre/estaño/hierro/titanio; tabla de pino/castaño/cedro/roble; tela de algodón/lino/cáñamo/ortiga). Qué estación es sale del título (región [110, 25, 500, 75]); el reconocedor genérico es «Se puede crear» en la fila 1. El AHUMADERO tiene pantalla propia porque su título ya se reconoce por plantilla; si casan las dos, gana la de título. Coordenadas pasadas a 2316x1080 desde el vídeo del owner.

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `titulo` | Título «NOMBRE • NIVEL» arriba a la izquierda: dice qué estación es. | región [110, 25, 500, 75] | — |
| `fila-1` | Fila 1 de la lista de recetas; tocarla la selecciona. | toque (463, 196) | — |
| `fila-2` | Fila 2 de la lista de recetas. | toque (463, 387) | — |
| `fila-3` | Fila 3 de la lista de recetas. | toque (463, 578) | — |
| `fila-4` | Fila 4 de la lista de recetas. | toque (463, 769) | — |
| `se-puede-crear-1` | Texto «Se puede crear: N» de la fila 1: N > 0 es el indicador de «disponible». | región [280, 221, 330, 50] | — |
| `se-puede-crear-2` | Texto «Se puede crear: N» de la fila 2. | región [280, 412, 330, 50] | — |
| `se-puede-crear-3` | Texto «Se puede crear: N» de la fila 3. | región [280, 603, 330, 50] | — |
| `se-puede-crear-4` | Texto «Se puede crear: N» de la fila 4. | región [280, 794, 330, 50] | — |
| `cantidad-menos` | Botón «−» de la cantidad (de 1 a 20). | toque (1487, 490) | — |
| `cantidad-mas` | Botón «+» de la cantidad (de 1 a 20). Sin saber si se puede mantener pulsado o hay que tocarlo 19 veces. | toque (2124, 490) | — |
| `crear` | Botón «Crear» (gris sin materiales). Está en el MISMO sitio que «Acelerar»: pulsar esta coordenada solo si el texto del botón dice «Crear», nunca por posición. | toque (1805, 983) | `desconocida` |
| `acelerar` | Botón amarillo «Acelerar 💎» que sustituye a «Crear» mientras una receta está en marcha (temporizador «00:09:40», «Cantidad: 0/10»), en el mismo sitio. **PELIGRO:** Gasta gemas. No pulsar nunca; un flujo que pulse «Crear» a ciegas pulsaría esto. | — | — |
| `cerrar` | Botón «CERRAR ✕» arriba a la derecha (la ✕ en (2251, 61); el texto CERRAR va en vertical bajo ella). | toque (2251, 61) | `campamento-hud` |

**Fuentes:** `docs/research/campamento-video.md`, `docs/research/campamento-rutas.md`, `docs/research/campamento-video/t09.jpg`.
