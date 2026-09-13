'use strict';

// Stream A del spec `overlay-config-mode`: el store por capas. Dos capas de la
// misma forma —repo (`src/config/targets.js`) y device (`data/targets.json`)—
// que se funden por campo sobre la unión de ids, más las funciones puras que
// gobiernan el espacio de ids y las transiciones de modo.
//
// Corre en Node 22: la norma de sintaxis de `test/rhino-compat.test.js` aplica
// a `src/` y `main.js`, no aquí.

const test = require('node:test');
const assert = require('node:assert/strict');

const { merge, sourceOf } = require('../src/core/target-store');
const { congelarProfundo } = require('./fixtures');

// --- fixtures locales -----------------------------------------------------
//
// La capa repo es una entrada completa con `fallback` (obligatorio ahí); la
// capa device es una capa de ajustes sobre un id del repo, o una entrada
// entera si el id es solo-device. `entradaGrabada()` de las fixtures
// compartidas es la entrada entera; aquí solo se necesita la forma repo.

function repoValido() {
  return {
    'close-loot-bag': {
      template: 'assets/templates/close-loot-bag@1080x2400.png',
      region: [648, 1320, 432, 480],
      threshold: 0.85,
      fallback: { x: 864, y: 1560, enabled: false },
    },
  };
}

// --- A1: merge ------------------------------------------------------------

test('merge: un registro device {mode} sobre un id del repo conserva el resto de campos', () => {
  const repo = repoValido();
  const device = { 'close-loot-bag': { mode: 'off' } };

  const fundido = merge(repo, device)['close-loot-bag'];

  assert.equal(fundido.mode, 'off', 'la capa device pisa el campo que declara');
  assert.equal(fundido.template, repo['close-loot-bag'].template);
  assert.deepEqual(fundido.region, repo['close-loot-bag'].region);
  assert.equal(fundido.threshold, 0.85);
  assert.deepEqual(fundido.fallback, { x: 864, y: 1560, enabled: false });
});

test('merge: un id solo-device entra entero', () => {
  const { entradaGrabada } = require('./fixtures');
  const entrada = entradaGrabada();
  const fundido = merge(repoValido(), { 'bolsa-de-loot': entrada });

  assert.deepEqual(fundido['bolsa-de-loot'], entrada);
  assert.ok(fundido['close-loot-bag'], 'el id del repo sigue estando');
});

test('merge: la unión de ids, no la intersección ni una sola capa', () => {
  const fundido = merge({ a: { threshold: 0.9 } }, { b: { mode: 'detect' } });
  assert.deepEqual(Object.keys(fundido).sort(), ['a', 'b']);
});

test('merge: capas ausentes o vacías no rompen', () => {
  assert.deepEqual(merge(undefined, undefined), {});
  assert.deepEqual(merge(repoValido(), undefined), repoValido());
  assert.deepEqual(merge(undefined, { a: { mode: 'off' } }), { a: { mode: 'off' } });
});

test('merge: ninguna capa se muta', () => {
  // Congelado profundo: si `merge` escribiera en una capa de entrada, el modo
  // estricto lanzaria en vez de dejar el efecto lateral suelto.
  const repo = congelarProfundo(repoValido());
  const device = congelarProfundo({ 'close-loot-bag': { mode: 'act' } });

  const fundido = merge(repo, device);
  fundido['close-loot-bag'].threshold = 0.1;

  assert.equal(repo['close-loot-bag'].threshold, 0.85, 'el fundido aliasa la capa repo');
  assert.equal(device['close-loot-bag'].mode, 'act');
});

test('merge: un id solo-repo no comparte registro con la capa repo', () => {
  const repo = repoValido();
  const fundido = merge(repo, {});
  fundido['close-loot-bag'].threshold = 0.1;
  assert.equal(repo['close-loot-bag'].threshold, 0.85);
});

// --- A1: sourceOf ---------------------------------------------------------

test("sourceOf: un id presente en la capa repo es 'repo'", () => {
  assert.equal(sourceOf('close-loot-bag', repoValido()), 'repo');
});

test("sourceOf: un id que no está en la capa repo es 'device'", () => {
  assert.equal(sourceOf('bolsa-de-loot', repoValido()), 'device');
});

test('sourceOf: sin capa repo todo es device (el origen se deriva, no se persiste)', () => {
  assert.equal(sourceOf('lo-que-sea', undefined), 'device');
  assert.equal(sourceOf('lo-que-sea', {}), 'device');
});

test("sourceOf: una clave heredada del prototipo no cuenta como 'repo'", () => {
  // `toString` existe en todo objeto por herencia; el store se indexa por ids
  // que vienen de texto del usuario y no puede confundir herencia con dato.
  assert.equal(sourceOf('toString', repoValido()), 'device');
});
