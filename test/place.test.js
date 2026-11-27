'use strict';

// `src/core/place.js` es la forma de un sitio: del nombre del owner a
// `{id, title, x, y}` y la validación que se repite antes de escribir el JSON.

const test = require('node:test');
const assert = require('node:assert/strict');
const place = require('../src/core/place');

test('fromName: título tal cual, id en kebab-case ASCII y la posición', () => {
  const r = place.fromName('  Fundición Norte ', { x: -23, y: 4.5 });
  assert.deepEqual(r, { ok: true, place: { id: 'fundicion-norte', title: 'Fundición Norte', x: -23, y: 4.5 } });
});

test('fromName: vacío, solo espacios o no-texto se rechazan con motivo', () => {
  [null, undefined, '', '   ', 42].forEach((nombre) => {
    const r = place.fromName(nombre, { x: 0, y: 0 });
    assert.equal(r.ok, false);
    assert.equal(r.reason, 'sin nombre');
  });
});

test('fromName: un nombre sin letras ni números no da id', () => {
  const r = place.fromName('¡¡¡???', { x: 0, y: 0 });
  assert.equal(r.ok, false);
  assert.match(r.reason, /nombre no válido/);
});

test('fromName: «../x» no puede salirse de la carpeta', () => {
  const r = place.fromName('../x/y', { x: 0, y: 0 });
  assert.equal(r.ok, true);
  assert.match(r.place.id, /^[a-z0-9-]+$/);
});

test('validate: acepta un sitio bien formado, también en (0, 0)', () => {
  assert.deepEqual(place.validate({ id: 'a', title: 'A', x: 0, y: 0 }), { ok: true });
});

test('validate: lista cada fallo', () => {
  const r = place.validate({ id: '../x', title: '', x: 'a', y: NaN });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 3);
  assert.equal(place.validate(null).ok, false);
  assert.equal(place.validate({ id: 'x'.repeat(33), title: 't', x: 0, y: 0 }).ok, false);
});
