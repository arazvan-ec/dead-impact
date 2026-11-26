'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validate, validateRoute } = require('../src/core/flow-validate');

const TARGETS = new Set(['camp-a', 'camp-b']);

function nodo(extra) {
  return Object.assign({
    recognize: { kind: 'always' },
    action: { kind: 'none' },
    next: [],
    timeoutMs: 1000,
    onTimeout: 'abort',
  }, extra || {});
}

function flujo(cambios) {
  const base = {
    id: 'ronda',
    title: 'Ronda',
    start: 'a',
    limits: { maxRuntimeMs: 60000, maxSteps: 20 },
    nodes: {
      a: nodo({ recognize: { kind: 'template', target: 'camp-a' }, action: { kind: 'tap', at: 'match' }, next: ['b'] }),
      b: nodo({ recognize: { kind: 'template', target: 'camp-b' } }),
    },
  };
  return Object.assign(base, cambios || {});
}

function errores(f, targets, rutas) {
  const r = validate(f, targets === undefined ? TARGETS : targets, rutas);
  assert.equal(r.ok, false, 'debía rechazarse');
  return r.errors.join('\n');
}

test('un flujo bien formado pasa, con Set y con array de targets', () => {
  assert.deepEqual(validate(flujo(), TARGETS), { ok: true });
  assert.deepEqual(validate(flujo(), ['camp-a', 'camp-b']), { ok: true });
});

test('rechaza un start inexistente', () => {
  assert.match(errores(flujo({ start: 'zzz' })), /flow\.start "zzz"/);
});

test('rechaza un next colgante', () => {
  const f = flujo();
  f.nodes.a.next = ['b', 'fantasma'];
  assert.match(errores(f), /next apunta a "fantasma"/);
});

test('rechaza un onTimeout colgante, y uno que no sea abort ni nodo', () => {
  const f = flujo();
  f.nodes.a.onTimeout = 'fantasma';
  assert.match(errores(f), /onTimeout/);
  const g = flujo();
  delete g.nodes.a.onTimeout;
  assert.match(errores(g), /onTimeout/);
});

test('rechaza un nodo inalcanzable', () => {
  const f = flujo();
  f.nodes.huerfano = nodo();
  assert.match(errores(f), /huerfano: inalcanzable/);
});

test('un nodo alcanzable solo por onTimeout cuenta como alcanzable', () => {
  const f = flujo();
  f.nodes.rescate = nodo({ action: { kind: 'back' } });
  f.nodes.a.onTimeout = 'rescate';
  assert.deepEqual(validate(f, TARGETS), { ok: true });
});

test('rechaza template y features con target desconocido', () => {
  const f = flujo();
  f.nodes.b.recognize = { kind: 'template', target: 'nada' };
  assert.match(errores(f), /target "nada"/);
  const g = flujo();
  g.nodes.b.recognize = { kind: 'features', target: 'nada' };
  assert.match(errores(g), /target "nada"/);
  assert.match(errores(flujo(), new Set()), /no es un target conocido/);
});

test('rechaza un tap at match sobre un reconocedor always', () => {
  const f = flujo();
  f.nodes.a.recognize = { kind: 'always' };
  assert.match(errores(f), /no hay match/);
});

test('rechaza un tap at match en un nodo que se entra por onTimeout', () => {
  const f = flujo();
  f.nodes.rescate = nodo({ recognize: { kind: 'template', target: 'camp-b' }, action: { kind: 'tap', at: 'match' } });
  f.nodes.a.onTimeout = 'rescate';
  assert.match(errores(f), /onTimeout \(a\)/);
});

test('rechaza acciones mal formadas', () => {
  const malas = [
    { kind: 'volar' },
    { kind: 'tap', at: { x: 1 } },
    { kind: 'sequence', steps: [] },
    { kind: 'swipe', from: { x: 0, y: 0 }, to: { x: 1, y: 1 }, ms: 0 },
    { kind: 'walk', dir: { dx: 0, dy: 0 }, ms: 500 },
  ];
  malas.forEach((action) => {
    const f = flujo();
    f.nodes.b.action = action;
    assert.match(errores(f), /action/, JSON.stringify(action));
  });
});

test('acepta walk, swipe y sequence bien formados', () => {
  const f = flujo();
  f.nodes.b.action = { kind: 'walk', dir: { dx: 1, dy: 0 }, ms: 800 };
  assert.deepEqual(validate(f, TARGETS), { ok: true });
  f.nodes.b.action = { kind: 'swipe', from: { x: 1, y: 1 }, to: { x: 5, y: 5 }, ms: 300 };
  assert.deepEqual(validate(f, TARGETS), { ok: true });
  f.nodes.b.action = { kind: 'sequence', steps: [{ x: 1, y: 1, waitMs: 0 }, { x: 2, y: 2, waitMs: 200 }] };
  assert.deepEqual(validate(f, TARGETS), { ok: true });
});

test('exige limits positivos y timeoutMs donde el nodo espera', () => {
  assert.match(errores(flujo({ limits: { maxRuntimeMs: 0, maxSteps: 5 } })), /maxRuntimeMs/);
  assert.match(errores(flujo({ limits: undefined })), /flow\.limits/);
  const f = flujo();
  delete f.nodes.a.timeoutMs;
  assert.match(errores(f), /timeoutMs/);
});

test('un nodo terminal que no es start no necesita timeoutMs ni onTimeout', () => {
  const f = flujo();
  delete f.nodes.b.timeoutMs;
  delete f.nodes.b.onTimeout;
  assert.deepEqual(validate(f, TARGETS), { ok: true });
});

test('entradas que no son un flujo no lanzan', () => {
  assert.equal(validate(null, TARGETS).ok, false);
  assert.equal(validate(flujo({ nodes: {} }), TARGETS).ok, false);
  assert.equal(validate(flujo({ nodes: [] }), TARGETS).ok, false);
});

test('el validador no muta el flujo', () => {
  const f = flujo();
  const copia = JSON.parse(JSON.stringify(f));
  validate(f, TARGETS);
  assert.deepEqual(f, copia);
});

// --- rutas (PR-4a) ---------------------------------------------------------

const PASOS = [{ dir: { dx: 0, dy: -1 }, ms: 600 }, { dir: { dx: 1, dy: 1 }, ms: 300 }];

test('una acción route pasa si la ruta existe, con Set y con array', () => {
  const f = flujo();
  f.nodes.b.action = { kind: 'route', route: 'aparicion-fundicion' };
  assert.deepEqual(validate(f, TARGETS, ['aparicion-fundicion']), { ok: true });
  assert.deepEqual(validate(f, TARGETS, new Set(['aparicion-fundicion'])), { ok: true });
});

test('rechaza una acción route a una ruta que no existe, o sin lista de rutas', () => {
  const f = flujo();
  f.nodes.b.action = { kind: 'route', route: 'fantasma' };
  assert.match(errores(f, TARGETS, ['otra']), /route "fantasma" no es una ruta que exista/);
  assert.match(errores(f), /route "fantasma"/);
  f.nodes.b.action = { kind: 'route' };
  assert.match(errores(f, TARGETS, ['otra']), /route "undefined"/);
});

test('walks acepta pasos bien formados y rechaza los mal formados', () => {
  const f = flujo();
  f.nodes.b.action = { kind: 'walks', steps: PASOS };
  assert.deepEqual(validate(f, TARGETS), { ok: true });
  [
    { kind: 'walks', steps: [] },
    { kind: 'walks' },
    { kind: 'walks', steps: [{ dir: { dx: 0, dy: 0 }, ms: 300 }] },
    { kind: 'walks', steps: [{ dir: { dx: 1, dy: 0 }, ms: 0 }] },
    { kind: 'walks', steps: [{ dir: { dx: 1 }, ms: 300 }] },
    { kind: 'walks', steps: [null] },
  ].forEach((action) => {
    const g = flujo();
    g.nodes.b.action = action;
    assert.match(errores(g), /action walks/, JSON.stringify(action));
  });
});

test('validateRoute acepta una ruta bien formada', () => {
  assert.deepEqual(validateRoute({ id: 'aparicion-fundicion', title: 'Aparición → Fundición', steps: PASOS }), { ok: true });
});

test('validateRoute rechaza una ruta vacía, sin título o con un paso nulo', () => {
  const ok = { id: 'ruta-a', title: 'A', steps: PASOS };
  const malas = [
    [{ steps: [] }, /route\.steps/],
    [{ steps: undefined }, /route\.steps/],
    [{ steps: [{ dir: { dx: 0, dy: 0 }, ms: 300 }] }, /route\.steps/],
    [{ title: '' }, /route\.title/],
  ];
  malas.forEach(([cambio, patron]) => {
    const r = validateRoute(Object.assign({}, ok, cambio));
    assert.equal(r.ok, false, JSON.stringify(cambio));
    assert.match(r.errors.join('\n'), patron);
  });
  assert.equal(validateRoute(null).ok, false);
  assert.equal(validateRoute([]).ok, false);
});

test('validateRoute: el id es un nombre de fichero seguro', () => {
  ['', '../x', 'a/b', 'A', 'a b', '-a', 'a-', 'a.json', 'x'.repeat(33), 3, null].forEach((id) => {
    const r = validateRoute({ id: id, title: 'T', steps: PASOS });
    assert.equal(r.ok, false, JSON.stringify(id));
    assert.match(r.errors.join('\n'), /route\.id/);
  });
  ['ab', 'a', 'ruta-1', 'x'.repeat(32)].forEach((id) => {
    assert.deepEqual(validateRoute({ id: id, title: 'T', steps: PASOS }), { ok: true }, id);
  });
});
