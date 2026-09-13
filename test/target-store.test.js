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

// --- A2: slugify ----------------------------------------------------------
//
// La forma del id la fija `add-tap-task.md` §Rules regla 1 — kebab-case, 3–32,
// `^[a-z0-9]([a-z0-9-]*[a-z0-9])?$` — y es la MISMA para las dos capas: un id
// grabado en el móvil tiene que poder promocionarse a `targets.js` tal cual.

const { slugify, uniqueId, resolveId } = require('../src/core/target-store');

const FORMA_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

test('slugify: pasa a minúsculas y une las palabras con guiones', () => {
  assert.equal(slugify('Bolsa De Loot'), 'bolsa-de-loot');
});

test('slugify: quita los acentos en vez de comérselos', () => {
  // Sin plegado a ASCII, `Botón` daría `bot-n` y dos nombres distintos
  // colisionarían en el mismo id.
  assert.equal(slugify('Botón de acción'), 'boton-de-accion');
  assert.equal(slugify('Añadir más munición'), 'anadir-mas-municion');
  assert.equal(slugify('Ñü çedilla'), 'nu-cedilla');
});

test('slugify: los símbolos y los espacios de más colapsan en un solo guion', () => {
  assert.equal(slugify('cerrar   la  bolsa!!! (de loot)'), 'cerrar-la-bolsa-de-loot');
  assert.equal(slugify('x/y_z'), 'x-y-z');
});

test('slugify: no deja guiones en los bordes', () => {
  assert.equal(slugify('  --cerrar bolsa--  '), 'cerrar-bolsa');
  assert.equal(slugify('!cerrar!'), 'cerrar');
});

test('slugify: los dígitos se conservan', () => {
  assert.equal(slugify('Slot 2 del inventario'), 'slot-2-del-inventario');
});

test('slugify: recorta a 32 y no deja un guion colgando al recortar', () => {
  const largo = slugify('cerrar la bolsa de loot del animal cazado');
  assert.ok(largo.length <= 32, `${largo} mide ${largo.length}`);
  assert.ok(FORMA_ID.test(largo), `${largo} no casa con la forma del id`);
  // El corte cae justo en un separador: el guion no puede quedarse.
  assert.equal(slugify('abcdefghij klmnopqrst uvwxyzabc defg'), 'abcdefghij-klmnopqrst-uvwxyzabc');
});

test('slugify: lo que no deja ningún carácter usable da cadena vacía', () => {
  assert.equal(slugify('!!! ???'), '');
  assert.equal(slugify(''), '');
  assert.equal(slugify(undefined), '');
});

test('slugify: la salida siempre casa con la forma del id (o es vacía)', () => {
  ['Bolsa de loot', 'ÁÉÍÓÚ', '---a---', 'a b', '2 balas'].forEach((texto) => {
    const id = slugify(texto);
    assert.ok(id === '' || FORMA_ID.test(id), `slugify(${texto}) = '${id}'`);
  });
});

// --- A2: uniqueId ---------------------------------------------------------

test('uniqueId: si la base está libre, la base', () => {
  assert.equal(uniqueId('bolsa-de-loot', {}), 'bolsa-de-loot');
});

test('uniqueId: base ocupada → base-2, base-3…', () => {
  assert.equal(uniqueId('bolsa', { bolsa: {} }), 'bolsa-2');
  assert.equal(uniqueId('bolsa', { bolsa: {}, 'bolsa-2': {} }), 'bolsa-3');
  assert.equal(uniqueId('bolsa', { bolsa: {}, 'bolsa-2': {}, 'bolsa-3': {} }), 'bolsa-4');
});

test('uniqueId: acepta los tomados como lista además de como mapa', () => {
  // El llamador tiene la unión como mapa (`merge`) o como claves; pedirle una
  // conversión en cada llamada es una forma fácil de equivocarse.
  assert.equal(uniqueId('bolsa', ['bolsa', 'bolsa-2']), 'bolsa-3');
  assert.equal(uniqueId('bolsa', undefined), 'bolsa');
});

test('uniqueId: el sufijo no puede sacar el id de los 32 caracteres', () => {
  const base = 'abcdefghij-klmnopqrst-uvwxyzabc'; // 31
  const id = uniqueId(base, [base]);
  assert.ok(id.length <= 32, `${id} mide ${id.length}`);
  assert.ok(FORMA_ID.test(id), `${id} no casa con la forma del id`);
  assert.notEqual(id, base);
});

test('uniqueId: solo cuenta las claves propias de los tomados', () => {
  assert.equal(uniqueId('toString', {}), 'toString');
});

// --- A2: resolveId --------------------------------------------------------

test("resolveId: un id que no existe en ninguna capa es 'free'", () => {
  assert.deepEqual(
    resolveId('Bolsa de loot', repoValido(), {}),
    { id: 'bolsa-de-loot', status: 'free' }
  );
});

test("resolveId: un id de la capa repo es 'repo-conflict' (el flujo lo RECHAZA)", () => {
  // Salvaguarda §S: un id ya presente en el repo no se puede grabar. Grabarlo
  // pisaría una automatización calibrada con una capa device sin `fallback`.
  assert.deepEqual(
    resolveId('Close loot bag', repoValido(), {}),
    { id: 'close-loot-bag', status: 'repo-conflict' }
  );
});

test("resolveId: un id que solo está en la capa device es 'device-exists' (pide confirmar)", () => {
  assert.deepEqual(
    resolveId('Bolsa de loot', repoValido(), { 'bolsa-de-loot': { mode: 'detect' } }),
    { id: 'bolsa-de-loot', status: 'device-exists' }
  );
});

test('resolveId: el repo manda sobre el device cuando el id está en las dos', () => {
  // Confirmar el pisado del device no puede colarse por delante del rechazo.
  assert.equal(
    resolveId('Close loot bag', repoValido(), { 'close-loot-bag': { mode: 'off' } }).status,
    'repo-conflict'
  );
});

test('resolveId: reintentar con uniqueId sobre la unión sale del choque', () => {
  const repo = repoValido();
  const device = { 'bolsa-de-loot': { mode: 'detect' } };
  const primero = resolveId('Bolsa de loot', repo, device);
  assert.equal(primero.status, 'device-exists');

  const alternativo = uniqueId(primero.id, merge(repo, device));
  assert.equal(alternativo, 'bolsa-de-loot-2');
  assert.equal(resolveId(alternativo, repo, device).status, 'free');
});

test('resolveId: capas ausentes no rompen', () => {
  assert.deepEqual(resolveId('Bolsa de loot'), { id: 'bolsa-de-loot', status: 'free' });
});

// --- A3: toggleMode -------------------------------------------------------
//
// `toggleMode` es la ÚNICA dueña de la transición de modos, y la aplica quien
// tiene el store (`overlay.js`), no el panel: `src/autojs/` no puede requerir
// `src/core/`. Los estados inválidos —acción encendida con detector apagado—
// no existen por construcción, no por validación posterior.

const { toggleMode } = require('../src/core/target-store');

const TRANSICIONES = [
  // [modo actual, fila pulsada, modo resultante]
  ['off', 'detector', 'detect'],
  ['detect', 'detector', 'off'],
  ['act', 'detector', 'off'],
  ['act', 'action', 'detect'],
  ['off', 'action', 'act'],
  ['detect', 'action', 'act'],
];

TRANSICIONES.forEach((caso) => {
  test(`toggleMode: ${caso[0]} + ${caso[1]} → ${caso[2]}`, () => {
    assert.equal(toggleMode(caso[0], caso[1]), caso[2]);
  });
});

test('toggleMode: apagar el detector apaga también la acción', () => {
  // La salvaguarda que importa: con el detector apagado no hay match ni
  // máquina, así que un `act` superviviente sería una acción encendida sobre
  // un detector que no corre — el estado inválido que no debe existir.
  assert.equal(toggleMode('act', 'detector'), 'off');
});

test('toggleMode: encender la acción enciende el detector', () => {
  assert.notEqual(toggleMode('off', 'action'), 'off');
  assert.equal(toggleMode('off', 'action'), 'act');
});

test('toggleMode: nunca devuelve un modo fuera de off/detect/act', () => {
  const MODOS = ['off', 'detect', 'act'];
  MODOS.forEach((modo) => {
    ['detector', 'action'].forEach((fila) => {
      assert.ok(MODOS.indexOf(toggleMode(modo, fila)) !== -1, `${modo} + ${fila}`);
    });
  });
});

test("toggleMode: un modo ausente vale 'act', igual que en effective()", () => {
  // `mode` ausente ⇒ 'act' lo resuelve `effective`; si aquí valiera otra cosa,
  // la fila que el panel pinta y la que el watcher ejecuta discreparían.
  assert.equal(toggleMode(undefined, 'detector'), 'off');
  assert.equal(toggleMode(undefined, 'action'), 'detect');
});

test('toggleMode: una fila desconocida no cambia el modo', () => {
  assert.equal(toggleMode('detect', 'lo-que-sea'), 'detect');
});

// --- Job 6: la capa device no aporta `fallback`, por construcción -----------

test('merge descarta `fallback` de la capa device aunque el id sea del repo', () => {
  // `validate` decide la capa por el ID (`sourceOf`), así que un registro device
  // con el id de un target del repo contaba como repo y su `fallback` pasaba el
  // filtro entero: editar `data/targets.json` a mano encendía el tap a ciegas
  // por coordenadas sin haberlas calibrado, que es la salvaguarda mayor del
  // spec. Aquí se cierra por construcción; el aviso lo da el composition root.
  const repo = { bolsa: { template: 't.png', fallback: { x: 1, y: 2, enabled: false } } };
  const device = { bolsa: { mode: 'act', fallback: { x: 999, y: 999, enabled: true } } };

  const fundido = merge(repo, device);

  assert.deepEqual(fundido.bolsa.fallback, { x: 1, y: 2, enabled: false },
    'el fallback que sobrevive es el del repositorio, sin tocar');
  assert.equal(fundido.bolsa.mode, 'act', 'y el resto de la capa device sí pisa');
});

test('merge descarta `fallback` también de un id que solo existe en la capa device', () => {
  const fundido = merge({}, { grabada: { mode: 'detect', fallback: { x: 1, y: 2, enabled: true } } });

  assert.equal(Object.prototype.hasOwnProperty.call(fundido.grabada, 'fallback'), false);
  assert.deepEqual(fundido.grabada, { mode: 'detect' });
});

test('merge ignora las claves que no son un id sino una trampa del prototipo', () => {
  // Los ids de la capa device vienen de un JSON que se puede editar a mano, sin
  // pasar por `slugify`. `targets['__proto__'] = …` no crea una entrada: cambia
  // el prototipo del objeto y el registro desaparece del fundido en silencio.
  const fundido = merge({}, JSON.parse('{"__proto__": {"mode": "act"}, "buena": {"mode": "detect"}}'));

  assert.deepEqual(Object.keys(fundido), ['buena']);
  assert.equal(Object.prototype.mode, undefined, 'y nada se ha colado en el prototipo');
});
