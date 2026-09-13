'use strict';

// Geometría pura: convierte un ancla en el tap concreto que ejecutarán el
// runner y el watcher. Deliberadamente sin política — decidir *si* hay que
// tocar (umbral de similitud, cuándo cae al fallback) es de la máquina de
// estados. Aquí solo se responde: dado este ancla, ¿en qué píxel y durante
// cuántos ms.
//
// Requiere solo hermanos de este directorio, como el resto de `src/core/`.

const scaling = require('./scaling');
const humanize = require('./humanize');

// El escalado lo decide el ESPACIO del ancla, no el origen del tap. Son dos
// ejes distintos y `tapAt` los separa: un punto grabado en el movil ancla en
// `baseResolution` como el fallback, pero es un tap con evidencia como el
// template (plan de overlay-config-mode, §Tap grabado). Con `source` decidiendo
// aqui, un `tapAt` no se escalaria y en otro movil caeria fuera del boton.
//
// `'device'`: el punto viene del match sobre la captura, ya en px nativos del
// dispositivo — escalarlo lo movería fuera del botón.
// `'base'`: coordenadas escritas en `baseResolution` —las del fallback en
// `targets.js` y las de un `tapAt` grabado—, así que hay que traducirlas.
function anclaEnPantalla(anchor, baseRes, deviceRes) {
  if (anchor.space === 'device') return { x: anchor.x, y: anchor.y };
  if (anchor.space === 'base') return scaling.scalePoint(anchor, baseRes, deviceRes);
  throw new Error('target-resolver: anchor.space desconocido: ' + anchor.space);
}

// `args.source` sigue llegando —el log lo imprime (`main.js:41`)— pero aquí no
// decide nada.
function toTap(args) {
  if (!args) throw new Error('target-resolver: faltan argumentos');
  if (!args.anchor) throw new Error('target-resolver: falta anchor');
  const duracion = args.tapDurationMs;
  if (!duracion) throw new Error('target-resolver: falta tapDurationMs');

  const enPantalla = anclaEnPantalla(args.anchor, args.baseRes, args.deviceRes);

  // El orden importa: jitter (x, y) y después la duración. Es lo que hace que
  // una semilla reproduzca el tap entero en un test.
  const point = humanize.jitter(enPantalla, args.jitterPx, args.rng);
  const durationMs = humanize.randInt(duracion.min, duracion.max, args.rng);

  return { point: point, durationMs: durationMs };
}

module.exports = { toTap: toTap };
