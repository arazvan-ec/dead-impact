'use strict';

// Registro de targets de automatización, indexado por target-id. Schema
// canónico en `.claude/flywheel/DATA.md`.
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
    // PLACEHOLDER — el PNG lo recorta el owner en el móvil (regla 4 del
    // contrato). El sufijo es la resolución del juego, que va en HORIZONTAL.
    template: 'assets/templates/craft-and-close-smoker@2316x1080.png',

    // Esta entrada declara su PROPIA baseResolution porque el juego corre en
    // horizontal y todas sus coordenadas están medidas ahí. La de `settings.js`
    // es vertical (1080x2400): con ella, `scaleRect` multiplicaría x por 2,14 y
    // encogería y a la mitad, y tanto la región como los dos taps caerían en
    // cualquier sitio menos donde se midieron.
    baseResolution: { width: 2316, height: 1080 },

    // Franja superior izquierda, donde vive el título del panel. Medida sobre la
    // captura del owner del 2026-09-17 (el título ocupa x 112-295, y 38-66): el
    // margen sobra por los cuatro lados para que un panel que abra un pelo
    // desplazado siga cayendo dentro.
    region: [60, 0, 500, 160],

    // Default del contrato: el umbral solo se toca con un `similarity` medido en
    // el móvil (paso 10 de DEVICE-SETUP). Este target lo va a necesitar: detrás
    // del título hay mundo del juego atenuado, que cambia entre aperturas.
    threshold: 0.85,

    // Los dos pasos, en coordenadas de la baseResolution de arriba. Salen de la
    // captura del owner (2048x955) reescaladas a 2316x1080: «Crear» es el botón
    // blanco de abajo a la derecha y «✕» el cierre de arriba del todo.
    //
    // PLACEHOLDER — medidas sobre una captura que pasó por el chat, no sobre el
    // dispositivo: la proporción se conserva, pero la primera pasada en `dryRun`
    // es la que lo confirma, y el log dice el punto exacto de cada tap.
    tapSequence: [
      { x: 1805, y: 983 },
      // PLACEHOLDER — 600 ms es lo que se espera ANTES de pulsar el cierre, para
      // que el juego registre el «Crear». Sin medir: si el panel se cierra antes
      // de que la fabricación entre en cola, hay que subirlo.
      { x: 2255, y: 59, waitMs: 600 },
    ],

    // PLACEHOLDER — centro de la region, no un punto medido. `enabled: false` es
    // salvaguarda del spec, y aquí además no tendría sentido: el fallback pulsa
    // UN punto, y lo que hace falta son dos en orden.
    fallback: { x: 310, y: 80, enabled: false },
  },
};
