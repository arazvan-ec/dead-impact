'use strict';

// Geometría pura: convierte un ancla en el tap concreto que ejecutará el
// runner. Deliberadamente sin política — decidir *si* hay que tocar (umbral de
// similitud, cuándo cae al fallback) es de la máquina de estados. Aquí solo se
// responde: dado este ancla, ¿en qué píxel y durante cuántos ms.
//
// Requiere solo hermanos de este directorio, como el resto de `src/core/`.

const scaling = require('./scaling');
const humanize = require('./humanize');

// `template`: el punto viene del match sobre la captura, ya en px nativos del
// dispositivo — escalarlo lo movería fuera del botón.
// `fallback`: son las coordenadas escritas a mano en `targets.js`, en
// `baseResolution`, así que hay que traducirlas.
function anclaEnPantalla(source, anchor, baseRes, deviceRes) {
  if (source === 'template') return { x: anchor.x, y: anchor.y };
  if (source === 'fallback') return scaling.scalePoint(anchor, baseRes, deviceRes);
  throw new Error("target-resolver: source desconocido: " + source);
}

function toTap(args) {
  if (!args) throw new Error('target-resolver: faltan argumentos');
  if (!args.anchor) throw new Error('target-resolver: falta anchor');
  const duracion = args.tapDurationMs;
  if (!duracion) throw new Error('target-resolver: falta tapDurationMs');

  const enPantalla = anclaEnPantalla(args.source, args.anchor, args.baseRes, args.deviceRes);

  // El orden importa: jitter (x, y) y después la duración. Es lo que hace que
  // una semilla reproduzca el tap entero en un test.
  const point = humanize.jitter(enPantalla, args.jitterPx, args.rng);
  const durationMs = humanize.randInt(duracion.min, duracion.max, args.rng);

  return { point: point, durationMs: durationMs };
}

module.exports = { toTap: toTap };
