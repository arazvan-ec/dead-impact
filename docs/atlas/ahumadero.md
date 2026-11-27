# AHUMADERO (`ahumadero`)

Ficha de `data/atlas/pantallas/ahumadero.json`. Origen: móvil del owner (2316x1080). Inglés: Smokehouse panel.

**Cómo se reconoce:** plantilla `craft-and-close-smoker`; texto «AHUMADERO» en [60, 0, 500, 160].

Misma disposición que panel-estacion (inferido: campamento-video.md lo lista entre las estaciones con el mismo panel), pero las coordenadas de «Crear» y ✕ son las MEDIDAS sobre captura nativa para el target craft-and-close-smoker. «Crear» sale en (1673, 983) aquí y en (1805, 983) en el vídeo de otras estaciones: ambos caen dentro del botón, sin contradicción. El título se recorta sin «• III», que cambia al mejorar.

| Elemento | Qué es | Dónde (px del móvil) | Lleva a |
| --- | --- | --- | --- |
| `titulo` | Palabra «AHUMADERO» (x 112-296, y 38-66) con el nivel «• III» a su derecha. | región [60, 0, 500, 160] | — |
| `crear` | Botón «Crear» (x 1197-2150, y 945-1022). Medido sobre captura limpia: una anotada desplazó el centro 132 px. | región [1197, 945, 953, 77]; toque (1673, 983) | `desconocida` |
| `acelerar` | Con una receta en marcha el botón de «Crear» pasa a «Acelerar» en el mismo sitio (inferido del panel genérico). **PELIGRO:** Gasta gemas. No pulsar nunca. | — | — |
| `cerrar` | Botón «CERRAR ✕» (✕ en x 2239-2272, y 43-76). | región [2239, 43, 33, 33]; toque (2255, 59) | `campamento-hud` |

**Fuentes:** `src/config/targets.js`, `data/flows/ahumadero.json`, `docs/research/campamento-video.md`.
