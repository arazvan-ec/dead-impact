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

  'dismiss-ad-banner': {
    template: 'assets/templates/dismiss-ad-banner@1080x2400.png',

    // PLACEHOLDER — sin calibrar en dispositivo. Acota el cuadrante superior
    // derecho, donde los banners de anuncio colocan su aspa de cierre; hay que
    // reajustarlo con una captura real del banner.
    region: [702, 96, 378, 384],

    threshold: 0.85,

    // PLACEHOLDER — centro de la region, no un punto medido. `enabled: false`
    // hasta calibrar: un tap a ciegas sobre un anuncio abre el anuncio.
    fallback: { x: 891, y: 288, enabled: false },
  },
};
