'use strict';

// Tabla de casos de `src/core/task-machine.js` — la máquina es la DUEÑA de la
// política: decide hit, fallback y verify a partir de `cfg`. Las reglas 1–5
// están en `.claude/flywheel/specs/close-loot-bag.plan.md` §Reglas de la
// máquina; aquí hay un caso por regla y un caso por `reason` del verify, no
// ejemplos sueltos.

const test = require('node:test');
const assert = require('node:assert/strict');

const machine = require('../src/core/task-machine');

// cfg con la forma que produce `effective()` (Stream C). Los tests lo ajustan
// por campos; nunca dependen de defaults implícitos de la máquina.
function cfg(extra) {
  const base = {
    template: 'assets/templates/close-loot-bag@1080x2400.png',
    region: [0, 0, 1080, 2400],
    threshold: 0.85,
    fallback: { enabled: false, x: 900, y: 300 },
    fallbackAfterMisses: 8,
    verify: 'target-gone',
    stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 },
    cooldownMs: 800,
    scanIntervalMs: 400,
    fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
  };
  return Object.assign(base, extra || {});
}

// Estado arbitrario a partir de `init`, para entrar directo al caso a probar.
function state(c, extra) {
  return Object.assign(machine.init(c, 0), extra || {});
}

function frame(match, diff) {
  return { type: 'FRAME', match: match, diff: diff === undefined ? null : diff };
}

const TICK = { type: 'TICK' };

function hitAt(x, y) {
  return { point: { x: x, y: y }, similarity: 0.9 };
}

test('init deja el estado inicial de SCAN', () => {
  const c = cfg();
  const s = machine.init(c, 1000);
  // `cfg` viaja en el state: el contrato fija `step(state, event, now)` sin
  // cuarto argumento y la máquina es la dueña de la política, así que la única
  // forma de que `step` vea la configuración sin mutar nada es que `init` la
  // guarde. Anotado en el PR (contrato que no encajaba, no lo cambio).
  assert.deepEqual(s, {
    cfg: c,
    phase: 'SCAN',
    taps: 0,
    misses: 0,
    startedAt: 1000,
    noise: [],
    pendingSource: null,
    lastVerify: null,
    stop: null,
  });
});

test('regla 1: cada stop dispara con su reason y deja DONE', () => {
  const c = cfg();
  const casos = [
    {
      nombre: 'maxRuntimeMs',
      estado: state(c, {}),
      now: c.stops.maxRuntimeMs,
      reason: 'maxRuntimeMs',
    },
    {
      nombre: 'maxConsecutiveMisses',
      estado: state(c, { misses: c.stops.maxConsecutiveMisses }),
      now: 0,
      reason: 'maxConsecutiveMisses',
    },
    {
      nombre: 'maxTaps',
      estado: state(c, { taps: c.stops.maxTaps }),
      now: 0,
      reason: 'maxTaps',
    },
  ];
  casos.forEach((caso) => {
    [TICK, frame(null), frame(hitAt(10, 10))].forEach((evento) => {
      const r = machine.step(caso.estado, evento, caso.now);
      assert.equal(r.state.phase, 'DONE', `${caso.nombre} / ${evento.type}`);
      assert.deepEqual(r.state.stop, { reason: caso.reason }, caso.nombre);
      assert.deepEqual(r.actions, [{ type: 'STOP', reason: caso.reason }], caso.nombre);
    });
  });
});

test('regla 1: el stop de runtime se evalúa justo en el límite, no antes', () => {
  const c = cfg();
  const s = machine.init(c, 100);
  const antes = machine.step(s, TICK, 100 + c.stops.maxRuntimeMs - 1);
  assert.equal(antes.state.phase, 'SCAN');
  assert.equal(antes.state.stop, null);
  const justo = machine.step(s, TICK, 100 + c.stops.maxRuntimeMs);
  assert.deepEqual(justo.state.stop, { reason: 'maxRuntimeMs' });
});

test('regla 1: con varios stops a la vez gana runtime, luego misses, luego taps', () => {
  const c = cfg();
  const todos = state(c, {
    misses: c.stops.maxConsecutiveMisses,
    taps: c.stops.maxTaps,
  });
  assert.equal(machine.step(todos, TICK, c.stops.maxRuntimeMs).state.stop.reason, 'maxRuntimeMs');
  assert.equal(machine.step(todos, TICK, 0).state.stop.reason, 'maxConsecutiveMisses');
  const soloTaps = state(c, { taps: c.stops.maxTaps });
  assert.equal(machine.step(soloTaps, TICK, 0).state.stop.reason, 'maxTaps');
});

test('regla 1: DONE absorbe cualquier evento sin acciones ni cambios', () => {
  const c = cfg();
  const done = state(c, { phase: 'DONE', stop: { reason: 'maxTaps' }, taps: 3 });
  [TICK, frame(null), frame(hitAt(10, 10), 0.5)].forEach((evento) => {
    const r = machine.step(done, evento, 1234);
    assert.deepEqual(r.actions, [], evento.type);
    assert.deepEqual(r.state, done, evento.type);
  });
});

test('regla 2: TICK solo duerme y no toca misses ni noise', () => {
  const c = cfg({ fallback: { enabled: true, x: 900, y: 300 } });
  ['SCAN', 'COOLDOWN'].forEach((phase) => {
    const s = state(c, { phase: phase, misses: 4, noise: [0.01, 0.02], pendingSource: phase === 'COOLDOWN' ? 'template' : null });
    const r = machine.step(s, TICK, 500);
    assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], phase);
    assert.equal(r.state.phase, phase, phase);
    assert.equal(r.state.misses, 4, phase);
    assert.deepEqual(r.state.noise, [0.01, 0.02], phase);
    assert.equal(r.state.pendingSource, s.pendingSource, phase);
  });
});
