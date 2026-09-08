'use strict';

// A1 del plan close-loot-bag: `scalePoint`/`scaleRect` traducen coordenadas
// escritas en `baseResolution` a la resolución real del dispositivo.

const test = require('node:test');
const assert = require('node:assert/strict');
const scaling = require('../src/core/scaling');

const BASE = { width: 1080, height: 2400 };

test('scalePoint es la identidad cuando el dispositivo es la resolución base', () => {
  assert.deepEqual(scaling.scalePoint({ x: 540, y: 1200 }, BASE, { width: 1080, height: 2400 }), { x: 540, y: 1200 });
});

test('scalePoint escala por eje de forma independiente', () => {
  // 720/1080 = 2/3 en x; 1600/2400 = 2/3 en y
  assert.deepEqual(scaling.scalePoint({ x: 540, y: 1200 }, BASE, { width: 720, height: 1600 }), { x: 360, y: 800 });
  // ejes con factores distintos: x ×2, y ×0.5
  assert.deepEqual(scaling.scalePoint({ x: 100, y: 400 }, BASE, { width: 2160, height: 1200 }), { x: 200, y: 200 });
});

test('scalePoint redondea a entero', () => {
  const p = scaling.scalePoint({ x: 1, y: 1 }, BASE, { width: 720, height: 1600 });
  assert.deepEqual(p, { x: 1, y: 1 });
  assert.equal(Number.isInteger(p.x), true);
  assert.equal(Number.isInteger(p.y), true);
  // 5 × 2/3 = 3.33… → 3 ; 7 × 2/3 = 4.66… → 5
  assert.deepEqual(scaling.scalePoint({ x: 5, y: 7 }, BASE, { width: 720, height: 1600 }), { x: 3, y: 5 });
});

test('scaleRect escala origen y tamaño, y devuelve enteros', () => {
  assert.deepEqual(scaling.scaleRect([300, 600, 480, 300], BASE, { width: 1080, height: 2400 }), [300, 600, 480, 300]);
  assert.deepEqual(scaling.scaleRect([300, 600, 480, 300], BASE, { width: 720, height: 1600 }), [200, 400, 320, 200]);
  scaling.scaleRect([5, 7, 5, 7], BASE, { width: 720, height: 1600 }).forEach((n) => {
    assert.equal(Number.isInteger(n), true);
  });
});

test('lanza si alguna dimensión es ≤ 0', () => {
  assert.throws(() => scaling.scalePoint({ x: 1, y: 1 }, { width: 0, height: 2400 }, { width: 720, height: 1600 }));
  assert.throws(() => scaling.scalePoint({ x: 1, y: 1 }, BASE, { width: 720, height: 0 }));
  assert.throws(() => scaling.scalePoint({ x: 1, y: 1 }, BASE, { width: -720, height: 1600 }));
  assert.throws(() => scaling.scaleRect([1, 1, 1, 1], { width: 1080, height: -1 }, { width: 720, height: 1600 }));
});

test('scaleRect exige un rect de 4 números', () => {
  assert.throws(() => scaling.scaleRect([1, 2, 3], BASE, { width: 720, height: 1600 }));
});
