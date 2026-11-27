'use strict';

// `src/core/place.js` es la forma de un sitio: del nombre del owner a
// `{id, title, x, y}` y la validación que se repite antes de escribir el JSON.

const test = require('node:test');
const assert = require('node:assert/strict');
const place = require('../src/core/place');

test('fromName: título tal cual, id en kebab-case ASCII y la posición', () => {
  const r = place.fromName('  Fundición Norte ', { x: -23, y: 4.5 }, 'referencia.png@277x273');
  assert.deepEqual(r, {
    ok: true,
    place: { id: 'fundicion-norte', title: 'Fundición Norte', x: -23, y: 4.5, ref: 'referencia.png@277x273' },
  });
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
  assert.deepEqual(place.validate({ id: 'a', title: 'A', x: 0, y: 0, ref: 'referencia.png@277x273' }), { ok: true });
});

test('validate: lista cada fallo', () => {
  const r = place.validate({ id: '../x', title: '', x: 'a', y: NaN });
  assert.equal(r.ok, false);
  assert.equal(r.errors.length, 4);
  assert.equal(place.validate(null).ok, false);
  assert.equal(place.validate({ id: 'x'.repeat(33), title: 't', x: 0, y: 0, ref: 'r.png@1x1' }).ok, false);
});

test('refOf: fichero y tamaño de la imagen, y es lo que validate acepta', () => {
  const ref = place.refOf('referencia.png', { width: 277, height: 273 });
  assert.equal(ref, 'referencia.png@277x273');
  assert.deepEqual(place.validate({ id: 'a', title: 'A', x: 0, y: 0, ref: ref }), { ok: true });
});

test('validate: un sitio sin ref, o con una ref que no es fichero@AxB, no vale', () => {
  const base = { id: 'a', title: 'A', x: 0, y: 0 };
  [undefined, '', 'referencia.png', 'referencia.png@277', 'referencia.png@0x5', '../x.png@1x1', 7].forEach((ref) => {
    const r = place.validate(Object.assign({}, base, { ref: ref }));
    assert.equal(r.ok, false, JSON.stringify(ref));
    assert.match(r.errors.join(' '), /place\.ref/);
  });
});

test('nextName: sitio-<n> con la primera n libre desde 1', () => {
  assert.equal(place.nextName([]), 'sitio-1');
  assert.equal(place.nextName(['salida', 'al', 'k']), 'sitio-1');
  assert.equal(place.nextName(['sitio-1', 'sitio-2']), 'sitio-3');
  assert.equal(place.nextName(['sitio-1', 'sitio-3']), 'sitio-2');
  assert.equal(place.nextName(undefined), 'sitio-1');
});

test('nextName da siempre un id que fromName acepta tal cual', () => {
  const nombre = place.nextName(['sitio-1']);
  const r = place.fromName(nombre, { x: 1, y: 2 }, 'referencia.png@277x273');
  assert.equal(r.ok, true);
  assert.equal(r.place.id, nombre);
  assert.equal(r.place.title, nombre);
});
