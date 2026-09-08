'use strict';

// A2 del plan close-loot-bag: aleatoriedad inyectable. Producción usa
// Math.random; los tests usan `makeRng(seed)` para que el tap sea reproducible.

const test = require('node:test');
const assert = require('node:assert/strict');
const humanize = require('../src/core/humanize');

// rng falso: devuelve en orden los valores dados y luego se queda en el último.
function rngDe(valores) {
  let i = 0;
  return function () {
    const v = valores[Math.min(i, valores.length - 1)];
    i += 1;
    return v;
  };
}

const CASI_UNO = 1 - Number.EPSILON;

test('makeRng es determinista para la misma semilla', () => {
  const a = humanize.makeRng(42);
  const b = humanize.makeRng(42);
  const primera = [];
  const segunda = [];
  for (let i = 0; i < 20; i += 1) {
    primera.push(a());
    segunda.push(b());
  }
  assert.deepEqual(primera, segunda);
});

test('makeRng da secuencias distintas para semillas distintas', () => {
  const a = humanize.makeRng(1);
  const b = humanize.makeRng(2);
  assert.notEqual(a(), b());
});

test('makeRng devuelve valores en [0, 1)', () => {
  const rng = humanize.makeRng(7);
  for (let i = 0; i < 500; i += 1) {
    const v = rng();
    assert.equal(typeof v, 'number');
    assert.ok(v >= 0 && v < 1, 'fuera de [0,1): ' + v);
  }
});

test('makeRng no repite el mismo valor una y otra vez', () => {
  const rng = humanize.makeRng(3);
  const vistos = {};
  for (let i = 0; i < 100; i += 1) vistos[rng()] = true;
  assert.ok(Object.keys(vistos).length > 90);
});

test('randInt es inclusivo en los dos extremos', () => {
  assert.equal(humanize.randInt(60, 140, rngDe([0])), 60);
  assert.equal(humanize.randInt(60, 140, rngDe([CASI_UNO])), 140);
  assert.equal(humanize.randInt(-3, 3, rngDe([0])), -3);
  assert.equal(humanize.randInt(-3, 3, rngDe([CASI_UNO])), 3);
  assert.equal(humanize.randInt(5, 5, rngDe([0.5])), 5);
});

test('randInt reparte uniformemente y nunca sale del rango', () => {
  const rng = humanize.makeRng(11);
  const vistos = {};
  for (let i = 0; i < 2000; i += 1) {
    const n = humanize.randInt(60, 140, rng);
    assert.equal(Number.isInteger(n), true);
    assert.ok(n >= 60 && n <= 140, 'fuera de rango: ' + n);
    vistos[n] = true;
  }
  assert.equal(Object.keys(vistos).length, 81);
});

test('randInt lanza si min > max o si rng no es una función', () => {
  assert.throws(() => humanize.randInt(140, 60, rngDe([0])));
  assert.throws(() => humanize.randInt(60, 140, null));
});

test('jitter desplaza el punto como mucho maxPx en cada eje', () => {
  const rng = humanize.makeRng(23);
  for (let i = 0; i < 2000; i += 1) {
    const p = humanize.jitter({ x: 500, y: 1200 }, 3, rng);
    assert.equal(Number.isInteger(p.x), true);
    assert.equal(Number.isInteger(p.y), true);
    assert.ok(Math.abs(p.x - 500) <= 3, 'dx fuera de rango: ' + (p.x - 500));
    assert.ok(Math.abs(p.y - 1200) <= 3, 'dy fuera de rango: ' + (p.y - 1200));
  }
});

test('jitter consume dos valores del rng: primero x, luego y', () => {
  assert.deepEqual(humanize.jitter({ x: 100, y: 200 }, 3, rngDe([0, CASI_UNO])), { x: 97, y: 203 });
  assert.deepEqual(humanize.jitter({ x: 100, y: 200 }, 3, rngDe([CASI_UNO, 0])), { x: 103, y: 197 });
});

test('jitter con maxPx 0 devuelve el mismo punto', () => {
  assert.deepEqual(humanize.jitter({ x: 100, y: 200 }, 0, humanize.makeRng(1)), { x: 100, y: 200 });
});

test('jitter alcanza los dos extremos y el centro de la ventana', () => {
  const rng = humanize.makeRng(5);
  const desplazamientos = {};
  for (let i = 0; i < 2000; i += 1) desplazamientos[humanize.jitter({ x: 0, y: 0 }, 3, rng).x] = true;
  [-3, -2, -1, 0, 1, 2, 3].forEach((d) => {
    assert.ok(desplazamientos[d], 'nunca salió el desplazamiento ' + d);
  });
});

test('jitter redondea el punto de partida y lanza si maxPx es negativo', () => {
  assert.deepEqual(humanize.jitter({ x: 10.4, y: 20.6 }, 0, humanize.makeRng(1)), { x: 10, y: 21 });
  assert.throws(() => humanize.jitter({ x: 1, y: 1 }, -1, humanize.makeRng(1)));
});
