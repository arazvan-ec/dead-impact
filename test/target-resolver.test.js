'use strict';

// A3 del plan close-loot-bag: `toTap` es geometría pura — traduce un ancla en
// un tap concreto (punto + duración). No decide *si* hay que tocar: el umbral
// y el fallback son política de la máquina de estados (Stream B).
//
// C2 (overlay-config-mode §Tap grabado): lo que decide el escalado es
// `anchor.space`, no `source`. Son dos ejes distintos y `tapAt` los separa —
// ancla en `baseResolution` como el fallback, pero es un tap con evidencia como
// el template—. `source` sigue llegando en los args porque el log lo imprime
// (`main.js:41`), pero aquí ya no decide nada: los casos de siempre siguen
// verdes con el `space` que les corresponde.

const test = require('node:test');
const assert = require('node:assert/strict');
const resolver = require('../src/core/target-resolver');
const humanize = require('../src/core/humanize');

const BASE = { width: 1080, height: 2400 };
const DISPOSITIVO = { width: 720, height: 1600 };
const DURACION = { min: 60, max: 140 };
const CASI_UNO = 1 - Number.EPSILON;

function rngDe(valores) {
  let i = 0;
  return function () {
    const v = valores[Math.min(i, valores.length - 1)];
    i += 1;
    return v;
  };
}

function entrada(extra) {
  const base = {
    source: 'template',
    anchor: { x: 360, y: 800, space: 'device' },
    baseRes: BASE,
    deviceRes: DISPOSITIVO,
    jitterPx: 3,
    tapDurationMs: DURACION,
    rng: humanize.makeRng(1),
  };
  Object.keys(extra || {}).forEach((k) => { base[k] = extra[k]; });
  return base;
}

test('space device no escala el ancla: los puntos de match ya vienen en px nativos', () => {
  const tap = resolver.toTap(entrada({ jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(tap.point, { x: 360, y: 800 });
});

test('space device aplica jitter acotado por jitterPx', () => {
  const rng = humanize.makeRng(9);
  for (let i = 0; i < 1000; i += 1) {
    const tap = resolver.toTap(entrada({ rng: rng }));
    assert.ok(Math.abs(tap.point.x - 360) <= 3, 'dx fuera de rango: ' + (tap.point.x - 360));
    assert.ok(Math.abs(tap.point.y - 800) <= 3, 'dy fuera de rango: ' + (tap.point.y - 800));
    assert.equal(Number.isInteger(tap.point.x), true);
    assert.equal(Number.isInteger(tap.point.y), true);
  }
});

test('space base escala el ancla de baseResolution a la del dispositivo', () => {
  const tap = resolver.toTap(entrada({ source: 'fallback', anchor: { x: 540, y: 1200, space: 'base' }, jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(tap.point, { x: 360, y: 800 });
});

test('space base aplica el jitter después de escalar', () => {
  // rng: dx = min (-2), dy = max (+2), luego la duración
  const tap = resolver.toTap(entrada({
    source: 'fallback',
    anchor: { x: 540, y: 1200, space: 'base' },
    jitterPx: 2,
    rng: rngDe([0, CASI_UNO, 0]),
  }));
  assert.deepEqual(tap.point, { x: 358, y: 802 });
});

test('space base en un dispositivo con la resolución base es la identidad', () => {
  const tap = resolver.toTap(entrada({
    source: 'fallback',
    anchor: { x: 540, y: 1200, space: 'base' },
    deviceRes: BASE,
    jitterPx: 0,
    rng: rngDe([0.5]),
  }));
  assert.deepEqual(tap.point, { x: 540, y: 1200 });
});

test('durationMs cae en [min, max], extremos incluidos', () => {
  assert.equal(resolver.toTap(entrada({ jitterPx: 0, rng: rngDe([0]) })).durationMs, 60);
  assert.equal(resolver.toTap(entrada({ jitterPx: 0, rng: rngDe([CASI_UNO]) })).durationMs, 140);
  const rng = humanize.makeRng(4);
  for (let i = 0; i < 1000; i += 1) {
    const d = resolver.toTap(entrada({ rng: rng })).durationMs;
    assert.equal(Number.isInteger(d), true);
    assert.ok(d >= 60 && d <= 140, 'duración fuera de rango: ' + d);
  }
});

test('consume el rng en orden: jitter x, jitter y, duración', () => {
  const tap = resolver.toTap(entrada({ jitterPx: 1, rng: rngDe([0, CASI_UNO, CASI_UNO]) }));
  assert.deepEqual(tap, { point: { x: 359, y: 801 }, durationMs: 140 });
});

test('es determinista: la misma semilla da el mismo tap', () => {
  const uno = resolver.toTap(entrada({ rng: humanize.makeRng(77) }));
  const otro = resolver.toTap(entrada({ rng: humanize.makeRng(77) }));
  assert.deepEqual(uno, otro);
});

test('no muta la entrada ni el ancla', () => {
  const args = entrada({ jitterPx: 3, rng: humanize.makeRng(2) });
  Object.freeze(args);
  Object.freeze(args.anchor);
  const tap = resolver.toTap(args);
  assert.deepEqual(args.anchor, { x: 360, y: 800, space: 'device' });
  assert.notEqual(tap.point, args.anchor);
});

test('C2: lanza con un space desconocido, ausente o sin ancla', () => {
  assert.throws(() => resolver.toTap(entrada({ anchor: { x: 1, y: 2, space: 'ocr' } })), /space/);
  assert.throws(() => resolver.toTap(entrada({ anchor: { x: 1, y: 2 } })), /space/);
  assert.throws(() => resolver.toTap(entrada({ anchor: { x: 1, y: 2, space: 'template' } })), /space/);
  assert.throws(() => resolver.toTap(entrada({ anchor: null })));
});

test('C2: `source` ya no decide el escalado — el mismo ancla da el mismo tap con cualquier source', () => {
  // La garantia que hace de `tapAt` un ancla mas y no un caso especial: un
  // punto grabado llega con source 'template' (hubo hit) y space 'base', y se
  // escala igual que el del fallback. Si `source` siguiera decidiendo, este
  // punto no se escalaria y el tap caeria fuera del boton en otro movil.
  const grabado = { x: 540, y: 1200, space: 'base' };
  const comoTemplate = resolver.toTap(entrada({ source: 'template', anchor: grabado, jitterPx: 0, rng: rngDe([0.5]) }));
  const comoFallback = resolver.toTap(entrada({ source: 'fallback', anchor: grabado, jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(comoTemplate.point, { x: 360, y: 800 }, 'tapAt se escala aunque el source sea template');
  assert.deepEqual(comoTemplate, comoFallback);
  // Y al reves: un punto de match no se escala lleve el source que lleve.
  const nativo = { x: 360, y: 800, space: 'device' };
  assert.deepEqual(
    resolver.toTap(entrada({ source: 'fallback', anchor: nativo, jitterPx: 0, rng: rngDe([0.5]) })).point,
    { x: 360, y: 800 }
  );
});

test('C2: sin `source` en los args el tap sale igual', () => {
  const conSource = resolver.toTap(entrada({ jitterPx: 0, rng: rngDe([0.5]) }));
  const sinSource = resolver.toTap(entrada({ source: undefined, jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(sinSource, conSource);
});

test('lanza si la duración o la resolución no son usables', () => {
  assert.throws(() => resolver.toTap(entrada({ tapDurationMs: { min: 140, max: 60 } })));
  assert.throws(() => resolver.toTap(entrada({ tapDurationMs: null })));
  assert.throws(() => resolver.toTap(entrada({ anchor: { x: 540, y: 1200, space: 'base' }, deviceRes: { width: 0, height: 1600 } })));
});
