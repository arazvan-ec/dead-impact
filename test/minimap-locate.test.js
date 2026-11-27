'use strict';

// `src/core/minimap-locate.js` decide, con lo que halló cada trozo del minimapa,
// si hay posición. Es puro, así que se prueba con los números que midió la sonda
// del móvil (2026-11-27): dos trozos coinciden al píxel casi siempre y una vez
// discreparon 8 px. Lo que no puede pasar es que ese caso dé una posición.

const test = require('node:test');
const assert = require('node:assert/strict');
const { locate } = require('../src/core/minimap-locate');
const ajustes = require('../src/config/settings');

const TOL = 3;

test('dos trozos que coinciden dan su media, con el signo tal cual (subir es y negativa)', () => {
  const r = locate([{ x: 2, y: -23 }, { x: 3, y: -22 }, null], TOL);
  assert.deepEqual(r, { ok: true, x: 2.5, y: -22.5, agree: 2 });
});

test('la tolerancia es ±3 en cada eje: 3 coincide, 4 no', () => {
  assert.equal(locate([{ x: 0, y: 0 }, { x: 3, y: 3 }, null], TOL).ok, true);
  assert.equal(locate([{ x: 0, y: 0 }, { x: -3, y: 0 }, null], TOL).ok, true);
  assert.equal(locate([{ x: 0, y: 0 }, { x: 4, y: 0 }, null], TOL).ok, false);
  assert.equal(locate([{ x: 0, y: 0 }, { x: 0, y: 4 }, null], TOL).ok, false);
  assert.equal(locate([{ x: 0, y: 0 }, { x: 0, y: -4 }, null], TOL).ok, false);
});

test('la discrepancia de 8 px de la sonda no da posición, y el motivo enseña los dos valores', () => {
  const r = locate([{ x: 23, y: -1 }, { x: 31, y: 4 }, null], TOL);
  assert.equal(r.ok, false);
  assert.match(r.reason, /no coinciden/);
  assert.match(r.reason, /\(23, -1\)/);
  assert.match(r.reason, /\(31, 4\)/);
});

test('con tres trozos, el que discrepa 8 px se ignora y manda la pareja', () => {
  const r = locate([{ x: 23, y: -1 }, { x: 31, y: 4 }, { x: 24, y: -1 }], TOL);
  assert.deepEqual(r, { ok: true, x: 23.5, y: -1, agree: 2 });
});

test('tres que coinciden entran los tres, con la media a la décima', () => {
  const r = locate([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 1, y: 1 }], TOL);
  assert.deepEqual(r, { ok: true, x: 0.7, y: 0.3, agree: 3 });
});

test('A~B y B~C pero A y C a 5 px: no se aceptan los tres, solo una pareja', () => {
  const r = locate([{ x: 0, y: 0 }, { x: 3, y: 0 }, { x: 5, y: 0 }], TOL);
  assert.equal(r.ok, true);
  assert.equal(r.agree, 2);
  assert.deepEqual([r.x, r.y], [1.5, 0]);
});

test('ningún trozo encontrado: sin posición y dice cuántos trozos eran', () => {
  const r = locate([null, null, null], TOL);
  assert.equal(r.ok, false);
  assert.match(r.reason, /ningún trozo encontrado de 3/);
});

test('un solo trozo encontrado no basta, aunque sea perfecto', () => {
  const r = locate([null, { x: 5, y: 5 }, null], TOL);
  assert.equal(r.ok, false);
  assert.match(r.reason, /solo 1 trozo encontrado de 3/);
});

test('lo que no es un {x, y} numérico cuenta como no encontrado', () => {
  const r = locate([{ x: NaN, y: 1 }, undefined, { x: 'a', y: 2 }, { x: 4, y: 4 }], TOL);
  assert.equal(r.ok, false);
  assert.match(r.reason, /solo 1 trozo/);
  assert.equal(locate('no es una lista', TOL).ok, false);
});

test('no muta lo que recibe', () => {
  const entrada = [{ x: 1, y: 2 }, { x: 2, y: 2 }, null];
  const copia = JSON.parse(JSON.stringify(entrada));
  locate(entrada, TOL);
  assert.deepEqual(entrada, copia);
});

// --- Los trozos de settings ---------------------------------------------------
//
// La tabla de alcance del comentario de `settings.minimap` es una afirmación
// sobre números: aquí se recalcula, para que el comentario no pueda mentir si
// alguien mueve un trozo.

const M = ajustes.minimap;
const MARGEN = 15;
const FLECHA = { x: 138, y: 136 };

// Hasta dónde puede desplazarse el personaje en cada sentido antes de que el
// trozo se salga de una referencia del tamaño de UN minimapa, con margen.
function alcance(t) {
  return {
    izq: t.x - MARGEN,
    der: M.rect.w - t.w - t.x - MARGEN,
    arr: t.y - MARGEN,
    abajo: M.rect.h - t.h - t.y - MARGEN,
  };
}

function segundoMejor(sentido) {
  return M.patches.map((t) => alcance(t)[sentido]).sort((a, b) => b - a)[1];
}

test('settings: tres trozos de 80x80 dentro del minimapa y ninguno sobre la flecha', () => {
  assert.equal(M.patches.length, 3);
  M.patches.forEach((t) => {
    assert.deepEqual([t.w, t.h], [80, 80]);
    assert.ok(t.x >= 0 && t.y >= 0 && t.x + t.w <= M.rect.w && t.y + t.h <= M.rect.h, 'dentro del minimapa');
    const cercaX = FLECHA.x > t.x - 12 && FLECHA.x < t.x + t.w + 12;
    const cercaY = FLECHA.y > t.y - 12 && FLECHA.y < t.y + t.h + 12;
    assert.ok(!(cercaX && cercaY), `el trozo (${t.x}, ${t.y}) tapa la flecha del personaje`);
  });
});

test('settings: las constantes medidas en el móvil no se han movido', () => {
  assert.deepEqual(M.rect, { x: 108, y: 32, w: 277, h: 273 });
  assert.deepEqual(M.screen, { width: 2316, height: 1080 });
  assert.deepEqual([M.findThreshold, M.findLevel, M.agreeTolerancePx], [0.7, 0, 3]);
  assert.deepEqual(M.patches.slice(0, 2).map((t) => [t.x, t.y]), [[30, 60], [150, 150]]);
});

test('settings: la tabla de alcance del comentario es la que dan los trozos', () => {
  assert.deepEqual(M.patches.map(alcance), [
    { izq: 15, der: 152, arr: 45, abajo: 118 },
    { izq: 135, der: 32, arr: 135, abajo: 28 },
    { izq: 85, der: 82, arr: 15, abajo: 148 },
  ]);
  assert.deepEqual(
    ['izq', 'der', 'arr', 'abajo'].map(segundoMejor),
    [85, 82, 45, 118],
    'hasta ahí coinciden al menos dos trozos con 15 px de margen en cada sentido',
  );
});
