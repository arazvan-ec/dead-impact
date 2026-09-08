# Plantillas de match (`assets/templates/`)

Aquí viven los PNG que `src/autojs/screen.js` pasa a `images.matchTemplate()`
para localizar un elemento en pantalla. Un PNG mal recortado es la causa más
probable de que una automatización «no vea» su botón, así que la convención no
es cosmética.

## Convención de nombre: `<id>@<WxH>.png`

- `<id>` — el id del target en `src/config/targets.js` (p. ej. `close-loot-bag`).
- `<WxH>` — la resolución **nativa del dispositivo con el que se recortó**, en
  píxeles y en el orden ancho×alto (p. ej. `1080x2400`).

Ejemplo: `close-loot-bag@1080x2400.png`.

El sufijo `@<WxH>` es el que hace auditable el recorte: si la plantilla se
recortó en un móvil de 1080x2400 y se usa en uno de 1440x3200, el match fallará
y el nombre del fichero dice por qué. `config-validate` comprueba que la ruta
declarada en el target termina en `@<W>x<H>.png`.

## Cómo se recorta

1. Captura la pantalla **en el propio dispositivo**, a resolución nativa
   (`captureScreen()` de AutoJS6, o la captura del sistema — no una foto ni una
   captura ya reescalada por una app de mensajería).
2. Recorta el elemento **sin reescalar**: nada de zoom, resize ni «ajustar a».
   Un solo píxel de interpolación baja la similitud del match.
3. Recorta ajustado al elemento y a lo que siempre lo acompaña. Evita meter
   dentro del recorte fondo del juego que cambia entre frames (animaciones,
   cifras, barras de vida): todo lo que varíe baja la similitud.
4. Guarda como PNG (sin pérdida; un JPEG introduce artefactos que penalizan el
   match) con el nombre de la convención.
5. Copia el fichero a `assets/templates/` del proyecto en el móvil.

## Coordenadas: los puntos de match son nativos

El punto que devuelve el match está ya en píxeles nativos del dispositivo y
**no se escala**. Lo que sí vive en `baseResolution` y se escala son las
coordenadas escritas a mano en `targets.js` (`region` y `fallback`). Por eso la
plantilla debe recortarse a resolución nativa: el motor de match no reescala
nada por ti.

## Ajustar el `threshold`

El umbral de cada target (`threshold`, 0–1) se fija leyendo el log: el runner
registra la `similarity` de cada frame con match. Arranca con el default del
plan (0.85), mira qué similitud da el elemento real en tu móvil y deja margen
por debajo del valor observado. El procedimiento completo está en
[`docs/DEVICE-SETUP.md`](../../docs/DEVICE-SETUP.md).
