'use strict';

// Tabla de casos de `src/core/recorder-machine.js` — la maquina PURA de la
// grabacion, gemela de `task-machine.js`. Las reglas 1-6 y su orden de
// evaluacion estan en `docs/flywheel-legacy/specs/overlay-config-mode.plan.md`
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
const FASES = ['IDLE', 'PICK_TRIGGER', 'CAPTURING', 'PICK_ACTION', 'ASK_MORE', 'ASK_VERIFY', 'ASK_NAME', 'SAVING'];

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
    // Una LISTA de puntos de accion desde `tap-sequence`, no un punto suelto:
    // uno solo sale como `tapAt` y dos o mas como `tapSequence`. Un unico campo
    // y no ademas un «punto en curso», porque dos sitios contando lo mismo
    // acaban discrepando.
    actionPoints: [],
    verify: null,
    frame: null,
    entry: null,
  });
});

test('regla 1: START abre PICK_TRIGGER y dice qué hay que hacer', () => {
  const r = machine.step(machine.init(settingsFalsos()), START);
  assert.equal(r.state.phase, 'PICK_TRIGGER');
  // Sin este aviso el ● no deja NADA en pantalla: el picker es transparente y
  // el arrastre no pinta hasta que hay un DOWN. El owner no tenía forma de
  // saber si el grabador había arrancado (2026-09-16).
  // `STATUS` y no `TOAST`: un toast es ventana del sistema, `HIDE_OVERLAY` no
  // lo retira y `captureScreen` lo mete dentro de la plantilla. Este aviso sale
  // justo antes del arrastre que acaba en captura.
  assert.deepEqual(r.effects.map((e) => e.type), ['STATUS']);
  assert.match(r.effects[0].text, /arrastra/i);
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
  // El aviso del paso siguiente va DETRÁS del SHOW_OVERLAY: primero vuelve la
  // interfaz y luego se dice qué toca. La captura dura 80 ms y sin este aviso
  // PICK_ACTION es indistinguible de «no ha pasado nada».
  assert.deepEqual(r.effects.map((e) => e.type), ['SHOW_OVERLAY', 'STATUS']);
  assert.match(r.effects[1].text, /toca/i);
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
  // El punto se acumula y la grabacion pregunta si hay otro: es el bucle que
  // convierte «captura un punto» en «captura N» (spec §O.4). La pregunta del
  // verify llega despues, cuando la lista se cierra.
  assert.equal(r.state.phase, 'ASK_MORE');
  assert.deepEqual(r.state.actionPoints, [{ x: 864, y: 1560 }]);
  assert.deepEqual(r.effects, [{ type: 'ASK_MORE' }]);
});

test('regla 4: ACTION con point null deja tapAt nulo — pulsar el propio disparador', () => {
  const s = state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME });
  const r = machine.step(s, { type: 'ACTION', point: null });
  assert.equal(r.state.phase, 'ASK_MORE');
  assert.deepEqual(r.state.actionPoints, [null]);
  assert.deepEqual(r.effects, [{ type: 'ASK_MORE' }]);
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

// --- B4: regla 5, la entrada que se va a guardar ---------------------------

// Guion completo desde IDLE hasta justo antes de `NAME`, con los numeros del
// fixture `entradaGrabada`: rectangulo exacto [672, 1344, 384, 432] sobre un
// frame de 1080x2400.
function hastaElNombre(opciones) {
  const o = opciones || {};
  const desde = o.desde || [672, 1344];
  const hasta = o.hasta || [1056, 1776];
  let s = machine.init(settingsFalsos(o.settings));
  s = machine.step(s, START).state;
  s = machine.step(s, { type: 'DOWN', x: desde[0], y: desde[1] }).state;
  s = machine.step(s, { type: 'MOVE', x: hasta[0], y: hasta[1] }).state;
  s = machine.step(s, { type: 'UP', x: hasta[0], y: hasta[1] }).state;
  s = machine.step(s, { type: 'CAPTURED', frame: o.frame || FRAME }).state;
  // `puntos` lista los N puntos de accion; sin el, el guion es el de siempre:
  // un solo punto, que sale como `tapAt`.
  const puntos = o.puntos || [o.point === undefined ? null : o.point];
  puntos.forEach((punto, i) => {
    s = machine.step(s, { type: 'ACTION', point: punto }).state;
    // Cada punto abre la pregunta de «hay otro?»: se contesta que si hasta el
    // ultimo, que la cierra. Al llegar al techo la maquina ya no pregunta.
    if (s.phase === 'ASK_MORE') {
      s = machine.step(s, { type: 'MORE', more: i < puntos.length - 1 }).state;
    }
  });
  s = machine.step(s, { type: 'VERIFY', gone: o.gone === undefined ? true : o.gone }).state;
  assert.equal(s.phase, 'ASK_NAME', 'el guion llega a ASK_NAME');
  return s;
}

const NAME = { type: 'NAME', text: 'Bolsa de loot', id: 'bolsa-de-loot' };

test('regla 5: NAME construye EXACTAMENTE la entrada del contrato', () => {
  // El fixture compartido es la entrada de ocho campos con sus numeros
  // coherentes: si la maquina produce otra cosa, este deepEqual lo dice.
  const r = machine.step(hastaElNombre(), NAME);
  assert.deepEqual(r.state.entry, entradaGrabada());
  assert.equal(r.state.phase, 'SAVING');
});

test('regla 5: NAME emite SOLO el self-test — nada se persiste todavia', () => {
  // Este es el orden que la primera version del plan tenia MAL: persistir antes
  // de la puerta que decide si la grabacion vale deja en disco una entrada que
  // el self-test acaba de rechazar, y «nada se borra sin confirmacion» la
  // convierte en basura permanente.
  const r = machine.step(hastaElNombre(), NAME);
  assert.equal(r.effects.length, 1);
  assert.equal(r.effects[0].type, 'SELFTEST');
  assert.equal(r.effects.filter((e) => e.type === 'SAVE').length, 0, 'ningun SAVE antes del self-test');
});

test('regla 5: el efecto SELFTEST lleva la entrada Y el rectangulo exacto', () => {
  // Plantilla y region no son lo mismo: la plantilla es el rectangulo EXACTO
  // (lo que se busca) y la region es ese rectangulo con margen (donde se
  // busca). Si el adaptador solo recibiera la region, recortaria la plantilla
  // con el margen dentro y el match se degradaria en el dispositivo.
  const r = machine.step(hastaElNombre(), NAME);
  assert.deepEqual(r.effects[0].rect, RECT);
  assert.deepEqual(r.effects[0].entry, entradaGrabada());
  assert.notDeepEqual(r.effects[0].rect, r.effects[0].entry.region, 'rect y region son dos cosas distintas');
});

test('regla 5: la region es el rectangulo con regionMarginPx, recortado a la pantalla', () => {
  const casos = [
    ['margen completo', [672, 1344], [1056, 1776], [648, 1320, 432, 480]],
    ['pegado a la esquina superior izquierda', [0, 0], [100, 100], [0, 0, 124, 124]],
    ['pegado a la esquina inferior derecha', [980, 2300], [1080, 2400], [956, 2276, 124, 124]],
  ];
  casos.forEach((caso) => {
    const r = machine.step(hastaElNombre({ desde: caso[1], hasta: caso[2] }), NAME);
    assert.deepEqual(r.state.entry.region, caso[3], `region ${caso[0]}`);
  });
});

test('regla 5: regionMarginPx y defaultThreshold salen de settings', () => {
  const s = hastaElNombre({ settings: { regionMarginPx: 50, defaultThreshold: 0.7 } });
  const r = machine.step(s, NAME);
  // Con margen 50 la region se sale por la derecha (622 + 484 > 1080) y el
  // recorte la deja en 458 de ancho: el margen no puede empujarla fuera.
  assert.deepEqual(r.state.entry.region, [622, 1294, 458, 532]);
  assert.equal(r.state.entry.threshold, 0.7);
});

test('regla 5: la plantilla lleva el id y la baseResolution del frame capturado', () => {
  const r = machine.step(
    hastaElNombre({ frame: { width: 1440, height: 3200 } }),
    { type: 'NAME', text: 'Cofre', id: 'cofre-2' }
  );
  assert.equal(r.state.entry.template, 'assets/templates/cofre-2@1440x3200.png');
  assert.deepEqual(r.state.entry.baseResolution, { width: 1440, height: 3200 });
  assert.equal(r.state.entry.name, 'Cofre');
});

test('A1-D2: toda automatizacion nace en detect, y la task lleva targetId y verify', () => {
  // `mode: 'detect'` SIEMPRE: grabar nunca pulsa. Y `task.targetId` va aunque
  // sea redundante, porque `effective` lanza si no coincide con el id.
  [[true, 'target-gone'], [false, 'none']].forEach((caso) => {
    const r = machine.step(hastaElNombre({ gone: caso[0] }), NAME);
    assert.equal(r.state.entry.mode, 'detect', `gone ${caso[0]}`);
    assert.deepEqual(r.state.entry.task, { targetId: 'bolsa-de-loot', verify: caso[1] });
  });
});

test('regla 5: tapAt es el punto de la accion, o null para pulsar el disparador', () => {
  const conPunto = machine.step(hastaElNombre({ point: { x: 864, y: 1560 } }), NAME);
  assert.deepEqual(conPunto.state.entry, entradaGrabada({ tapAt: { x: 864, y: 1560 } }));
  const sinPunto = machine.step(hastaElNombre({ point: null }), NAME);
  assert.equal(sinPunto.state.entry.tapAt, null);
});

test('regla 5: la entrada no persiste actionName ni stops', () => {
  const r = machine.step(hastaElNombre(), NAME);
  const claves = Object.keys(r.state.entry).sort();
  assert.deepEqual(claves, [
    'baseResolution', 'mode', 'name', 'region', 'tapAt', 'task', 'template', 'threshold',
  ]);
  assert.deepEqual(Object.keys(r.state.entry.task).sort(), ['targetId', 'verify']);
});

test('regla 5: NAME_REJECTED se queda en ASK_NAME con TOAST y vuelve a preguntar', () => {
  // Sin reabrir la pregunta la grabacion queda en un callejon sin salida: el
  // adaptador solo ejecuta efectos, la politica no vive en el.
  ['repo', 'device'].forEach((reason) => {
    const s = hastaElNombre();
    const r = machine.step(s, { type: 'NAME_REJECTED', reason: reason });
    assert.equal(r.state.phase, 'ASK_NAME', `reason ${reason}`);
    assert.equal(r.state.entry, null, `reason ${reason}: no construye entrada`);
    assert.equal(r.effects[0].type, 'TOAST', `reason ${reason}`);
    assert.deepEqual(r.effects[1], { type: 'ASK_NAME' }, `reason ${reason}`);
    assert.equal(r.effects.length, 2, `reason ${reason}`);
  });
});

test('regla 5: el TOAST distingue el id del repo del device sin confirmar', () => {
  const s = hastaElNombre();
  const repo = machine.step(s, { type: 'NAME_REJECTED', reason: 'repo' }).effects[0].text;
  const device = machine.step(s, { type: 'NAME_REJECTED', reason: 'device' }).effects[0].text;
  assert.ok(repo.length > 0 && device.length > 0);
  assert.notEqual(repo, device, 'dos situaciones distintas, dos avisos distintos');
});

test('regla 5: tras un NAME_REJECTED el siguiente NAME construye la entrada igual', () => {
  let s = hastaElNombre();
  s = machine.step(s, { type: 'NAME_REJECTED', reason: 'device' }).state;
  const r = machine.step(s, NAME);
  assert.equal(r.state.phase, 'SAVING');
  assert.deepEqual(r.state.entry, entradaGrabada());
});

// --- B5: regla 6, la puerta del self-test, y pureza ------------------------

// Reproduce un guion entero desde `init` congelando el state y el evento en
// CADA paso: si `step` mutara su entrada, aqui lanzaria. Devuelve el state
// final y TODOS los efectos del guion, en orden.
function reproducir(eventos, over) {
  let s = congelarProfundo(machine.init(settingsFalsos(over)));
  const efectos = [];
  eventos.forEach((evento, i) => {
    const antes = JSON.stringify(s);
    const r = machine.step(s, congelarProfundo(evento));
    assert.equal(JSON.stringify(s), antes, `evento ${i} (${evento.type}): el state de entrada queda intacto`);
    r.effects.forEach((efecto) => efectos.push(efecto));
    s = congelarProfundo(r.state);
  });
  return { state: s, effects: efectos };
}

// El guion completo hasta el veredicto del self-test, que se pasa como ultimo
// evento. Los numeros son los del fixture `entradaGrabada`.
function guion(selftest) {
  return [
    START,
    { type: 'DOWN', x: 672, y: 1344 },
    { type: 'MOVE', x: 900, y: 1600 },
    { type: 'UP', x: 1056, y: 1776 },
    { type: 'CAPTURED', frame: FRAME },
    { type: 'ACTION', point: null },
    // La pregunta de «otro punto?» es parte del guion feliz desde
    // `tap-sequence`: es lo unico que puede cerrar una lista cuya longitud la
    // maquina no conoce. Contestar que no deja la grabacion de un solo toque.
    { type: 'MORE', more: false },
    { type: 'VERIFY', gone: true },
    NAME,
    selftest,
  ];
}

test('regla 6: SELFTEST en verde emite SAVE con la entrada y el rectangulo, y cierra en DONE', () => {
  const r = reproducir(guion({ type: 'SELFTEST', ok: true, similarity: 0.97 }));
  assert.equal(r.state.phase, 'DONE');
  const guardados = r.effects.filter((e) => e.type === 'SAVE');
  assert.equal(guardados.length, 1, 'exactamente un SAVE en todo el guion');
  assert.deepEqual(guardados[0], { type: 'SAVE', entry: entradaGrabada(), rect: RECT });
});

test('B5: el guion feliz emite los efectos del contrato, en orden', () => {
  const r = reproducir(guion({ type: 'SELFTEST', ok: true, similarity: 0.97 }));
  assert.deepEqual(r.effects.map((e) => e.type), [
    'STATUS', 'HIDE_OVERLAY', 'CAPTURE', 'SHOW_OVERLAY', 'STATUS', 'ASK_MORE', 'ASK_VERIFY',
    'ASK_NAME', 'SELFTEST', 'SAVE',
  ], 'los dos avisos de progreso son parte del guion feliz: el paso ciego es el que se lee como avería');
  // Cada HIDE_OVERLAY tiene su SHOW_OVERLAY, y el HIDE va primero.
  assert.ok(
    r.effects.map((e) => e.type).indexOf('HIDE_OVERLAY') < r.effects.map((e) => e.type).indexOf('CAPTURE'),
    'se oculta la burbuja ANTES de capturar'
  );
});

test('regla 6: SELFTEST en rojo vuelve a PICK_TRIGGER con TOAST y CERO SAVE en todo el guion', () => {
  const r = reproducir(guion({ type: 'SELFTEST', ok: false, similarity: 0.42 }));
  assert.equal(r.state.phase, 'PICK_TRIGGER');
  assert.deepEqual(
    r.effects.filter((e) => e.type === 'SAVE'),
    [],
    'el intento rechazado no deja NINGUN efecto de guardado'
  );
  assert.deepEqual(r.effects[r.effects.length - 1].type, 'TOAST');
});

test('regla 6: el intento rechazado no conserva nada — el reintento empieza limpio', () => {
  const r = reproducir(guion({ type: 'SELFTEST', ok: false, similarity: 0.42 }));
  assert.deepEqual(r.state, Object.assign(machine.init(settingsFalsos()), { phase: 'PICK_TRIGGER' }));
});

test('regla 6: el aviso del self-test fallido reporta la similarity medida', () => {
  const uno = reproducir(guion({ type: 'SELFTEST', ok: false, similarity: 0.42 }));
  const dos = reproducir(guion({ type: 'SELFTEST', ok: false, similarity: 0.71 }));
  const textoUno = uno.effects[uno.effects.length - 1].text;
  const textoDos = dos.effects[dos.effects.length - 1].text;
  assert.ok(textoUno.length > 0 && textoDos.length > 0);
  assert.notEqual(textoUno, textoDos, 'sin la medida el usuario no sabe cuanto le falta');
});

test('regla 6: tras un self-test fallido se puede regrabar entero y guardar', () => {
  // El reintento es un guion completo mas, y esta vez si escribe.
  const eventos = guion({ type: 'SELFTEST', ok: false, similarity: 0.42 })
    .concat(guion({ type: 'SELFTEST', ok: true, similarity: 0.98 }).slice(1));
  const r = reproducir(eventos);
  assert.equal(r.state.phase, 'DONE');
  assert.equal(r.effects.filter((e) => e.type === 'SAVE').length, 1);
});

test('regla 6: SELFTEST solo aplica en SAVING', () => {
  FASES.filter((fase) => fase !== 'SAVING').forEach((fase) => {
    const s = state({ phase: fase });
    const r = machine.step(s, { type: 'SELFTEST', ok: true, similarity: 0.99 });
    assert.equal(r.state, s, `SELFTEST en ${fase}`);
    assert.deepEqual(r.effects, [], `SELFTEST en ${fase}`);
  });
});

test('B5: cancelar en CUALQUIER punto del guion no deja ningun SAVE', () => {
  const feliz = guion({ type: 'SELFTEST', ok: true, similarity: 0.97 });
  feliz.forEach((_, corte) => {
    const r = reproducir(feliz.slice(0, corte).concat([CANCEL]).concat(feliz.slice(corte)));
    assert.equal(r.state.phase, 'CANCELLED', `cancelando antes del evento ${corte}`);
    assert.deepEqual(
      r.effects.filter((e) => e.type === 'SAVE'),
      [],
      `cancelando antes del evento ${corte}: sin guardado`
    );
  });
});

test('B5: step no muta el state ni con el state congelado recursivamente', () => {
  // `reproducir` ya congela cada paso; aqui se barre cada evento contra cada
  // fase, incluidas las combinaciones que no aplican.
  const eventos = guion({ type: 'SELFTEST', ok: true, similarity: 0.9 }).concat([
    { type: 'NAME_REJECTED', reason: 'repo' },
    { type: 'SELFTEST', ok: false, similarity: 0.1 },
    CANCEL,
    { type: 'DESCONOCIDO' },
  ]);
  FASES.concat(['DONE', 'CANCELLED']).forEach((fase) => {
    eventos.forEach((evento) => {
      const s = congelarProfundo(state({
        phase: fase, rect: RECT, frame: FRAME, origin: { x: 672, y: 1344 },
        actionPoints: [], verify: 'target-gone', entry: entradaGrabada(),
      }));
      const antes = JSON.stringify(s);
      const r = machine.step(s, congelarProfundo(evento));
      assert.equal(JSON.stringify(s), antes, `${fase} / ${evento.type}: state intacto`);
      assert.ok(typeof r.state.phase === 'string', `${fase} / ${evento.type}: devuelve un state usable`);
      assert.ok(Array.isArray(r.effects), `${fase} / ${evento.type}: devuelve efectos`);
    });
  });
});

// --- B6: `tap-sequence` — N puntos de accion -------------------------------
//
// Spec §O.4: la maquina captura N puntos, con el evento de «ya esta» que cierra
// la lista y el rechazo de la secuencia de un solo punto —eso es un `tapAt`, no
// una secuencia—. El schema del campo vive en `docs/flywheel-legacy/DATA.md`.

// Dos puntos FUERA del recuadro [672, 1344, 384, 432]: el overlay traduce a
// `null` todo toque dentro, asi que un punto de secuencia es siempre uno de
// fuera.
const P1 = { x: 300, y: 2000 };
const P2 = { x: 320, y: 2100 };
const P3 = { x: 340, y: 2200 };

// Lleva la grabacion hasta PICK_ACTION con los puntos ya marcados que se le
// pasen, contestando «si» a cada pregunta de «otro punto?».
function conPuntosMarcados(puntos) {
  let s = state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME });
  puntos.forEach((punto) => {
    s = machine.step(s, { type: 'ACTION', point: punto }).state;
    if (s.phase === 'ASK_MORE') s = machine.step(s, { type: 'MORE', more: true }).state;
  });
  return s;
}

test('§O.4: tres puntos en orden dan un tapSequence de tres, y NINGUN tapAt', () => {
  const r = machine.step(hastaElNombre({ puntos: [P1, P2, P3] }), NAME);
  assert.deepEqual(r.state.entry.tapSequence, [P1, P2, P3], 'el orden es el de marcado');
  // Excluyentes por contrato (spec §E): con las dos claves la entrada entera se
  // va a cuarentena, asi que grabarla seria grabar algo que no arranca.
  assert.equal(Object.prototype.hasOwnProperty.call(r.state.entry, 'tapAt'), false,
    'tapAt y tapSequence son excluyentes: la entrada lleva UNO');
  assert.deepEqual(Object.keys(r.state.entry).sort(), [
    'baseResolution', 'mode', 'name', 'region', 'tapSequence', 'task', 'template', 'threshold',
  ]);
});

test('§O.4: un solo punto NO es una secuencia — sale `tapAt`, campo por campo como antes', () => {
  // La compatibilidad del spec §R, afirmada contra el mismo fixture que usaba
  // la grabacion de un toque antes de que `tapSequence` existiera.
  const r = machine.step(hastaElNombre({ puntos: [P1] }), NAME);
  assert.deepEqual(r.state.entry, entradaGrabada({ tapAt: P1 }));
  assert.equal(Object.prototype.hasOwnProperty.call(r.state.entry, 'tapSequence'), false,
    'una secuencia de un paso no existe: eso es un tapAt');
});

test('§O.4: MORE es lo UNICO que cierra la lista de puntos', () => {
  // La maquina no puede saber cuantos puntos hay: sin este evento, o cierra al
  // primero —y no hay secuencias— o no cierra nunca.
  const s = conPuntosMarcados([P1]);
  assert.equal(s.phase, 'PICK_ACTION', 'el «si» devuelve el turno al picker');

  const cerrando = machine.step(machine.step(state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME }),
    { type: 'ACTION', point: P1 }).state, { type: 'MORE', more: false });
  assert.equal(cerrando.state.phase, 'ASK_VERIFY');
  assert.deepEqual(cerrando.effects, [{ type: 'ASK_VERIFY' }]);
});

test('§O.4: cada punto nuevo se avisa por STATUS y lleva su numero', () => {
  // Entre un punto y el siguiente no hay nada en pantalla: el picker es
  // transparente y el dialogo acaba de cerrarse. Sin el aviso, marcar el punto
  // 3 de 4 es indistinguible de que la grabacion se haya colgado.
  //
  // Por `STATUS` y no por `TOAST`, que es lo que fija el spec §N: un toast es
  // ventana del sistema y se queda dentro del PNG de la siguiente captura.
  const uno = machine.step(machine.step(state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME }),
    { type: 'ACTION', point: P1 }).state, { type: 'MORE', more: true });
  assert.deepEqual(uno.effects.map((e) => e.type), ['STATUS']);
  assert.match(uno.effects[0].text, /2/, 'el que toca marcar ahora es el punto 2');

  const dos = machine.step(conPuntosMarcados([P1, P2]), { type: 'ACTION', point: P3 });
  const tercero = machine.step(dos.state, { type: 'MORE', more: true });
  assert.match(tercero.effects[0].text, /4/, 'con tres marcados, el siguiente es el 4');
  assert.notEqual(uno.effects[0].text, tercero.effects[0].text, 'sin el numero el aviso no dice nada');
});

test('§E: el PRIMER punto dentro del recuadro se graba como null, y la secuencia sigue', () => {
  // `null` = pulsar el punto del match, que es lo unico que SIGUE al disparador
  // alla donde aparezca. El overlay traduce a `null` todo toque dentro del
  // recuadro, y en el primer paso eso es exactamente lo que se quiere decir.
  const r = machine.step(hastaElNombre({ puntos: [null, P2] }), NAME);
  assert.deepEqual(r.state.entry.tapSequence, [null, P2]);
});

test('§E: un null que NO es el primero se rechaza y no se acumula', () => {
  // Los pasos ciegos no tienen match al que anclarse. Sin esta puerta el
  // segundo toque dentro del recuadro grabaria una entrada que `validate` manda
  // entera a cuarentena, y el owner lo descubriria al reiniciar.
  const s = conPuntosMarcados([P1]);
  const r = machine.step(s, { type: 'ACTION', point: null });
  assert.equal(r.state.phase, 'PICK_ACTION', 'se sigue esperando un punto valido');
  assert.deepEqual(r.state.actionPoints, [P1], 'el punto ilegal no entra en la lista');
  assert.deepEqual(r.effects.map((e) => e.type), ['TOAST']);
  assert.ok(r.effects[0].text.length > 0);
  // Y el punto anterior sigue ahi: rechazar el toque no tira la secuencia.
  const sigue = machine.step(r.state, { type: 'ACTION', point: P2 });
  assert.deepEqual(sigue.state.actionPoints, [P1, P2]);
});

test('§S: ocho puntos es el techo — el octavo no pregunta por otro y no hay noveno', () => {
  // Limite duro del spec §S (2..8): una secuencia larga a ciegas es el dedo
  // fantasma que el repo evita. Se aplica al TOMAR el punto: preguntar «otro?»
  // y rechazarlo despues seria ofrecer algo que ya no se puede dar.
  const ocho = [P1, P2, P3, P1, P2, P3, P1, P2];
  let s = state({ phase: 'PICK_ACTION', rect: RECT, frame: FRAME });
  let ultimo = null;
  ocho.forEach((punto, i) => {
    ultimo = machine.step(s, { type: 'ACTION', point: punto });
    s = ultimo.state;
    if (i < ocho.length - 1) {
      assert.equal(s.phase, 'ASK_MORE', `tras el punto ${i + 1} todavia se pregunta`);
      s = machine.step(s, { type: 'MORE', more: true }).state;
    }
  });
  assert.equal(s.phase, 'ASK_VERIFY', 'llegado el techo se pasa al verify sin preguntar');
  assert.equal(s.actionPoints.length, 8);
  assert.deepEqual(ultimo.effects.map((e) => e.type), ['STATUS', 'ASK_VERIFY'],
    'se dice por que deja de preguntar: callar se lee como una averia');

  // El noveno toque llega a una fase que no lo espera y no cuenta.
  const noveno = machine.step(s, { type: 'ACTION', point: P3 });
  assert.equal(noveno.state.actionPoints.length, 8, 'nunca hay un noveno punto');
});

test('§S: la entrada de 8 puntos no pasa de 8 ni por el camino de NAME', () => {
  const r = machine.step(hastaElNombre({ puntos: [P1, P2, P3, P1, P2, P3, P1, P2] }), NAME);
  assert.equal(r.state.entry.tapSequence.length, 8);
});

test('T6: cancelar a mitad de la secuencia no deja NADA escrito', () => {
  // Un CANCEL entre el punto 2 y el 3 tiene que dejar lo mismo que un CANCEL
  // en cualquier otro punto del guion: cero. Lo que no puede pasar es que una
  // secuencia a medias llegue al self-test —que es quien toca el disco— con
  // los puntos que se alcanzaron a marcar.
  const feliz = [
    START,
    { type: 'DOWN', x: 672, y: 1344 },
    { type: 'MOVE', x: 900, y: 1600 },
    { type: 'UP', x: 1056, y: 1776 },
    { type: 'CAPTURED', frame: FRAME },
    { type: 'ACTION', point: P1 },
    { type: 'MORE', more: true },
    { type: 'ACTION', point: P2 },
    { type: 'MORE', more: true },
    { type: 'ACTION', point: P3 },
    { type: 'MORE', more: false },
    { type: 'VERIFY', gone: true },
    NAME,
    { type: 'SELFTEST', ok: true, similarity: 0.97 },
  ];
  // Sin cortar, el guion SI escribe: si no, este test pasaria por no llegar.
  assert.equal(reproducir(feliz).effects.filter((e) => e.type === 'SAVE').length, 1);

  // El self-test es quien toca el disco por primera vez, y lo dispara `NAME`:
  // cortar antes de el es cortar antes de que exista un solo byte. Despues de
  // `NAME` el efecto ya esta emitido y un CANCEL posterior no puede
  // retirarlo — lo que sigue garantizado ahi es que no se guarda nada.
  const alNombrar = feliz.indexOf(NAME);
  feliz.forEach((_, corte) => {
    const r = reproducir(feliz.slice(0, corte).concat([CANCEL]).concat(feliz.slice(corte)));
    assert.equal(r.state.phase, 'CANCELLED', `cancelando antes del evento ${corte}`);
    assert.deepEqual(
      r.effects.filter((e) => e.type === 'SAVE'),
      [],
      `cancelando antes del evento ${corte}: sin guardado`
    );
    if (corte <= alNombrar) {
      assert.deepEqual(
        r.effects.filter((e) => e.type === 'SELFTEST'),
        [],
        `cancelando antes del evento ${corte}: ni siquiera se llega al disco`
      );
    }
  });
});

test('T6: MORE solo aplica en ASK_MORE', () => {
  FASES.filter((fase) => fase !== 'ASK_MORE').forEach((fase) => {
    const s = state({ phase: fase, rect: RECT, frame: FRAME });
    const r = machine.step(s, { type: 'MORE', more: true });
    assert.equal(r.state, s, `MORE en ${fase}`);
    assert.deepEqual(r.effects, [], `MORE en ${fase}`);
  });
});

test('T6: la lista de la entrada no comparte array con el state', () => {
  // El registro que se persiste sobrevive al state del que salio. Compartir el
  // array es la clase de atajo por el que un paso mas, marcado despues, se
  // colaria en una entrada ya cerrada.
  const r = machine.step(hastaElNombre({ puntos: [P1, P2] }), NAME);
  assert.notEqual(r.state.entry.tapSequence, r.state.actionPoints);
  assert.deepEqual(r.state.entry.tapSequence, r.state.actionPoints);
});
