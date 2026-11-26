'use strict';

// Tabla de casos de `src/core/task-machine.js` — la máquina es la DUEÑA de la
// política: decide hit, fallback y verify a partir de `cfg`. Las reglas 1–5
// están en `docs/flywheel-legacy/specs/close-loot-bag.plan.md` §Reglas de la
// máquina; aquí hay un caso por regla y un caso por `reason` del verify, no
// ejemplos sueltos.

const test = require('node:test');
const assert = require('node:assert/strict');

const machine = require('../src/core/task-machine');
// `congelarProfundo` vive en las fixtures compartidas: `step` no es la unica
// funcion pura del spec que hay que verificar contra un state congelado.
const { congelarProfundo } = require('./fixtures');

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
  const resuelto = Object.assign(base, extra || {});
  if (resuelto.tapSteps === undefined) resuelto.tapSteps = tapStepsDe(resuelto);
  return resuelto;
}

// Espejo de lo que `effective()` produce en `cfg.tapSteps`, para que los casos
// sigan ajustando `tapAt` o `tapSequence` y no una tercera forma. Que el espejo
// no derive lo fija un caso contra el `effective` REAL, más abajo.
function tapStepsDe(c) {
  const declarados = Array.isArray(c.tapSequence)
    ? c.tapSequence
    : [c.tapAt === undefined ? null : c.tapAt];
  return declarados.map((paso) => (paso === null || paso === undefined
    ? { point: null, waitMs: c.cooldownMs }
    : {
      point: { x: paso.x, y: paso.y },
      waitMs: paso.waitMs === undefined ? c.cooldownMs : paso.waitMs,
    }));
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
    // Indice del proximo paso de la secuencia, aparte de `taps`: uno es una
    // posicion dentro de `cfg.tapSteps` y el otro el contador que acota
    // `maxTaps`. Un `deepEqual` sobre el estado entero es lo que impide que
    // aparezca un campo nuevo sin que nadie lo declare aqui.
    paso: 0,
    misses: 0,
    startedAt: 1000,
    noise: [],
    pendingVerify: null,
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
    const s = state(c, { phase: phase, misses: 4, noise: [0.01, 0.02], pendingVerify: phase === 'COOLDOWN' ? 'gone' : null });
    const r = machine.step(s, TICK, 500);
    assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], phase);
    assert.equal(r.state.phase, phase, phase);
    assert.equal(r.state.misses, 4, phase);
    assert.deepEqual(r.state.noise, [0.01, 0.02], phase);
    assert.equal(r.state.pendingVerify, s.pendingVerify, phase);
  });
});

// --- Reglas 3-4: taps y misses --------------------------------------------

const CON_FALLBACK = { enabled: true, x: 900, y: 300 };

test('regla 3: hit en SCAN → misses a 0, TAP template en px nativos y COOLDOWN', () => {
  const c = cfg();
  const s = state(c, { misses: 5, taps: 2 });
  const r = machine.step(s, frame(hitAt(123, 456)), 900);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'template', anchor: { x: 123, y: 456, space: 'device' } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.misses, 0);
  assert.equal(r.state.taps, 3);
  assert.equal(r.state.phase, 'COOLDOWN');
  assert.equal(r.state.pendingVerify, 'gone');
});

test("regla 3: con verify 'none' el tap no abre COOLDOWN ni deja pendiente", () => {
  const c = cfg({ verify: 'none' });
  const r = machine.step(state(c, { misses: 5 }), frame(hitAt(10, 20)), 0);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'template', anchor: { x: 10, y: 20, space: 'device' } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.phase, 'SCAN');
  assert.equal(r.state.pendingVerify, null);
  assert.equal(r.state.misses, 0);
  assert.equal(r.state.taps, 1);
});

test('regla 3: el umbral es >=, no >', () => {
  const c = cfg({ threshold: 0.85 });
  const justo = machine.step(state(c), { type: 'FRAME', match: { point: { x: 1, y: 2 }, similarity: 0.85 }, diff: null }, 0);
  assert.equal(justo.actions[0].type, 'TAP', 'similarity == threshold es hit');
  const debajo = machine.step(state(c), { type: 'FRAME', match: { point: { x: 1, y: 2 }, similarity: 0.8499 }, diff: null }, 0);
  assert.deepEqual(debajo.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], 'por debajo no es hit');
  assert.equal(debajo.state.misses, 1);
});

test('regla 3: fallbackNow → TAP fallback en baseResolution SIN tocar misses', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 8 });
  const s = state(c, { misses: 8, taps: 1 });
  const r = machine.step(s, frame(null), 0);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'fallback', anchor: { x: 900, y: 300, space: 'base' } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.misses, 8, 'un tap de fallback no reinicia ni incrementa misses');
  assert.equal(r.state.taps, 2);
  assert.equal(r.state.phase, 'COOLDOWN');
  assert.equal(r.state.pendingVerify, 'diff');
});

test('regla 3: el fallback tambien entra con un candidato por debajo del umbral', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 2 });
  const r = machine.step(state(c, { misses: 2 }), { type: 'FRAME', match: { point: { x: 5, y: 5 }, similarity: 0.5 }, diff: null }, 0);
  assert.equal(r.actions[0].source, 'fallback');
});

test('regla 3: tabla de fallbackNow — habilitado x misses', () => {
  const casos = [
    { enabled: true, misses: 7, umbral: 8, tap: false, nombre: 'habilitado, un miss por debajo' },
    { enabled: true, misses: 8, umbral: 8, tap: true, nombre: 'habilitado, justo en el umbral' },
    { enabled: true, misses: 20, umbral: 8, tap: true, nombre: 'habilitado, muy por encima' },
    { enabled: false, misses: 8, umbral: 8, tap: false, nombre: 'deshabilitado en el umbral' },
    { enabled: false, misses: 29, umbral: 8, tap: false, nombre: 'deshabilitado muy por encima' },
  ];
  casos.forEach((caso) => {
    const c = cfg({
      fallback: { enabled: caso.enabled, x: 900, y: 300 },
      fallbackAfterMisses: caso.umbral,
    });
    const r = machine.step(state(c, { misses: caso.misses }), frame(null), 0);
    const huboTap = r.actions.some((a) => a.type === 'TAP');
    assert.equal(huboTap, caso.tap, caso.nombre);
    if (!caso.tap) {
      assert.equal(r.state.misses, caso.misses + 1, `${caso.nombre}: sin tap cuenta miss`);
      assert.equal(r.state.phase, 'SCAN', caso.nombre);
    }
  });
});

test('regla 4: miss en SCAN → misses++ y SLEEP de escaneo', () => {
  const c = cfg();
  const r = machine.step(state(c, { misses: 3 }), frame(null), 0);
  assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }]);
  assert.equal(r.state.misses, 4);
  assert.equal(r.state.phase, 'SCAN');
  assert.equal(r.state.pendingVerify, null);
});

test('regla 4: el diff de un frame sin tap alimenta noise; null no', () => {
  const c = cfg({ fallback: CON_FALLBACK });
  const conDiff = machine.step(state(c, { noise: [0.01] }), frame(null, 0.04), 0);
  assert.deepEqual(conDiff.state.noise, [0.01, 0.04]);
  const sinDiff = machine.step(state(c, { noise: [0.01] }), frame(null, null), 0);
  assert.deepEqual(sinDiff.state.noise, [0.01]);
  const cero = machine.step(state(c, { noise: [] }), frame(null, 0), 0);
  assert.deepEqual(cero.state.noise, [0], 'diff 0 es una observacion, no un ausente');
});

test('regla 4: noise es una ventana acotada por fallbackVerify.window', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 3 } });
  const r = machine.step(state(c, { noise: [0.01, 0.02, 0.03] }), frame(null, 0.04), 0);
  assert.deepEqual(r.state.noise, [0.02, 0.03, 0.04], 'entra el nuevo y sale el mas viejo');
  const largo = machine.step(state(c, { noise: [0.01, 0.02, 0.03, 0.04, 0.05] }), frame(null, 0.06), 0);
  assert.deepEqual(largo.state.noise, [0.04, 0.05, 0.06], 'recorta a la ventana aunque venga mas largo');
});

test('regla 4: un frame con tap no alimenta noise', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 2 });
  const conHit = machine.step(state(c, { noise: [0.01] }), frame(hitAt(1, 2), 0.5), 0);
  assert.deepEqual(conHit.state.noise, [0.01], 'tap de template');
  const conFallback = machine.step(state(c, { misses: 2, noise: [0.01] }), frame(null, 0.5), 0);
  assert.deepEqual(conFallback.state.noise, [0.01], 'tap de fallback');
});

// --- Regla 5, verify de template ------------------------------------------

test("regla 5 template: ok ⇔ !hit, con reason 'gone' | 'visible'", () => {
  const c = cfg();
  const casos = [
    {
      nombre: 'sin candidato → gone',
      evento: frame(null),
      ok: true,
      reason: 'gone',
    },
    {
      nombre: 'candidato por debajo del umbral → gone',
      evento: { type: 'FRAME', match: { point: { x: 1, y: 1 }, similarity: 0.84 }, diff: null },
      ok: true,
      reason: 'gone',
    },
    {
      nombre: 'candidato en el umbral → visible',
      evento: { type: 'FRAME', match: { point: { x: 1, y: 1 }, similarity: 0.85 }, diff: null },
      ok: false,
      reason: 'visible',
    },
    {
      nombre: 'candidato claro → visible',
      evento: frame(hitAt(1, 1)),
      ok: false,
      reason: 'visible',
    },
  ];
  casos.forEach((caso) => {
    const s = state(c, { phase: 'COOLDOWN', pendingVerify: 'gone', misses: 4, taps: 1 });
    const r = machine.step(s, caso.evento, 0);
    assert.deepEqual(r.state.lastVerify, { ok: caso.ok, reason: caso.reason }, caso.nombre);
    assert.equal(r.state.phase, 'SCAN', caso.nombre);
    assert.equal(r.state.pendingVerify, null, caso.nombre);
    assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], caso.nombre);
    assert.equal(r.state.taps, 1, `${caso.nombre}: el verify no cuenta taps`);
    // ok reinicia misses; !ok lo incrementa (el tap no surtio efecto).
    assert.equal(r.state.misses, caso.ok ? 0 : 5, caso.nombre);
  });
});

test('regla 5 template: el frame de verify no emite TAP aunque el objetivo siga visible', () => {
  const c = cfg();
  const s = state(c, { phase: 'COOLDOWN', pendingVerify: 'gone' });
  const r = machine.step(s, frame(hitAt(50, 60)), 0);
  assert.equal(r.actions.some((a) => a.type === 'TAP'), false);
});

test('regla 5: el frame de verify no alimenta noise', () => {
  const c = cfg({ fallback: CON_FALLBACK });
  ['gone', 'diff'].forEach((pendiente) => {
    const s = state(c, {
      phase: 'COOLDOWN',
      pendingVerify: pendiente,
      noise: [0.01, 0.02, 0.03],
    });
    const r = machine.step(s, frame(null, 0.5), 0);
    assert.deepEqual(r.state.noise, [0.01, 0.02, 0.03], pendiente);
  });
});

// --- Regla 5, verify de fallback ------------------------------------------
//
// El tap a ciegas solo se da por bueno si el frame siguiente cambio MUCHO mas
// que el ruido de fondo medido durante el escaneo:
//   baseline = noise.length >= minSamples ? max(noise) : null
//   ok ⇔ diff > noiseFactor * baseline
// El sentido de la desigualdad es lo que sostiene el sistema: al revés (o con
// `>=`, o con la media en vez del maximo) queda fail-open y da por cerrada una
// bolsa que sigue abierta.

function verifyFallback(c, extra) {
  const s = state(c, Object.assign({ phase: 'COOLDOWN', pendingVerify: 'diff' }, extra || {}));
  return s;
}

test('regla 5 fallback: un caso por reason', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 } });
  const casos = [
    {
      nombre: 'noise vacio → no-baseline',
      noise: [],
      diff: 0.9,
      ok: false,
      reason: 'no-baseline',
    },
    {
      nombre: 'menos muestras que minSamples → no-baseline',
      noise: [0.01, 0.02],
      diff: 0.9,
      ok: false,
      reason: 'no-baseline',
    },
    {
      nombre: 'baseline bajo y diff muy por encima → diff (ok)',
      noise: [0.01, 0.01, 0.02],
      diff: 0.5,
      ok: true,
      reason: 'diff',
    },
    {
      nombre: 'baseline alto y diff por debajo del listón → below-noise',
      noise: [0.1, 0.2, 0.3],
      diff: 0.5,
      ok: false,
      reason: 'below-noise',
    },
    {
      nombre: 'sin diff observado → no-diff',
      noise: [0.01, 0.01, 0.02],
      diff: null,
      ok: false,
      reason: 'no-diff',
    },
    {
      nombre: 'factor·baseline ≥ 1 → noise-saturated',
      noise: [0.34, 0.34, 0.34],
      diff: 0.99,
      ok: false,
      reason: 'noise-saturated',
    },
    {
      nombre: 'factor·baseline exactamente 1 → noise-saturated',
      noise: [1 / 3, 0.1, 0.1],
      diff: 1,
      ok: false,
      reason: 'noise-saturated',
    },
  ];
  casos.forEach((caso) => {
    const r = machine.step(verifyFallback(c, { noise: caso.noise, misses: 9 }), frame(null, caso.diff), 0);
    assert.deepEqual(r.state.lastVerify, { ok: caso.ok, reason: caso.reason }, caso.nombre);
    assert.equal(r.state.misses, caso.ok ? 0 : 10, `${caso.nombre}: misses`);
    assert.equal(r.state.phase, 'SCAN', caso.nombre);
    assert.equal(r.state.pendingVerify, null, caso.nombre);
    assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], caso.nombre);
  });
});

test('regla 5 fallback: la desigualdad es estricta — igualar el listón no vale', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 } });
  // baseline = 0.1 → listón = 0.3
  const noise = [0.05, 0.1, 0.02];
  const casos = [
    { diff: 0, ok: false, reason: 'below-noise' },
    { diff: 0.1, ok: false, reason: 'below-noise' },
    { diff: 0.2999, ok: false, reason: 'below-noise' },
    { diff: 0.3, ok: false, reason: 'below-noise' },
    { diff: 0.3001, ok: true, reason: 'diff' },
    { diff: 1, ok: true, reason: 'diff' },
  ];
  casos.forEach((caso) => {
    const r = machine.step(verifyFallback(c, { noise: noise }), frame(null, caso.diff), 0);
    assert.deepEqual(
      r.state.lastVerify,
      { ok: caso.ok, reason: caso.reason },
      `diff ${caso.diff} contra listón 0.3`
    );
  });
});

test('regla 5 fallback: el baseline es el MAXIMO del ruido, no la media ni el ultimo', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 } });
  // media 0.107 (listón 0.32) y ultimo 0.01 (listón 0.03) darian ok con diff
  // 0.5; el maximo 0.3 pone el listón en 0.9 y lo deja en below-noise.
  const r = machine.step(verifyFallback(c, { noise: [0.3, 0.01, 0.01] }), frame(null, 0.5), 0);
  assert.deepEqual(r.state.lastVerify, { ok: false, reason: 'below-noise' });
});

test('regla 5 fallback: minSamples se cumple justo en el limite', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 } });
  const dos = machine.step(verifyFallback(c, { noise: [0.01, 0.01] }), frame(null, 0.9), 0);
  assert.equal(dos.state.lastVerify.reason, 'no-baseline');
  const tres = machine.step(verifyFallback(c, { noise: [0.01, 0.01, 0.01] }), frame(null, 0.9), 0);
  assert.deepEqual(tres.state.lastVerify, { ok: true, reason: 'diff' });
});

test('regla 5 fallback: sin baseline y sin diff manda no-baseline', () => {
  const c = cfg({ fallback: CON_FALLBACK });
  const r = machine.step(verifyFallback(c, { noise: [] }), frame(null, null), 0);
  assert.deepEqual(r.state.lastVerify, { ok: false, reason: 'no-baseline' });
});

test('regla 5 fallback: ningun caso da ok con el listón sin superar (barrido)', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 4, minSamples: 2, window: 8 } });
  [[0.05, 0.02], [0.1, 0.1], [0.2, 0.05], [0.24, 0.01]].forEach((noise) => {
    const baseline = Math.max(noise[0], noise[1]);
    [null, 0, 0.01, 0.1, 0.3, 0.5, 0.8, 1].forEach((diff) => {
      const r = machine.step(verifyFallback(c, { noise: noise }), frame(null, diff), 0);
      const esperado = diff !== null && 4 * baseline < 1 && diff > 4 * baseline;
      assert.equal(
        r.state.lastVerify.ok,
        esperado,
        `noise ${JSON.stringify(noise)} (listón ${4 * baseline}) con diff ${diff}`
      );
    });
  });
});

// --- B5: pureza y guion completo ------------------------------------------

test('congelarProfundo protege de verdad (control del fixture compartido)', () => {
  const objeto = congelarProfundo({ a: { b: [1] } });
  assert.throws(() => {
    objeto.a.b.push(2);
  });
  assert.throws(() => {
    objeto.a.b = [];
  });
});

test('B5: step no muta el state ni con el state congelado recursivamente', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 2, verify: 'target-gone' });
  const eventos = [
    frame(null, 0.01),
    frame(null, 0.02),
    frame(hitAt(10, 20), 0.03),
    frame(null, 0.9),
    TICK,
  ];
  const estados = [
    state(c, {}),
    state(c, { misses: 2, noise: [0.01, 0.02, 0.03] }),
    state(c, { phase: 'COOLDOWN', pendingVerify: 'gone' }),
    state(c, { phase: 'COOLDOWN', pendingVerify: 'diff', noise: [0.01, 0.02, 0.03] }),
    state(c, { phase: 'DONE', stop: { reason: 'maxTaps' } }),
  ];
  estados.forEach((base, i) => {
    eventos.forEach((evento, j) => {
      const congelado = congelarProfundo(state(c, base));
      const antes = JSON.stringify(congelado);
      const r = machine.step(congelado, congelarProfundo(evento), 1000);
      assert.equal(JSON.stringify(congelado), antes, `estado ${i} / evento ${j}: state intacto`);
      assert.ok(r.state && Array.isArray(r.state.noise), `estado ${i} / evento ${j}: devuelve un state usable`);
    });
  });
});

test('B5: el state devuelto es un objeto nuevo cuando algo cambia', () => {
  const c = cfg();
  const s = congelarProfundo(state(c));
  const r = machine.step(s, frame(null), 0);
  assert.notEqual(r.state, s, 'no devuelve la misma referencia tras un cambio');
  assert.equal(s.misses, 0, 'el original sigue a 0');
  assert.equal(r.state.misses, 1);
});

test('B5: guion [miss, miss, hit, gone] → exactamente 1 TAP y el bucle vuelve a SCAN', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 8 });
  const guion = [
    frame(null, 0.01),
    frame(null, 0.02),
    frame(hitAt(500, 1200), 0.03),
    frame(null, 0.9),
  ];
  let s = congelarProfundo(machine.init(c, 0));
  const acciones = [];
  guion.forEach((evento, i) => {
    const r = machine.step(s, evento, i * 100);
    acciones.push(r.actions);
    s = congelarProfundo(r.state);
  });
  const taps = acciones.reduce((suma, lista) => suma.concat(lista.filter((a) => a.type === 'TAP')), []);
  assert.deepEqual(taps, [{ type: 'TAP', source: 'template', anchor: { x: 500, y: 1200, space: 'device' } }]);
  assert.equal(s.taps, 1);
  assert.equal(s.misses, 0, 'el verify en gone reinicio misses');
  assert.equal(s.phase, 'SCAN');
  assert.equal(s.pendingVerify, null);
  assert.deepEqual(s.lastVerify, { ok: true, reason: 'gone' });
  assert.deepEqual(s.noise, [0.01, 0.02], 'ni el frame del tap ni el del verify alimentan noise');
  assert.equal(s.stop, null);
});

test('regla 5 fallback: no-diff (sin medida) y below-noise (medida corta) son distintos', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 } });
  // Mismo baseline (0.1 → listón 0.3) y mismo veredicto ko: lo que cambia es
  // POR QUE. Sin medida no se sabe si el tap hizo algo; con medida se sabe que
  // no se distinguio del ruido. En el tuning del dispositivo el primero se
  // arregla con el ritmo de captura y el segundo con noiseFactor.
  const noise = [0.05, 0.1, 0.02];
  const sinMedida = machine.step(verifyFallback(c, { noise: noise }), frame(null, null), 0);
  const medidaCorta = machine.step(verifyFallback(c, { noise: noise }), frame(null, 0.2), 0);
  assert.deepEqual(sinMedida.state.lastVerify, { ok: false, reason: 'no-diff' });
  assert.deepEqual(medidaCorta.state.lastVerify, { ok: false, reason: 'below-noise' });
  assert.equal(sinMedida.state.misses, medidaCorta.state.misses, 'los dos cuentan igual como miss');
});

// --- C1: el ancla y el verify son dos ejes distintos -----------------------
//
// `source` decidia dos cosas a la vez y con dos valores correlacionaban: el
// template ancla en px nativos y verifica por desaparicion; el fallback ancla
// en `baseResolution` y verifica por diff. `tapAt` rompe la correlacion —ancla
// en `baseResolution` COMO el fallback, pero tiene evidencia COMO el template—,
// asi que los dos ejes viajan separados: `anchor.space` dice en que espacio
// esta el punto y `pendingVerify` con que criterio se juzga el tap.
//
// El contrato esta en `docs/flywheel-legacy/specs/overlay-config-mode.plan.md`
// §Tap grabado. `source` sobrevive solo para el log (`main.js:41`).

const TAP_AT = { x: 864, y: 1560 };

test('C1: con tapAt el ancla es el punto grabado en space base, y sigue siendo un tap con evidencia', () => {
  const c = cfg({ tapAt: TAP_AT });
  const r = machine.step(state(c, { misses: 3 }), frame(hitAt(123, 456)), 0);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'template', anchor: { x: 864, y: 1560, space: 'base' } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ], 'el ancla es tapAt, no el punto del match');
  assert.equal(r.state.pendingVerify, 'gone', 'hubo hit: el criterio es que el objetivo desaparezca');
});

test('C1: automatizacion grabada (tapAt, target-gone, SIN fallback) verifica en gone, no en no-baseline', () => {
  // Este es el caso que hoy fallaria: con `tapAt` como tercer valor de `source`,
  // `verificar()` caia a la rama de fallback, que pide `state.noise`; el watcher
  // solo alimenta `diff` con `fallback.enabled`, asi que el baseline seria null,
  // el verify {ok:false, reason:'no-baseline'} y cada tap sumaria un miss hasta
  // parar por maxConsecutiveMisses. Toda automatizacion grabada moria asi.
  const c = cfg({ tapAt: TAP_AT, fallback: { enabled: false, x: 900, y: 300 }, verify: 'target-gone' });
  const tap = machine.step(machine.init(c, 0), frame(hitAt(123, 456)), 0);
  assert.equal(tap.state.phase, 'COOLDOWN');
  // Frame de verify sin diff y sin ruido acumulado: exactamente lo que produce
  // el watcher para una grabada.
  const verify = machine.step(tap.state, frame(null, null), 100);
  assert.deepEqual(verify.state.lastVerify, { ok: true, reason: 'gone' });
  assert.equal(verify.state.misses, 0, 'el verify en gone reinicia misses: no hay acumulacion que pare la automatizacion');
  assert.equal(verify.state.pendingVerify, null);
});

test('C1: sin tapAt el comportamiento queda intacto — ancla del match en space device', () => {
  [undefined, null].forEach((valor) => {
    const c = cfg({ tapAt: valor });
    const r = machine.step(state(c), frame(hitAt(500, 1200)), 0);
    assert.deepEqual(r.actions[0], {
      type: 'TAP',
      source: 'template',
      anchor: { x: 500, y: 1200, space: 'device' },
    }, String(valor));
    assert.equal(r.state.pendingVerify, 'gone', String(valor));
  });
});

test('C1: el tap a ciegas del fallback ancla en base y se juzga por diff', () => {
  const c = cfg({ fallback: CON_FALLBACK, fallbackAfterMisses: 2 });
  const r = machine.step(state(c, { misses: 2 }), frame(null), 0);
  assert.deepEqual(r.actions[0], {
    type: 'TAP',
    source: 'fallback',
    anchor: { x: 900, y: 300, space: 'base' },
  });
  assert.equal(r.state.pendingVerify, 'diff');
});

test('C1: tapAt con verify none no deja pendiente y no abre COOLDOWN', () => {
  const c = cfg({ tapAt: TAP_AT, verify: 'none' });
  const r = machine.step(state(c), frame(hitAt(1, 2)), 0);
  assert.deepEqual(r.actions[0].anchor, { x: 864, y: 1560, space: 'base' });
  assert.equal(r.state.phase, 'SCAN');
  assert.equal(r.state.pendingVerify, null);
});

test('C1: un pendingVerify desconocido LANZA — el default en gone seria fail-open', () => {
  // Misma politica que `anclaEnPantalla` con un source desconocido: la rama de
  // fallback es fail-closed a proposito (cuatro reasons y ningun ok por
  // defecto), y caer en 'gone' daria por bueno un tap a ciegas sin evidencia.
  const c = cfg({ fallback: CON_FALLBACK });
  ['template', 'fallback', 'ocr', null, undefined].forEach((valor) => {
    const s = state(c, { phase: 'COOLDOWN', pendingVerify: valor });
    assert.throws(() => machine.step(s, frame(null, 0.5), 0), /pendingVerify/, String(valor));
  });
});

test('C1: init deja pendingVerify a null y `esHit` es la unica copia del predicado de umbral', () => {
  const c = cfg({ threshold: 0.85 });
  assert.equal(machine.init(c, 0).pendingVerify, null);
  // El watcher cuenta `detections` con este predicado en vez de repetir
  // `similarity >= cfg.threshold`: la politica del umbral es de la maquina.
  assert.equal(typeof machine.esHit, 'function');
  assert.equal(machine.esHit({ similarity: 0.85 }, 0.85), true, 'el umbral es >=');
  assert.equal(machine.esHit({ similarity: 0.8499 }, 0.85), false);
  assert.equal(machine.esHit(null, 0.85), false, 'sin candidato no hay hit');
  assert.equal(machine.esHit(undefined, 0.85), false);
});

// --- T2: la línea base de compatibilidad ----------------------------------
//
// Capturado de la máquina ANTES de que existiera la secuencia (commit d929387,
// suite en 572 verdes), ejecutando `step` sobre un hit con `tapAt` y sobre un
// hit sin él. Es el fixture contra el que T4 afirma el punto 4 de la métrica
// del spec: «una entrada con `tapAt` produce exactamente la misma lista de
// acciones que produce hoy».
//
// Se escribe como literal y no se deriva de la propia máquina a propósito: un
// baseline calculado por el código que vigila no vigila nada. Si la secuencia
// cambia lo que emite un tap único, este literal es lo que lo delata.
const BASE_TAP_GRABADO = [
  { type: 'TAP', source: 'template', anchor: { x: 864, y: 1560, space: 'base' } },
  { type: 'SLEEP', ms: 800 },
];
const BASE_TAP_DEL_MATCH = [
  { type: 'TAP', source: 'template', anchor: { x: 500, y: 600, space: 'device' } },
  { type: 'SLEEP', ms: 800 },
];

test('T2/compat: un hit con tapAt emite la misma lista de acciones que antes de la secuencia', () => {
  const c = cfg({ tapAt: { x: 864, y: 1560 }, cooldownMs: 800 });
  const salida = machine.step(state(c), frame(hitAt(500, 600)), 10);
  assert.deepEqual(salida.actions, BASE_TAP_GRABADO);
  // La compatibilidad no es solo la lista: el tap cuenta igual y el verify
  // pendiente es el mismo, que es lo que decide el frame siguiente.
  assert.equal(salida.state.taps, 1);
  assert.equal(salida.state.phase, 'COOLDOWN');
  assert.equal(salida.state.pendingVerify, 'gone');
});

test('T2/compat: un hit sin tapAt sigue pulsando el punto del match, en px del dispositivo', () => {
  const salida = machine.step(state(cfg()), frame(hitAt(500, 600)), 10);
  assert.deepEqual(salida.actions, BASE_TAP_DEL_MATCH);
});

// --- T4: la fase de secuencia ---------------------------------------------
//
// Un TAP por `step`, un indice que avanza, aborto si el disparador se fue y el
// verify al final. La regla «un tap por frame» sigue intacta porque la maquina
// nunca emite dos TAP en el mismo paso; lo que sostiene la ADYACENCIA —que
// nadie mas pulse entre paso y paso— es del arbitro, no de aqui.

// Tres pasos: el primero al punto del match, los otros dos ciegos y con su
// propia espera.
function TRES_PASOS() {
  return [null, { x: 100, y: 200, waitMs: 300 }, { x: 300, y: 400, waitMs: 500 }];
}

// Recorre la secuencia entera dando un FRAME con hit por vuelta, y devuelve las
// acciones de cada `step` junto al estado final.
function correrConHits(c, vueltas, punto) {
  const acciones = [];
  let s = state(c);
  for (let i = 0; i < vueltas; i += 1) {
    const salida = machine.step(s, frame(hitAt(punto.x, punto.y)), 100 + i);
    acciones.push(salida.actions);
    s = salida.state;
  }
  return { acciones: acciones, state: s };
}

test('T4/metrica-1: una entrada de 3 pasos emite 3 TAP en orden, con su SLEEP intermedio', () => {
  const c = cfg({ tapSequence: TRES_PASOS(), cooldownMs: 800 });
  const salida = correrConHits(c, 3, { x: 500, y: 600 });
  assert.deepEqual(salida.acciones, [
    [
      // Paso 1: el punto del match, en px nativos del dispositivo.
      { type: 'TAP', source: 'template', anchor: { x: 500, y: 600, space: 'device' } },
      // El hueco hasta el paso 2 es el `waitMs` DEL PASO 2: `waitMs` es lo que
      // se espera ANTES de dar un paso.
      { type: 'SLEEP', ms: 300 },
    ],
    [
      { type: 'TAP', source: 'template', anchor: { x: 100, y: 200, space: 'base' } },
      { type: 'SLEEP', ms: 500 },
    ],
    [
      { type: 'TAP', source: 'template', anchor: { x: 300, y: 400, space: 'base' } },
      // Tras el ultimo no hay hueco que abrir: el `cooldownMs` de siempre, que
      // es lo que separa un tap de su verify.
      { type: 'SLEEP', ms: 800 },
    ],
  ]);
  assert.equal(salida.state.taps, 3, 'cada paso cuenta un tap');
});

test('T4: cada `step` emite UN solo TAP — la regla «un tap por frame» sigue intacta', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  correrConHits(c, 3, { x: 1, y: 2 }).acciones.forEach((acciones, i) => {
    const taps = acciones.filter((a) => a.type === 'TAP');
    assert.equal(taps.length, 1, `el step ${i} emitio ${taps.length} TAP`);
  });
});

test('T4: el indice avanza paso a paso y vuelve a cero al cerrar la secuencia', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  let s = state(c);
  const fases = [];
  for (let i = 0; i < 3; i += 1) {
    s = machine.step(s, frame(hitAt(1, 2)), 100 + i).state;
    fases.push([s.phase, s.paso]);
  }
  assert.deepEqual(fases, [['SEQUENCE', 1], ['SEQUENCE', 2], ['COOLDOWN', 0]]);
});

test('T4: tras el ultimo paso la fase entra en COOLDOWN con el mismo pendingVerify que un tap unico', () => {
  const unico = machine.step(state(cfg()), frame(hitAt(1, 2)), 100).state;
  const secuencia = correrConHits(cfg({ tapSequence: TRES_PASOS() }), 3, { x: 1, y: 2 }).state;
  assert.equal(secuencia.phase, unico.phase);
  assert.equal(secuencia.pendingVerify, unico.pendingVerify);
  assert.equal(secuencia.pendingVerify, 'gone');
});

test('T4: durante la secuencia no hay verify pendiente — el verify es del final', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  let s = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  assert.equal(s.phase, 'SEQUENCE');
  assert.equal(s.pendingVerify, null, 'un verify por paso no es observable sin evidencia por paso');
});

test('T4: el COOLDOWN del final verifica como cualquier otra automatizacion', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  const tras = correrConHits(c, 3, { x: 1, y: 2 }).state;
  const seFue = machine.step(tras, frame(null), 500);
  assert.deepEqual(seFue.state.lastVerify, { ok: true, reason: 'gone' });
  assert.equal(seFue.state.phase, 'SCAN');
});

test("T4: con verify 'none' la secuencia cierra en SCAN y sin pendiente", () => {
  const c = cfg({ tapSequence: TRES_PASOS(), verify: 'none' });
  const tras = correrConHits(c, 3, { x: 1, y: 2 }).state;
  assert.equal(tras.phase, 'SCAN');
  assert.equal(tras.pendingVerify, null);
});

test('T4/metrica-8: un primer paso null pulsa el punto del match', () => {
  const c = cfg({ tapSequence: [null, { x: 100, y: 200 }] });
  const salida = machine.step(state(c), frame(hitAt(742, 913)), 100);
  assert.deepEqual(salida.actions[0].anchor, { x: 742, y: 913, space: 'device' });
});

test('T4/metrica-8: un null en cualquier otra posicion LANZA en vez de pulsar el match', () => {
  // `validate` ya lo rechaza, pero no ve la capa task: esta es la ultima puerta
  // antes de un tap real. Caer en el punto del match seria pulsar donde nadie
  // declaro — la misma postura fail-closed que `verificar`.
  const c = cfg({ tapSequence: [null, { x: 100, y: 200 }] });
  const enSecuencia = state(c, { phase: 'SEQUENCE', paso: 1 });
  enSecuencia.cfg.tapSteps[1] = { point: null, waitMs: 300 };
  assert.throws(() => machine.step(enSecuencia, frame(hitAt(1, 2)), 100), /solo el primer paso/);
});

test('T4/metrica-7: si el disparador se va a mitad, los pasos que quedan no se ejecutan', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  const trasPrimero = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  assert.equal(trasPrimero.phase, 'SEQUENCE');
  const abortado = machine.step(trasPrimero, frame(null), 200);
  assert.deepEqual(
    abortado.actions.filter((a) => a.type === 'TAP'),
    [],
    'el resto serian taps ciegos sobre una pantalla que ya cambio'
  );
  assert.equal(abortado.state.taps, 1, 'solo el paso que si se dio');
  assert.equal(abortado.state.phase, 'SCAN');
  assert.equal(abortado.state.paso, 0, 'la secuencia no se reanuda: el disparador tendra que volver');
});

test('T4: el aborto cuenta como FALLO, no como verify en verde', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  const trasPrimero = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  const abortado = machine.step(trasPrimero, frame(null), 200);
  assert.equal(abortado.state.lastVerify.ok, false);
  assert.equal(abortado.state.lastVerify.reason, 'sequence-aborted');
  assert.equal(abortado.state.misses, trasPrimero.misses + 1, 'el mismo trato que un verify fallido');
  assert.equal(abortado.state.pendingVerify, null);
});

test('T4: un hit por debajo del umbral a mitad de secuencia tambien aborta', () => {
  // El aborto mira el HIT, no que haya candidato: un parecido flojo no es el
  // disparador, y los pasos ciegos dependen de que la pantalla siga siendo la
  // que se esperaba.
  const c = cfg({ tapSequence: TRES_PASOS(), threshold: 0.85 });
  const trasPrimero = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  const flojo = { point: { x: 1, y: 2 }, similarity: 0.5 };
  const salida = machine.step(trasPrimero, frame(flojo), 200);
  assert.deepEqual(salida.actions.filter((a) => a.type === 'TAP'), []);
  assert.equal(salida.state.lastVerify.reason, 'sequence-aborted');
});

test('T4/spec-§S: un TICK a mitad de secuencia no avanza el paso NI reescribe su espera', () => {
  // Un SLEEP no es una espera: el watcher lo convierte en el proximo
  // vencimiento. Emitir aqui el `scanIntervalMs` del TICK reescribiria en
  // silencio el hueco entre un paso y el siguiente, que es de lo que depende
  // que el paso acierte.
  const c = cfg({ tapSequence: TRES_PASOS(), scanIntervalMs: 400 });
  const trasPrimero = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  const perdido = machine.step(trasPrimero, TICK, 200);
  assert.deepEqual(perdido.actions, [], 'sin acciones: el vencimiento del paso anterior sigue en pie');
  assert.equal(perdido.state, trasPrimero, 'el state no cambia: mismo paso, mismos contadores');
});

test('T4: un TICK fuera de la secuencia sigue durmiendo el intervalo de escaneo', () => {
  const c = cfg({ scanIntervalMs: 400, tapSequence: TRES_PASOS() });
  assert.deepEqual(machine.step(state(c), TICK, 10).actions, [{ type: 'SLEEP', ms: 400 }]);
  const tras = correrConHits(c, 3, { x: 1, y: 2 }).state;
  assert.equal(tras.phase, 'COOLDOWN');
  assert.deepEqual(machine.step(tras, TICK, 500).actions, [{ type: 'SLEEP', ms: 400 }]);
});

test('T4/metrica-2: maxTaps alcanzado a mitad de secuencia corta y emite STOP', () => {
  // `maxTaps` cuenta cada PASO, no cada secuencia: el techo acota dedos
  // fantasma, no ciclos.
  const c = cfg({ tapSequence: TRES_PASOS(), stops: { maxRuntimeMs: 600000, maxTaps: 2, maxConsecutiveMisses: 30 } });
  const salida = correrConHits(c, 3, { x: 1, y: 2 });
  assert.deepEqual(salida.acciones[2], [{ type: 'STOP', reason: 'maxTaps' }]);
  assert.equal(salida.state.taps, 2, 'el tercer paso no llego a darse');
  assert.equal(salida.state.phase, 'DONE');
});

test('T4: un stop a mitad de secuencia deja DONE y NO se reanuda', () => {
  const c = cfg({ tapSequence: TRES_PASOS(), stops: { maxRuntimeMs: 600000, maxTaps: 1, maxConsecutiveMisses: 30 } });
  const salida = correrConHits(c, 4, { x: 1, y: 2 });
  assert.equal(salida.state.phase, 'DONE');
  assert.equal(salida.state.taps, 1);
  // DONE absorbe: ni un TAP mas aunque el disparador siga ahi frame tras frame.
  assert.deepEqual(salida.acciones[3], []);
});

test('T4: el tope de runtime tambien corta a mitad de secuencia', () => {
  const c = cfg({ tapSequence: TRES_PASOS(), stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } });
  const trasPrimero = machine.step(state(c), frame(hitAt(1, 2)), 100).state;
  assert.equal(trasPrimero.phase, 'SEQUENCE');
  const salida = machine.step(trasPrimero, frame(hitAt(1, 2)), 2000);
  assert.deepEqual(salida.actions, [{ type: 'STOP', reason: 'maxRuntimeMs' }]);
});

test('T4: el fallback NO recorre la secuencia — sigue siendo UN tap verificado por diff', () => {
  // Los pasos 2..N solo se dan mientras el disparador SIGUE visible, y el
  // fallback es por definicion el caso en que no se ve. Una secuencia a ciegas
  // sobre una pantalla que no se observa es el dedo fantasma que el repo evita.
  const c = cfg({
    tapSequence: TRES_PASOS(),
    fallback: { enabled: true, x: 900, y: 300 },
    fallbackAfterMisses: 2,
  });
  const salida = machine.step(state(c, { misses: 2 }), frame(null, 0.1), 100);
  assert.deepEqual(salida.actions, [
    { type: 'TAP', source: 'fallback', anchor: { x: 900, y: 300, space: 'base' } },
    { type: 'SLEEP', ms: 800 },
  ]);
  assert.equal(salida.state.phase, 'COOLDOWN');
  assert.equal(salida.state.pendingVerify, 'diff');
  assert.equal(salida.state.misses, 2, 'un tap de fallback no reinicia misses');
});

test('T4: `step` sigue sin mutar el state ni con la secuencia en curso', () => {
  const c = cfg({ tapSequence: TRES_PASOS() });
  const congelado = congelarProfundo(state(c, { phase: 'SEQUENCE', paso: 1 }));
  assert.doesNotThrow(() => machine.step(congelado, frame(hitAt(1, 2)), 100));
  assert.doesNotThrow(() => machine.step(congelado, frame(null), 100));
  assert.doesNotThrow(() => machine.step(congelado, TICK, 100));
});

test('T4: el espejo de tapSteps de estos fixtures es el que produce el effective REAL', () => {
  // Estos casos ajustan `tapAt` o `tapSequence` y dejan que el espejo derive
  // `tapSteps`. Si el espejo se quedara atras, la tabla entera estaria probando
  // una forma que `effective` ya no produce.
  const { effective } = require('../src/core/config-validate');
  const objetivo = {
    id: 'd',
    template: 'assets/templates/d@1080x2400.png',
    region: [0, 0, 1080, 2400],
    threshold: 0.85,
    baseResolution: { width: 1080, height: 2400 },
    cooldownMs: 800,
    tapSequence: TRES_PASOS(),
  };
  const ajustes = {
    baseResolution: { width: 1080, height: 2400 },
    scanIntervalMs: 400,
    cooldownMs: 800,
    stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 },
    fallbackAfterMisses: 8,
    fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
    dryRun: true,
  };
  const real = effective(ajustes, objetivo, { targetId: 'd', verify: 'target-gone' });
  assert.deepEqual(cfg({ tapSequence: TRES_PASOS(), cooldownMs: 800 }).tapSteps, real.tapSteps);
});
