'use strict';

// Registro de targets de automatización, indexado por target-id. Schema
// canónico en `docs/flywheel-legacy/DATA.md`.
//
// Coordenadas (`region`, `fallback`) en la baseResolution de `settings.js`
// (1080x2400). `cooldownMs` y `fallbackAfterMisses` solo se declaran aquí si
// difieren del default.
//
// Añadir una automatización = una entrada aquí + su PNG en
// `assets/templates/<id>@<WxH>.png` + un fichero en `src/tasks/`.

module.exports = {
  'close-loot-bag': {
    template: 'assets/templates/close-loot-bag@1080x2400.png',

    // PLACEHOLDER — sin calibrar en dispositivo (Job 7). Acota el cuadrante
    // inferior derecho, donde aparece el cierre de la bolsa de loot; hay que
    // reajustarlo con una captura real antes de fiarse del recorte.
    region: [648, 1320, 432, 480],

    threshold: 0.85,

    // PLACEHOLDER — centro de la region, no un punto medido. `enabled: false`
    // es una salvaguarda del spec: el tap a ciegas por coordenadas no se
    // habilita hasta calibrarlo en el dispositivo.
    fallback: { x: 864, y: 1560, enabled: false },
  },

  // Ahumadero: con el panel abierto, pulsar «Crear» y luego «✕ CERRAR». El
  // disparador es el TÍTULO del panel y no el botón «Crear», que es el mismo en
  // todas las estaciones de fabricación: con «Crear» de plantilla, esta
  // automatización pulsaría en el taller y en la forja igual que en el ahumadero.
  'craft-and-close-smoker': {
    // Recorte de la palabra «AHUMADERO» (200x44), de una captura del dispositivo
    // a resolución nativa. Deja FUERA los indicadores de nivel que hay a su
    // derecha —«• III»—: cambian al mejorar la estación y hundirían el match.
    template: 'assets/templates/craft-and-close-smoker@2316x1080.png',

    // Esta entrada declara su PROPIA baseResolution porque el juego corre en
    // horizontal y todas sus coordenadas están medidas ahí. La de `settings.js`
    // es vertical (1080x2400): con ella, `scaleRect` multiplicaría x por 2,14 y
    // encogería y a la mitad, y tanto la región como los dos taps caerían en
    // cualquier sitio menos donde se midieron.
    baseResolution: { width: 2316, height: 1080 },

    // Franja superior izquierda, donde vive el título del panel. Medida sobre la
    // captura nativa del owner del 2026-09-17 (el título ocupa x 112-296,
    // y 38-66): el margen sobra por los cuatro lados para que un panel que abra
    // un pelo desplazado siga cayendo dentro.
    region: [60, 0, 500, 160],

    // MEDIDO en el móvil el 2026-11-26 (AutoJS6 6.8.0, log de la sesión PR-0):
    // con el panel abierto, 0.988 en las 10 detecciones; con el panel cerrado,
    // el mejor falso candidato da 0.612. 0.85 cae en medio con margen a los dos
    // lados, así que se queda: ahora es un valor medido, no el de serie.
    threshold: 0.85,

    // Los dos pasos, en píxeles del dispositivo (que es la baseResolution de
    // arriba), medidos sobre la captura nativa del owner: el botón «Crear» ocupa
    // x 1197-2150, y 945-1022, y la «✕» de cerrar x 2239-2272, y 43-76. Se pulsa
    // el centro de cada uno.
    //
    // La primera medida de «Crear» salió de una captura ANOTADA —el owner había
    // rodeado el botón con un círculo azul— y el trazo partió en dos la banda
    // blanca que la localiza: el centro se fue 132 px a la derecha. Seguía
    // dentro del botón de milagro. Medir sobre la imagen limpia es la diferencia
    // entre acertar y acertar por suerte.
    tapSequence: [
      { x: 1673, y: 983 },
      // 600 ms es lo que se espera ANTES de pulsar el cierre, para que el juego
      // registre el «Crear». SIN MEDIR: si el panel se cierra antes de que la
      // fabricación entre en cola, hay que subirlo.
      { x: 2255, y: 59, waitMs: 600 },
    ],

    // PLACEHOLDER — centro de la region, no un punto medido. `enabled: false` es
    // salvaguarda del spec, y aquí además no tendría sentido: el fallback pulsa
    // UN punto, y lo que hace falta son dos en orden.
    fallback: { x: 310, y: 80, enabled: false },
  },
};
