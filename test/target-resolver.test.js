'use strict';

// A3 del plan close-loot-bag: `toTap` es geometría pura — traduce un ancla en
// un tap concreto (punto + duración). No decide *si* hay que tocar: el umbral
// y el fallback son política de la máquina de estados (Stream B).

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
    anchor: { x: 360, y: 800 },
    baseRes: BASE,
    deviceRes: DISPOSITIVO,
    jitterPx: 3,
    tapDurationMs: DURACION,
    rng: humanize.makeRng(1),
  };
  Object.keys(extra || {}).forEach((k) => { base[k] = extra[k]; });
  return base;
}

test('template no escala el ancla: los puntos de match ya vienen en px nativos', () => {
  const tap = resolver.toTap(entrada({ jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(tap.point, { x: 360, y: 800 });
});

test('template aplica jitter acotado por jitterPx', () => {
  const rng = humanize.makeRng(9);
  for (let i = 0; i < 1000; i += 1) {
    const tap = resolver.toTap(entrada({ rng: rng }));
    assert.ok(Math.abs(tap.point.x - 360) <= 3, 'dx fuera de rango: ' + (tap.point.x - 360));
    assert.ok(Math.abs(tap.point.y - 800) <= 3, 'dy fuera de rango: ' + (tap.point.y - 800));
    assert.equal(Number.isInteger(tap.point.x), true);
    assert.equal(Number.isInteger(tap.point.y), true);
  }
});

test('fallback escala el ancla de baseResolution a la del dispositivo', () => {
  const tap = resolver.toTap(entrada({ source: 'fallback', anchor: { x: 540, y: 1200 }, jitterPx: 0, rng: rngDe([0.5]) }));
  assert.deepEqual(tap.point, { x: 360, y: 800 });
});

test('fallback aplica el jitter después de escalar', () => {
  // rng: dx = min (-2), dy = max (+2), luego la duración
  const tap = resolver.toTap(entrada({
    source: 'fallback',
    anchor: { x: 540, y: 1200 },
    jitterPx: 2,
    rng: rngDe([0, CASI_UNO, 0]),
  }));
  assert.deepEqual(tap.point, { x: 358, y: 802 });
});

test('fallback en un dispositivo con la resolución base es la identidad', () => {
  const tap = resolver.toTap(entrada({
    source: 'fallback',
    anchor: { x: 540, y: 1200 },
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
  assert.deepEqual(args.anchor, { x: 360, y: 800 });
  assert.notEqual(tap.point, args.anchor);
});

test('lanza con un source desconocido o sin ancla', () => {
  assert.throws(() => resolver.toTap(entrada({ source: 'ocr' })));
  assert.throws(() => resolver.toTap(entrada({ source: undefined })));
  assert.throws(() => resolver.toTap(entrada({ anchor: null })));
});

test('lanza si la duración o la resolución no son usables', () => {
  assert.throws(() => resolver.toTap(entrada({ tapDurationMs: { min: 140, max: 60 } })));
  assert.throws(() => resolver.toTap(entrada({ tapDurationMs: null })));
  assert.throws(() => resolver.toTap(entrada({ source: 'fallback', deviceRes: { width: 0, height: 1600 } })));
});
