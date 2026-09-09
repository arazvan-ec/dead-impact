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

// --- Reglas 3-4: taps y misses --------------------------------------------

const CON_FALLBACK = { enabled: true, x: 900, y: 300 };

test('regla 3: hit en SCAN → misses a 0, TAP template en px nativos y COOLDOWN', () => {
  const c = cfg();
  const s = state(c, { misses: 5, taps: 2 });
  const r = machine.step(s, frame(hitAt(123, 456)), 900);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'template', anchor: { x: 123, y: 456 } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.misses, 0);
  assert.equal(r.state.taps, 3);
  assert.equal(r.state.phase, 'COOLDOWN');
  assert.equal(r.state.pendingSource, 'template');
});

test("regla 3: con verify 'none' el tap no abre COOLDOWN ni deja pendiente", () => {
  const c = cfg({ verify: 'none' });
  const r = machine.step(state(c, { misses: 5 }), frame(hitAt(10, 20)), 0);
  assert.deepEqual(r.actions, [
    { type: 'TAP', source: 'template', anchor: { x: 10, y: 20 } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.phase, 'SCAN');
  assert.equal(r.state.pendingSource, null);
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
    { type: 'TAP', source: 'fallback', anchor: { x: 900, y: 300 } },
    { type: 'SLEEP', ms: c.cooldownMs },
  ]);
  assert.equal(r.state.misses, 8, 'un tap de fallback no reinicia ni incrementa misses');
  assert.equal(r.state.taps, 2);
  assert.equal(r.state.phase, 'COOLDOWN');
  assert.equal(r.state.pendingSource, 'fallback');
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
  assert.equal(r.state.pendingSource, null);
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
    const s = state(c, { phase: 'COOLDOWN', pendingSource: 'template', misses: 4, taps: 1 });
    const r = machine.step(s, caso.evento, 0);
    assert.deepEqual(r.state.lastVerify, { ok: caso.ok, reason: caso.reason }, caso.nombre);
    assert.equal(r.state.phase, 'SCAN', caso.nombre);
    assert.equal(r.state.pendingSource, null, caso.nombre);
    assert.deepEqual(r.actions, [{ type: 'SLEEP', ms: c.scanIntervalMs }], caso.nombre);
    assert.equal(r.state.taps, 1, `${caso.nombre}: el verify no cuenta taps`);
    // ok reinicia misses; !ok lo incrementa (el tap no surtio efecto).
    assert.equal(r.state.misses, caso.ok ? 0 : 5, caso.nombre);
  });
});

test('regla 5 template: el frame de verify no emite TAP aunque el objetivo siga visible', () => {
  const c = cfg();
  const s = state(c, { phase: 'COOLDOWN', pendingSource: 'template' });
  const r = machine.step(s, frame(hitAt(50, 60)), 0);
  assert.equal(r.actions.some((a) => a.type === 'TAP'), false);
});

test('regla 5: el frame de verify no alimenta noise', () => {
  const c = cfg({ fallback: CON_FALLBACK });
  ['template', 'fallback'].forEach((pendiente) => {
    const s = state(c, {
      phase: 'COOLDOWN',
      pendingSource: pendiente,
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
  const s = state(c, Object.assign({ phase: 'COOLDOWN', pendingSource: 'fallback' }, extra || {}));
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
    assert.equal(r.state.pendingSource, null, caso.nombre);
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

// Congela el objeto y todo lo que cuelga de el: si `step` intentara mutar el
// state (o su cfg, o la ventana de ruido), en modo estricto lanzaria.
function congelarProfundo(valor) {
  if (valor === null || typeof valor !== 'object') return valor;
  Object.getOwnPropertyNames(valor).forEach((clave) => congelarProfundo(valor[clave]));
  return Object.freeze(valor);
}

test('congelarProfundo protege de verdad (control del propio test)', () => {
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
    state(c, { phase: 'COOLDOWN', pendingSource: 'template' }),
    state(c, { phase: 'COOLDOWN', pendingSource: 'fallback', noise: [0.01, 0.02, 0.03] }),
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
  assert.deepEqual(taps, [{ type: 'TAP', source: 'template', anchor: { x: 500, y: 1200 } }]);
  assert.equal(s.taps, 1);
  assert.equal(s.misses, 0, 'el verify en gone reinicio misses');
  assert.equal(s.phase, 'SCAN');
  assert.equal(s.pendingSource, null);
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
