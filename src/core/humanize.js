'use strict';

// Aleatoriedad inyectable: quien llama pasa el `rng` (`() → [0,1)`). En
// producción es `Math.random`; en los tests, `makeRng(seed)`, para que un tap
// concreto se pueda reproducir en un test. JS puro, sin globals de AutoJS6.

// Multiplicación de 32 bits con truncado, como Math.imul. Rhino (el motor de
// AutoJS6) es ES5 + extras y no garantiza Math.imul, así que va a mano.
function mul32(a, b) {
  const ah = (a >>> 16) & 0xffff;
  const al = a & 0xffff;
  const bh = (b >>> 16) & 0xffff;
  const bl = b & 0xffff;
  return ((al * bl) + ((((ah * bl) + (al * bh)) << 16) >>> 0)) | 0;
}

// mulberry32: generador de 32 bits, una sola palabra de estado. Suficiente
// para humanizar un tap y, sobre todo, determinista.
function makeRng(seed) {
  if (typeof seed !== 'number' || !isFinite(seed)) throw new Error('humanize: seed debe ser un numero: ' + seed);
  let estado = seed >>> 0;
  return function () {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = mul32(t ^ (t >>> 15), t | 1);
    t = t ^ (t + mul32(t ^ (t >>> 7), t | 61));
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Entero en [min, max], los dos extremos incluidos.
function randInt(min, max, rng) {
  if (typeof rng !== 'function') throw new Error('humanize: randInt necesita un rng');
  if (typeof min !== 'number' || typeof max !== 'number' || !isFinite(min) || !isFinite(max)) {
    throw new Error('humanize: randInt con limites no numericos: ' + min + '..' + max);
  }
  if (min > max) throw new Error('humanize: randInt con min > max: ' + min + ' > ' + max);
  const n = min + Math.floor(rng() * (max - min + 1));
  // Un rng que devolviera exactamente 1 (fuera de contrato) se saldría del rango.
  return Math.min(n, max);
}

// Desplaza el punto como mucho `maxPx` en cada eje. Consume siempre dos
// valores del rng —primero x, luego y— para que la secuencia sea predecible.
function jitter(point, maxPx, rng) {
  if (!point) throw new Error('humanize: falta point');
  if (typeof maxPx !== 'number' || !isFinite(maxPx) || maxPx < 0) {
    throw new Error('humanize: maxPx debe ser >= 0: ' + maxPx);
  }
  const tope = Math.floor(maxPx);
  const dx = randInt(-tope, tope, rng);
  const dy = randInt(-tope, tope, rng);
  return { x: Math.round(point.x) + dx, y: Math.round(point.y) + dy };
}

module.exports = { makeRng: makeRng, randInt: randInt, jitter: jitter };
