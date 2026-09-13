'use strict';

// Tabla de casos de `src/core/recorder-machine.js` — la maquina PURA de la
// grabacion, gemela de `task-machine.js`. Las reglas 1-6 y su orden de
// evaluacion estan en `.claude/flywheel/specs/overlay-config-mode.plan.md`
// §Contratos entre streams → `src/core/recorder-machine.js`; aqui hay un caso
// por regla, no ejemplos sueltos.
//
// La maquina no conoce el store: el id llega DENTRO del evento `NAME`, que lo
// trae ya resuelto por el adaptador (`target-store.resolveId`).

const test = require('node:test');
const assert = require('node:assert/strict');

const machine = require('../src/core/recorder-machine');
const { settingsFalsos, entradaGrabada, congelarProfundo } = require('./fixtures');

// Fases no terminales, en el orden del contrato. `DONE` y `CANCELLED` quedan
// fuera a proposito: absorben eventos, y por eso se prueban aparte.
const FASES = ['IDLE', 'PICK_TRIGGER', 'CAPTURING', 'PICK_ACTION', 'ASK_VERIFY', 'ASK_NAME', 'SAVING'];

// Estado arbitrario a partir de `init`, para entrar directo al caso a probar.
function state(extra, over) {
  return Object.assign(machine.init(settingsFalsos(over)), extra || {});
}

const CANCEL = { type: 'CANCEL' };
const START = { type: 'START' };

// --- B1: init y regla 1 ----------------------------------------------------

test('init deja el estado inicial de IDLE', () => {
  const ajustes = settingsFalsos();
  const s = machine.init(ajustes);
  // `settings` viaja en el state por el mismo motivo que `cfg` en
  // `task-machine`: el contrato fija `step(state, event)` sin tercer argumento
  // y las reglas 2 y 5 leen `minRectPx`, `regionMarginPx` y `defaultThreshold`.
  // Anotado en el PR (contrato que no encajaba, no lo cambio).
  assert.deepEqual(s, {
    settings: ajustes,
    phase: 'IDLE',
    rect: null,
    origin: null,
    actionPoint: null,
    verify: null,
    frame: null,
    entry: null,
  });
});

test('regla 1: START abre PICK_TRIGGER sin efectos', () => {
  const r = machine.step(machine.init(settingsFalsos()), START);
  assert.equal(r.state.phase, 'PICK_TRIGGER');
  assert.deepEqual(r.effects, []);
});

test('regla 1: START solo actua en IDLE', () => {
  FASES.filter((fase) => fase !== 'IDLE').forEach((fase) => {
    const s = state({ phase: fase });
    const r = machine.step(s, START);
    assert.equal(r.state.phase, fase, `START no debe mover ${fase}`);
    assert.deepEqual(r.effects, [], `START no debe emitir efectos en ${fase}`);
  });
});

test('regla 1: CANCEL en CADA fase no terminal → CANCELLED con SHOW_OVERLAY', () => {
  FASES.forEach((fase) => {
    const r = machine.step(state({ phase: fase }), CANCEL);
    assert.equal(r.state.phase, 'CANCELLED', `CANCEL desde ${fase}`);
    assert.deepEqual(r.effects, [{ type: 'SHOW_OVERLAY' }], `efectos al cancelar desde ${fase}`);
  });
});

test('regla 1: DONE y CANCELLED absorben CUALQUIER evento sin efectos', () => {
  const eventos = [
    START,
    CANCEL,
    { type: 'DOWN', x: 10, y: 20 },
    { type: 'MOVE', x: 30, y: 40 },
    { type: 'UP', x: 500, y: 900 },
    { type: 'CAPTURED', frame: { width: 1080, height: 2400 } },
    { type: 'ACTION', point: null },
    { type: 'VERIFY', gone: true },
    { type: 'NAME', text: 'Bolsa de loot', id: 'bolsa-de-loot' },
    { type: 'NAME_REJECTED', reason: 'repo' },
    { type: 'SELFTEST', ok: true, similarity: 0.99 },
    { type: 'DESCONOCIDO' },
  ];
  ['DONE', 'CANCELLED'].forEach((fase) => {
    eventos.forEach((evento) => {
      const s = state({ phase: fase });
      const r = machine.step(s, evento);
      assert.equal(r.state.phase, fase, `${fase} absorbe ${evento.type}`);
      assert.deepEqual(r.effects, [], `${fase} no emite efectos con ${evento.type}`);
      assert.equal(r.state, s, `${fase} devuelve el mismo state con ${evento.type}`);
    });
  });
});

test('regla 1: un evento desconocido no mueve ninguna fase ni emite efectos', () => {
  FASES.forEach((fase) => {
    const r = machine.step(state({ phase: fase }), { type: 'DESCONOCIDO' });
    assert.equal(r.state.phase, fase);
    assert.deepEqual(r.effects, []);
  });
});
