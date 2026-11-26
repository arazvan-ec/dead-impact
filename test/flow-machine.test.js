'use strict';

// Casos de `src/core/flow-machine.js`: el flujo de prueba recorre tres
// edificios con frames simulados, y hay un caso por regla del plan (primer
// candidato, timeout, KILL, límites, terminal, abort).

const test = require('node:test');
const assert = require('node:assert/strict');

const machine = require('../src/core/flow-machine');
const { validate } = require('../src/core/flow-validate');
const { congelarProfundo } = require('./fixtures');

function nodo(extra) {
  return Object.assign({
    recognize: { kind: 'always' },
    action: { kind: 'none' },
    next: [],
    timeoutMs: 1000,
    onTimeout: 'abort',
  }, extra || {});
}

function plantilla(target) {
  return { kind: 'template', target: target };
}

// Camp (always) → para cada edificio: «disponible» (hacer y volver) o «vacío»
// (siguiente). El primer candidato es el de «disponible».
function flujoRonda(limits) {
  return {
    id: 'ronda',
    title: 'Ronda',
    start: 'camp',
    limits: limits || { maxRuntimeMs: 600000, maxSteps: 50 },
    nodes: {
      camp: nodo({ next: ['b1-listo', 'b1-vacio'] }),
      'b1-listo': nodo({ recognize: plantilla('b1-listo'), action: { kind: 'tap', at: 'match' }, next: ['b2-listo', 'b2-vacio'] }),
      'b1-vacio': nodo({ recognize: plantilla('b1-vacio'), action: { kind: 'back' }, next: ['b2-listo', 'b2-vacio'] }),
      'b2-listo': nodo({ recognize: plantilla('b2-listo'), action: { kind: 'tap', at: { x: 10, y: 20 } }, next: ['b3-listo', 'b3-vacio'] }),
      'b2-vacio': nodo({ recognize: plantilla('b2-vacio'), action: { kind: 'back' }, next: ['b3-listo', 'b3-vacio'] }),
      'b3-listo': nodo({ recognize: plantilla('b3-listo'), action: { kind: 'walk', dir: { dx: 1, dy: 0 }, ms: 700 }, next: ['fin'] }),
      'b3-vacio': nodo({ recognize: plantilla('b3-vacio'), action: { kind: 'back' }, next: ['fin'] }),
      fin: nodo({ recognize: plantilla('fin') }),
    },
  };
}

const TARGETS = ['b1-listo', 'b1-vacio', 'b2-listo', 'b2-vacio', 'b3-listo', 'b3-vacio', 'fin'];

function match(x) {
  return { point: { x: x, y: 5 }, similarity: 0.9 };
}

function frame(hits) {
  return { type: 'FRAME', hits: hits };
}

function tipos(effects) {
  return effects.map((e) => e.type + (e.id ? ':' + e.id : '') + (e.reason ? ':' + e.reason : ''));
}

// Aplica los eventos y devuelve el state final y todos los efectos.
function correr(flow, eventos, t0) {
  let state = machine.init(flow, t0 === undefined ? 0 : t0);
  let efectos = [];
  eventos.forEach(([event, now]) => {
    const r = machine.step(state, event, now);
    state = r.state;
    efectos = efectos.concat(r.effects);
  });
  return { state: state, effects: efectos };
}

test('el flujo de prueba es válido', () => {
  assert.deepEqual(validate(flujoRonda(), TARGETS), { ok: true });
});

test('init espera el start, candidates lo dice y no emite nada', () => {
  const s = machine.init(flujoRonda(), 0);
  assert.deepEqual(machine.candidates(s), ['camp']);
  assert.equal(s.stop, null);
});

test('recorre los tres edificios en orden con frames simulados', () => {
  const r = correr(flujoRonda(), [
    [frame({}), 0],
    [frame({ 'b1-listo': match(1) }), 100],
    [frame({ 'b2-vacio': match(2) }), 200],
    [frame({ 'b3-listo': match(3) }), 300],
    [frame({ fin: match(4) }), 400],
  ]);
  assert.deepEqual(tipos(r.effects), [
    'NODE:camp',
    'NODE:b1-listo', 'TAP',
    'NODE:b2-vacio', 'BACK',
    'NODE:b3-listo', 'WALK',
    'NODE:fin', 'STOP:done',
  ]);
  assert.equal(r.state.phase, 'DONE');
  assert.deepEqual(r.state.stop, { reason: 'done' });
  assert.equal(r.state.steps, 5);
});

test('gana el primer candidato en el orden de next, aunque el segundo también acierte', () => {
  let s = machine.init(flujoRonda(), 0);
  s = machine.step(s, frame({}), 0).state;
  assert.deepEqual(machine.candidates(s), ['b1-listo', 'b1-vacio']);
  const r = machine.step(s, frame({ 'b1-vacio': match(1), 'b1-listo': match(2) }), 10);
  assert.equal(r.state.nodeId, 'b1-listo');
  assert.deepEqual(r.effects[1], { type: 'TAP', at: 'match', match: match(2) });
});

test('un candidato con hit null no cuenta', () => {
  let s = machine.step(machine.init(flujoRonda(), 0), frame({}), 0).state;
  const r = machine.step(s, frame({ 'b1-listo': null, 'b1-vacio': match(1) }), 10);
  assert.equal(r.state.nodeId, 'b1-vacio');
});

test('un nodo entra una vez por step: un recognizer always no encadena dentro del mismo evento', () => {
  const flow = flujoRonda();
  const r = machine.step(machine.init(flow, 0), { type: 'TICK' }, 0);
  assert.deepEqual(tipos(r.effects), ['NODE:camp']);
  assert.equal(r.state.nodeId, 'camp');
});

test('TICK sin hits no avanza un nodo con plantilla, solo corre el reloj', () => {
  let s = machine.step(machine.init(flujoRonda(), 0), { type: 'TICK' }, 0).state;
  const r = machine.step(s, { type: 'TICK' }, 500);
  assert.equal(r.state, s);
  assert.deepEqual(r.effects, []);
});

test('timeout: lleva al nodo onTimeout y lo entra sin reconocerlo', () => {
  const flow = flujoRonda();
  flow.nodes['camp'].onTimeout = 'rescate';
  flow.nodes.rescate = nodo({ action: { kind: 'back' } });
  let s = machine.step(machine.init(flow, 0), frame({}), 0).state;
  const antes = machine.step(s, frame({}), 999);
  assert.deepEqual(antes.effects, []);
  const r = machine.step(s, frame({}), 1000);
  assert.deepEqual(tipos(r.effects), ['NODE:rescate', 'BACK', 'STOP:done']);
});

test('timeout con abort: STOP abort', () => {
  let s = machine.step(machine.init(flujoRonda(), 0), frame({}), 0).state;
  const r = machine.step(s, frame({}), 1000);
  assert.deepEqual(r.effects, [{ type: 'STOP', reason: 'abort' }]);
  assert.deepEqual(r.state.stop, { reason: 'abort' });
});

test('un hit en el mismo instante del timeout gana al timeout', () => {
  let s = machine.step(machine.init(flujoRonda(), 0), frame({}), 0).state;
  const r = machine.step(s, frame({ 'b1-listo': match(1) }), 1000);
  assert.equal(r.state.nodeId, 'b1-listo');
});

test('el start que nunca se reconoce aborta tras su timeoutMs', () => {
  const flow = flujoRonda();
  flow.nodes.camp.recognize = plantilla('b1-listo');
  const s = machine.init(flow, 50);
  assert.deepEqual(machine.step(s, frame({}), 1049).effects, []);
  assert.deepEqual(machine.step(s, frame({}), 1050).effects, [{ type: 'STOP', reason: 'abort' }]);
});

test('KILL para desde cualquier nodo, incluido antes del primero', () => {
  const eventos = [
    [frame({}), 0],
    [frame({ 'b1-listo': match(1) }), 10],
    [frame({ 'b2-listo': match(2) }), 20],
  ];
  for (let n = 0; n <= eventos.length; n += 1) {
    const previo = correr(flujoRonda(), eventos.slice(0, n));
    const r = machine.step(previo.state, { type: 'KILL' }, 30);
    assert.deepEqual(r.effects, [{ type: 'STOP', reason: 'killed' }], 'tras ' + n + ' eventos');
    assert.deepEqual(machine.candidates(r.state), []);
  }
});

test('KILL gana a un hit del mismo instante y DONE absorbe lo posterior', () => {
  const s = machine.init(flujoRonda(), 0);
  const r = machine.step(s, { type: 'KILL' }, 0);
  assert.equal(r.state.nodeId, null);
  const despues = machine.step(r.state, frame({ camp: match(1) }), 5);
  assert.equal(despues.state, r.state);
  assert.deepEqual(despues.effects, []);
});

test('maxSteps: tras entrar el último nodo permitido, el siguiente evento para', () => {
  const flow = flujoRonda({ maxRuntimeMs: 600000, maxSteps: 2 });
  const r = correr(flow, [
    [frame({}), 0],
    [frame({ 'b1-listo': match(1) }), 10],
    [frame({ 'b2-listo': match(2) }), 20],
  ]);
  assert.deepEqual(tipos(r.effects), ['NODE:camp', 'NODE:b1-listo', 'TAP', 'STOP:maxSteps']);
  assert.deepEqual(r.state.stop, { reason: 'maxSteps' });
});

test('maxRuntimeMs: para con su propio motivo, aunque haya un hit esperando', () => {
  const flow = flujoRonda({ maxRuntimeMs: 500, maxSteps: 50 });
  const s = machine.step(machine.init(flow, 0), frame({}), 0).state;
  const r = machine.step(s, frame({ 'b1-listo': match(1) }), 500);
  assert.deepEqual(r.effects, [{ type: 'STOP', reason: 'maxRuntimeMs' }]);
});

test('nodo terminal: ejecuta su acción y luego STOP done', () => {
  const flow = flujoRonda();
  flow.nodes.fin.action = { kind: 'back' };
  const r = correr(flow, [
    [frame({}), 0],
    [frame({ 'b1-vacio': match(1) }), 1],
    [frame({ 'b2-vacio': match(1) }), 2],
    [frame({ 'b3-vacio': match(1) }), 3],
    [frame({ fin: match(1) }), 4],
  ]);
  assert.deepEqual(tipos(r.effects.slice(-3)), ['NODE:fin', 'BACK', 'STOP:done']);
});

test('un flujo de un solo nodo always termina en el primer evento', () => {
  const flow = { id: 'x', title: 'x', start: 'a', limits: { maxRuntimeMs: 10, maxSteps: 5 }, nodes: { a: nodo() } };
  const r = machine.step(machine.init(flow, 0), { type: 'TICK' }, 0);
  assert.deepEqual(tipos(r.effects), ['NODE:a', 'STOP:done']);
});

test('sequence se expande a SLEEP + TAP por paso, sin SLEEP cuando waitMs es 0', () => {
  const flow = flujoRonda();
  flow.nodes.camp.action = { kind: 'sequence', steps: [{ x: 1, y: 2, waitMs: 0 }, { x: 3, y: 4, waitMs: 250 }] };
  const r = machine.step(machine.init(flow, 0), { type: 'TICK' }, 0);
  assert.deepEqual(r.effects.slice(1), [
    { type: 'TAP', at: { x: 1, y: 2 } },
    { type: 'SLEEP', ms: 250 },
    { type: 'TAP', at: { x: 3, y: 4 } },
  ]);
});

test('swipe y walk viajan tal cual: la máquina no calcula coordenadas del joystick', () => {
  const flow = flujoRonda();
  flow.nodes.camp.action = { kind: 'swipe', from: { x: 1, y: 1 }, to: { x: 9, y: 9 }, ms: 300 };
  assert.deepEqual(machine.step(machine.init(flow, 0), { type: 'TICK' }, 0).effects[1],
    { type: 'SWIPE', from: { x: 1, y: 1 }, to: { x: 9, y: 9 }, ms: 300 });
  const walk = { kind: 'walk', dir: { dx: -1, dy: 0.5 }, ms: 600 };
  flow.nodes.camp.action = walk;
  assert.deepEqual(machine.step(machine.init(flow, 0), { type: 'TICK' }, 0).effects[1],
    { type: 'WALK', dir: { dx: -1, dy: 0.5 }, ms: 600 });
});

test('walks emite un WALK por paso, en orden y tal cual se grabó', () => {
  const flow = flujoRonda();
  const steps = [
    { dir: { dx: 0, dy: -1 }, ms: 600 },
    { dir: { dx: 1, dy: 0 }, ms: 300 },
    { dir: { dx: 1, dy: 1 }, ms: 1000 },
  ];
  flow.nodes.camp.action = { kind: 'walks', steps: steps };
  const efectos = machine.step(machine.init(flow, 0), { type: 'TICK' }, 0).effects;
  assert.deepEqual(efectos.slice(1), [
    { type: 'WALK', dir: { dx: 0, dy: -1 }, ms: 600 },
    { type: 'WALK', dir: { dx: 1, dy: 0 }, ms: 300 },
    { type: 'WALK', dir: { dx: 1, dy: 1 }, ms: 1000 },
  ]);
});

test('una acción route sin resolver lanza (fail-closed): la máquina solo camina walks', () => {
  const flow = flujoRonda();
  flow.nodes.camp.action = { kind: 'route', route: 'aparicion-fundicion' };
  assert.throws(() => machine.step(machine.init(flow, 0), { type: 'TICK' }, 0), /ruta "aparicion-fundicion" sin resolver/);
});

test('tap en match sin match lanza (fail-closed)', () => {
  const flow = flujoRonda();
  flow.nodes.camp.action = { kind: 'tap', at: 'match' };
  assert.throws(() => machine.step(machine.init(flow, 0), { type: 'TICK' }, 0), /pulsa el match/);
});

test('step no muta su entrada: state y flujo congelados', () => {
  const flow = congelarProfundo(flujoRonda());
  let s = congelarProfundo(machine.init(flow, 0));
  const eventos = [
    [frame({}), 0],
    [frame({ 'b1-listo': match(1) }), 10],
    [frame({ 'b2-vacio': match(2) }), 20],
    [frame({ 'b3-listo': match(3) }), 30],
    [frame({ fin: match(4) }), 40],
  ];
  eventos.forEach(([event, now]) => {
    s = congelarProfundo(machine.step(s, congelarProfundo(event), now).state);
  });
  assert.equal(s.phase, 'DONE');
});
