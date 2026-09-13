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

// --- B2: reglas 2-3, el arrastre del disparador ----------------------------

function enPickTrigger(extra, over) {
  return state(Object.assign({ phase: 'PICK_TRIGGER' }, extra || {}), over);
}

function arrastre(desde, hasta, over) {
  let s = enPickTrigger({}, over);
  s = machine.step(s, { type: 'DOWN', x: desde[0], y: desde[1] }).state;
  s = machine.step(s, { type: 'MOVE', x: hasta[0], y: hasta[1] }).state;
  return machine.step(s, { type: 'UP', x: hasta[0], y: hasta[1] });
}

test('regla 2: DOWN fija el origen y deja un rectangulo degenerado, sin efectos', () => {
  const r = machine.step(enPickTrigger(), { type: 'DOWN', x: 672, y: 1344 });
  assert.deepEqual(r.state.origin, { x: 672, y: 1344 });
  assert.deepEqual(r.state.rect, [672, 1344, 0, 0]);
  assert.equal(r.state.phase, 'PICK_TRIGGER');
  assert.deepEqual(r.effects, []);
});

test('regla 2: MOVE actualiza el rectangulo de vista previa sin efectos', () => {
  const s = machine.step(enPickTrigger(), { type: 'DOWN', x: 672, y: 1344 }).state;
  const r = machine.step(s, { type: 'MOVE', x: 1056, y: 1776 });
  assert.deepEqual(r.state.rect, [672, 1344, 384, 432]);
  assert.equal(r.state.phase, 'PICK_TRIGGER');
  assert.deepEqual(r.effects, []);
});

test('regla 2: MOVE y UP sin DOWN previo no hacen nada', () => {
  [{ type: 'MOVE', x: 10, y: 10 }, { type: 'UP', x: 10, y: 10 }].forEach((evento) => {
    const s = enPickTrigger();
    const r = machine.step(s, evento);
    assert.equal(r.state, s, `${evento.type} sin origen`);
    assert.deepEqual(r.effects, []);
  });
});

test('regla 2: UP normaliza el rectangulo en los CUATRO sentidos del arrastre', () => {
  // El mismo rectangulo [672, 1344, 384, 432] dibujado desde sus cuatro
  // esquinas. El sentido que se olvida es hacia arriba/izquierda, y produce
  // anchos o altos negativos que llegan hasta el recorte.
  const esperado = [672, 1344, 384, 432];
  const sentidos = [
    ['abajo-derecha', [672, 1344], [1056, 1776]],
    ['abajo-izquierda', [1056, 1344], [672, 1776]],
    ['arriba-derecha', [672, 1776], [1056, 1344]],
    ['arriba-izquierda', [1056, 1776], [672, 1344]],
  ];
  sentidos.forEach((caso) => {
    const r = arrastre(caso[1], caso[2]);
    assert.deepEqual(r.state.rect, esperado, `arrastre ${caso[0]}`);
    assert.ok(r.state.rect[2] > 0 && r.state.rect[3] > 0, `w y h positivos en ${caso[0]}`);
    assert.equal(r.state.phase, 'CAPTURING', `arrastre ${caso[0]} captura`);
  });
});

test('regla 2: un lado por debajo de minRectPx se queda en PICK_TRIGGER con TOAST y SIN capturar', () => {
  // Un toque suelto y los dos rectangulos que solo fallan por un lado: sin esta
  // puerta cualquier tap en el picker dispara una captura.
  const finos = [
    ['toque suelto', [500, 900], [500, 900]],
    ['ancho corto', [500, 900], [523, 1000]],
    ['alto corto', [500, 900], [600, 923]],
    ['corto hacia arriba-izquierda', [523, 1000], [500, 900]],
  ];
  finos.forEach((caso) => {
    const r = arrastre(caso[1], caso[2]);
    assert.equal(r.state.phase, 'PICK_TRIGGER', `caso ${caso[0]}`);
    assert.equal(r.effects.length, 1, `caso ${caso[0]}: solo el TOAST`);
    assert.equal(r.effects[0].type, 'TOAST', `caso ${caso[0]}`);
    assert.ok(typeof r.effects[0].text === 'string' && r.effects[0].text.length > 0, `caso ${caso[0]}: TOAST con texto`);
    assert.equal(
      r.effects.filter((e) => e.type === 'CAPTURE').length,
      0,
      `caso ${caso[0]}: no captura`
    );
    // El intento fallido no deja rastro: el siguiente arrastre empieza limpio.
    assert.equal(r.state.rect, null, `caso ${caso[0]}: rect limpio`);
    assert.equal(r.state.origin, null, `caso ${caso[0]}: origen limpio`);
  });
});

test('regla 2: minRectPx es un suelo INCLUSIVO — un lado exacto de 24 px vale', () => {
  const r = arrastre([500, 900], [524, 924]);
  assert.deepEqual(r.state.rect, [500, 900, 24, 24]);
  assert.equal(r.state.phase, 'CAPTURING');
});

test('regla 2: minRectPx sale de settings, no de una constante de la maquina', () => {
  const r = arrastre([500, 900], [560, 960], { minRectPx: 100 });
  assert.equal(r.state.phase, 'PICK_TRIGGER', '60x60 no llega a un minimo de 100');
  assert.equal(r.effects[0].type, 'TOAST');
});

test('regla 3: rectangulo valido → CAPTURING con efectos exactamente [HIDE_OVERLAY, CAPTURE] EN ESE ORDEN', () => {
  // El orden es la salvaguarda «el recorte nunca incluye el overlay»: invertido,
  // el PNG sale con la burbuja dentro y no se descubre hasta el movil.
  const r = arrastre([672, 1344], [1056, 1776]);
  assert.equal(r.state.phase, 'CAPTURING');
  assert.deepEqual(r.effects, [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }]);
  assert.equal(r.state.origin, null, 'el arrastre ya no esta en curso');
});

// --- B3: CAPTURED → PICK_ACTION → ASK_VERIFY → ASK_NAME --------------------

const FRAME = { width: 1080, height: 2400 };
const RECT = [672, 1344, 384, 432];

function capturando(rect) {
  return state({ phase: 'CAPTURING', rect: rect || RECT });
}

test('regla 4: CAPTURED guarda el frame, pasa a PICK_ACTION y emite SHOW_OVERLAY', () => {
  // Cada HIDE_OVERLAY tiene su SHOW_OVERLAY, y PICK_ACTION necesita el picker
  // visible para consumir el toque de la accion.
  const r = machine.step(capturando(), { type: 'CAPTURED', frame: FRAME });
  assert.equal(r.state.phase, 'PICK_ACTION');
  assert.deepEqual(r.state.frame, FRAME);
  assert.deepEqual(r.effects, [{ type: 'SHOW_OVERLAY' }]);
});

test('regla 4: CAPTURED recorta el rectangulo a los limites del frame', () => {
  const casos = [
    ['dentro', [672, 1344, 384, 432], [672, 1344, 384, 432]],
    ['se sale por la derecha y por abajo', [1000, 2300, 200, 300], [1000, 2300, 80, 100]],
    ['empieza fuera por arriba-izquierda', [-30, -10, 200, 300], [0, 0, 170, 290]],
    ['borde exacto', [0, 0, 1080, 2400], [0, 0, 1080, 2400]],
  ];
  casos.forEach((caso) => {
    const r = machine.step(capturando(caso[1]), { type: 'CAPTURED', frame: FRAME });
    assert.deepEqual(r.state.rect, caso[2], `recorte ${caso[0]}`);
  });
});

test('regla 4: CAPTURED solo aplica en CAPTURING', () => {
  FASES.filter((fase) => fase !== 'CAPTURING').forEach((fase) => {
    const s = state({ phase: fase, rect: RECT });
    const r = machine.step(s, { type: 'CAPTURED', frame: FRAME });
    assert.equal(r.state, s, `CAPTURED en ${fase}`);
    assert.deepEqual(r.effects, []);
  });
});

test('regla 4: ACTION con punto fija tapAt y pregunta el verify', () => {
  const s = state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME });
  const r = machine.step(s, { type: 'ACTION', point: { x: 864, y: 1560 } });
  assert.equal(r.state.phase, 'ASK_VERIFY');
  assert.deepEqual(r.state.actionPoint, { x: 864, y: 1560 });
  assert.deepEqual(r.effects, [{ type: 'ASK_VERIFY' }]);
});

test('regla 4: ACTION con point null deja tapAt nulo — pulsar el propio disparador', () => {
  const s = state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME });
  const r = machine.step(s, { type: 'ACTION', point: null });
  assert.equal(r.state.phase, 'ASK_VERIFY');
  assert.equal(r.state.actionPoint, null);
  assert.deepEqual(r.effects, [{ type: 'ASK_VERIFY' }]);
});

test('D3: VERIFY traduce el booleano a los dos unicos verificadores del corte', () => {
  // true → 'target-gone' (el disparador desaparece tras pulsar); false → 'none'.
  [[true, 'target-gone'], [false, 'none']].forEach((caso) => {
    const s = state({ phase: 'ASK_VERIFY', rect: RECT, frame: FRAME });
    const r = machine.step(s, { type: 'VERIFY', gone: caso[0] });
    assert.equal(r.state.phase, 'ASK_NAME', `gone ${caso[0]}`);
    assert.equal(r.state.verify, caso[1], `gone ${caso[0]}`);
    assert.deepEqual(r.effects, [{ type: 'ASK_NAME' }], `gone ${caso[0]}`);
  });
});

test('regla 4: ACTION y VERIFY no adelantan fases fuera de la suya', () => {
  FASES.filter((fase) => fase !== 'PICK_ACTION').forEach((fase) => {
    const s = state({ phase: fase });
    assert.equal(machine.step(s, { type: 'ACTION', point: null }).state, s, `ACTION en ${fase}`);
  });
  FASES.filter((fase) => fase !== 'ASK_VERIFY').forEach((fase) => {
    const s = state({ phase: fase });
    assert.equal(machine.step(s, { type: 'VERIFY', gone: true }).state, s, `VERIFY en ${fase}`);
  });
});
