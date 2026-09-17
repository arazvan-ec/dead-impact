'use strict';

// `src/runner.js` con la máquina REAL y `toTap` / `screen` / `tapper` falsos:
// aquí se comprueba el bucle (qué llama, en qué orden y con qué), no la
// política — esa es del task-machine y tiene su propia tabla. El caso compuesto
// con los módulos reales lo añade el Job 5.

const test = require('node:test');
const assert = require('node:assert/strict');

const machine = require('../src/core/task-machine');
const { createRunner } = require('../src/runner');

const BASE_RES = { width: 1080, height: 2400 };
const DEVICE_RES = { width: 1440, height: 3200 };
const REGION_DEV = [0, 0, 1440, 3200];

function cfg(extra) {
  const base = {
    template: 'assets/templates/close-loot-bag@1080x2400.png',
    region: [0, 0, 1080, 2400],
    threshold: 0.85,
    fallback: { enabled: false, x: 900, y: 300 },
    fallbackAfterMisses: 8,
    verify: 'target-gone',
    stops: { maxRuntimeMs: 5000, maxTaps: 50, maxConsecutiveMisses: 30 },
    cooldownMs: 800,
    scanIntervalMs: 400,
    fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
    // `effective()` funde `tapAt` y `tapSequence` en esta lista, que es lo
    // unico que la maquina lee para decidir donde pulsa cada paso. Un solo paso
    // sin punto = pulsar el del match, que es lo que estos casos suponian
    // cuando la forma no existia.
    tapSteps: [{ point: null, waitMs: 800 }],
  };
  return Object.assign(base, extra || {});
}

function settings(extra) {
  const base = {
    baseResolution: BASE_RES,
    dryRun: false,
    jitterPx: 3,
    tapDurationMs: { min: 60, max: 140 },
    logEveryFrames: 25,
  };
  return Object.assign(base, extra || {});
}

const HIT = { point: { x: 500, y: 1200 }, similarity: 0.93 };
const FLOJO = { point: { x: 500, y: 1200 }, similarity: 0.5 };

// Doble de `screen`: el guion es una lista de entradas. `null` = frame perdido
// (capture devuelve null); un objeto `{match, diff}` = frame capturado con esa
// observación. Agotado el guion, todos los frames se pierden — así el bucle
// termina por los stops de la máquina y no por quedarse sin datos.
function fakeScreen(guion) {
  const llamadas = { capture: 0, match: [], regionDiff: [], release: 0 };
  let i = 0;
  return {
    llamadas: llamadas,
    capture: function () {
      llamadas.capture += 1;
      const entrada = i < guion.length ? guion[i] : null;
      const indice = i;
      i += 1;
      if (entrada === null) return null;
      return { __i: indice };
    },
    match: function (img, target, region) {
      llamadas.match.push({ img: img, target: target, region: region });
      const entrada = guion[img.__i];
      return entrada.match === undefined ? null : entrada.match;
    },
    regionDiff: function (prev, img, region) {
      llamadas.regionDiff.push({ prev: prev, img: img, region: region });
      const entrada = guion[img.__i];
      return entrada.diff === undefined ? null : entrada.diff;
    },
    release: function () {
      llamadas.release += 1;
    },
  };
}

// Arranca el runner con la máquina real y dobles para todo lo demás. El reloj
// falso solo avanza en `sleep`: así el bucle es determinista y los stops por
// tiempo se alcanzan sin esperar.
function arrancar(opciones) {
  const o = opciones || {};
  const c = o.cfg || cfg();
  const s = o.settings || settings();
  const screen = fakeScreen(o.guion || []);
  const taps = [];
  const logs = [];
  const sleeps = [];
  const toTapArgs = [];
  let reloj = o.startAt === undefined ? 0 : o.startAt;
  const runner = createRunner({
    machine: machine,
    toTap: function (args) {
      toTapArgs.push(args);
      return { point: { x: args.anchor.x + 1, y: args.anchor.y + 2 }, durationMs: 99 };
    },
    cfg: c,
    regionDev: o.regionDev || REGION_DEV,
    baseRes: BASE_RES,
    deviceRes: DEVICE_RES,
    settings: s,
    screen: screen,
    tapper: {
      tap: function (tap) {
        taps.push(tap);
      },
    },
    clock: {
      now: function () {
        return reloj;
      },
    },
    sleep: function (ms) {
      sleeps.push(ms);
      reloj += ms;
    },
    log: function (entrada) {
      logs.push(entrada);
    },
    rng: function () {
      return 0.5;
    },
    isCancelled: o.isCancelled,
  });
  const resultado = runner.run();
  return {
    resultado: resultado,
    taps: taps,
    logs: logs,
    sleeps: sleeps,
    toTapArgs: toTapArgs,
    llamadas: screen.llamadas,
  };
}

test('B6: guion [null, null, hit, gone, null…] → exactamente 1 tapper.tap', () => {
  const r = arrancar({
    guion: [null, null, { match: HIT }, { match: null }],
  });
  assert.deepEqual(r.taps, [{ point: { x: 501, y: 1202 }, durationMs: 99 }]);
  assert.equal(r.resultado.taps, 1);
  assert.equal(r.resultado.misses, 0, 'el verify en gone reinicio misses');
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  // El stop se evalua al principio de cada `step`, asi que salta en el primer
  // evento pasado el limite: 800 (dos TICK + el cooldown del tap) + 400 hasta
  // rebasar 5000 → 5200.
  assert.equal(r.resultado.elapsedMs, 5200);
});

test('B6: el TAP se traduce con toTap y los parametros inyectados', () => {
  const s = settings({ jitterPx: 7, tapDurationMs: { min: 10, max: 20 } });
  const r = arrancar({ guion: [{ match: HIT }], settings: s });
  assert.equal(r.toTapArgs.length, 1);
  const args = r.toTapArgs[0];
  assert.equal(args.source, 'template');
  assert.deepEqual(args.anchor, { x: 500, y: 1200, space: 'device' }, 'ancla del match, en px nativos');
  assert.equal(args.baseRes, BASE_RES);
  assert.equal(args.deviceRes, DEVICE_RES);
  assert.equal(args.jitterPx, 7);
  assert.deepEqual(args.tapDurationMs, { min: 10, max: 20 });
  assert.equal(typeof args.rng, 'function');
});

test('B6: dryRun → tapper.tap nunca se llama y el log lleva el tap', () => {
  const r = arrancar({
    guion: [{ match: HIT }, { match: null }],
    settings: settings({ dryRun: true }),
  });
  assert.deepEqual(r.taps, [], 'en dryRun no se toca la pantalla');
  const entradas = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(entradas.length, 1);
  assert.equal(entradas[0].dryRun, true);
  assert.deepEqual(entradas[0].tap, { point: { x: 501, y: 1202 }, durationMs: 99 });
  assert.equal(r.resultado.taps, 1, 'dryRun cuenta el tap igual');
});

test('B6: frame null → TICK; no cuenta miss y para por maxRuntimeMs', () => {
  const r = arrancar({ guion: [null, null, null], cfg: cfg({ stops: { maxRuntimeMs: 2000, maxTaps: 50, maxConsecutiveMisses: 30 } }) });
  assert.equal(r.resultado.misses, 0, 'un frame perdido no es un miss');
  assert.equal(r.resultado.taps, 0);
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  assert.equal(r.llamadas.match.length, 0, 'sin frame no hay match que buscar');
  assert.deepEqual(r.sleeps, [400, 400, 400, 400, 400], 'cada TICK duerme el intervalo de escaneo');
});

test('B6: los misses reales si cuentan y paran por maxConsecutiveMisses', () => {
  const guion = [];
  for (let i = 0; i < 5; i += 1) guion.push({ match: FLOJO });
  const r = arrancar({
    guion: guion,
    cfg: cfg({ stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 3 } }),
  });
  assert.deepEqual(r.resultado.stop, { reason: 'maxConsecutiveMisses' });
  assert.equal(r.resultado.misses, 3);
  assert.deepEqual(r.taps, []);
});

test('B6: isCancelled → stop user, sin capturar mas frames', () => {
  let veces = 0;
  const r = arrancar({
    guion: [{ match: null }, { match: null }, { match: HIT }],
    isCancelled: function () {
      veces += 1;
      return veces > 2;
    },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
  assert.equal(r.llamadas.capture, 2, 'se corta antes de capturar el tercer frame');
  assert.deepEqual(r.taps, []);
  assert.equal(r.resultado.misses, 2);
  assert.ok(r.logs.some((e) => e.kind === 'stop' && e.reason === 'user'));
});

test('B6: sin isCancelled inyectado el bucle funciona igual', () => {
  const r = arrancar({ guion: [null] });
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
});

test('B6: fallback deshabilitado → regionDiff nunca se llama y el diff va null', () => {
  const r = arrancar({ guion: [{ match: null, diff: 0.5 }, { match: null, diff: 0.5 }, { match: null, diff: 0.5 }] });
  assert.deepEqual(r.llamadas.regionDiff, [], 'un diff por frame cuesta una llamada Java: no se paga si no se usa');
});

test('B6: fallback habilitado → regionDiff con el frame anterior y la region del dispositivo', () => {
  const c = cfg({
    fallback: { enabled: true, x: 900, y: 300 },
    fallbackAfterMisses: 2,
    fallbackVerify: { noiseFactor: 3, minSamples: 2, window: 8 },
    stops: { maxRuntimeMs: 4000, maxTaps: 50, maxConsecutiveMisses: 30 },
  });
  const r = arrancar({
    guion: [
      { match: null, diff: 0.01 },
      { match: null, diff: 0.02 },
      { match: null, diff: null },
      { match: null, diff: 0.9 },
    ],
    cfg: c,
  });
  assert.equal(r.llamadas.regionDiff.length, 4);
  assert.equal(r.llamadas.regionDiff[0].prev, null, 'el primer frame no tiene anterior');
  assert.deepEqual(r.llamadas.regionDiff[0].img, { __i: 0 });
  assert.deepEqual(r.llamadas.regionDiff[1].prev, { __i: 0 }, 'prev es el frame anterior');
  assert.deepEqual(r.llamadas.regionDiff[1].region, REGION_DEV, 'la region llega ya escalada');
  // Dos misses con ruido → el tercer frame dispara el fallback y el cuarto lo
  // verifica con diff 0.9 sobre un baseline de 0.02.
  assert.equal(r.toTapArgs.length, 1);
  assert.equal(r.toTapArgs[0].source, 'fallback');
  assert.deepEqual(r.toTapArgs[0].anchor, { x: 900, y: 300, space: 'base' }, 'ancla del fallback en baseResolution');
  assert.deepEqual(r.taps, [{ point: { x: 901, y: 302 }, durationMs: 99 }]);
});

test('B6: match recibe el frame, el target con su plantilla y la region escalada', () => {
  const c = cfg();
  const r = arrancar({ guion: [{ match: null }], cfg: c });
  assert.equal(r.llamadas.match.length, 1);
  assert.deepEqual(r.llamadas.match[0].img, { __i: 0 });
  assert.deepEqual(r.llamadas.match[0].target, { template: c.template },
    'el descriptor es explicito: solo la plantilla, no el cfg entero');
  assert.deepEqual(r.llamadas.match[0].region, REGION_DEV);
});

test('B6: un cfg sin plantilla falla al construir el runner, no en el movil', () => {
  const c = cfg();
  delete c.template;
  assert.throws(() => arrancar({ guion: [{ match: null }], cfg: c }), /cfg.template ausente/);
});

test('B6: log solo con candidato, TAP, STOP o cambio de verify, mas el latido', () => {
  // logEveryFrames alto: sin latido, para aislar el resto de motivos.
  const r = arrancar({
    guion: [null, { match: null }, { match: FLOJO }, { match: HIT }, { match: null }],
    settings: settings({ logEveryFrames: 1000 }),
    cfg: cfg({ stops: { maxRuntimeMs: 4000, maxTaps: 50, maxConsecutiveMisses: 30 } }),
  });
  const kinds = r.logs.map((e) => e.kind);
  assert.deepEqual(kinds, ['match', 'match', 'tap', 'verify', 'stop']);
  const candidatos = r.logs.filter((e) => e.kind === 'match');
  assert.equal(candidatos[0].similarity, FLOJO.similarity, 'el log trae la similarity que hay que tunear');
  assert.equal(candidatos[1].similarity, HIT.similarity);
  const verify = r.logs.filter((e) => e.kind === 'verify')[0];
  assert.deepEqual(verify.verify, { ok: true, reason: 'gone' });
  assert.equal(r.logs.filter((e) => e.kind === 'stop')[0].reason, 'maxRuntimeMs');
});

test('B6: ni los frames perdidos ni los misses sin candidato ensucian el log', () => {
  const r = arrancar({
    guion: [null, { match: null }, null, { match: null }],
    settings: settings({ logEveryFrames: 1000 }),
    cfg: cfg({ stops: { maxRuntimeMs: 2000, maxTaps: 50, maxConsecutiveMisses: 30 } }),
  });
  assert.deepEqual(r.logs.map((e) => e.kind), ['stop']);
});

test('B6: latido cada settings.logEveryFrames frames', () => {
  const r = arrancar({
    guion: [null, null, null, null, null, null],
    settings: settings({ logEveryFrames: 3 }),
    cfg: cfg({ stops: { maxRuntimeMs: 2800, maxTaps: 50, maxConsecutiveMisses: 30 } }),
  });
  const latidos = r.logs.filter((e) => e.kind === 'heartbeat');
  assert.equal(latidos.length, 2, 'siete frames con latido cada 3 → frames 3 y 6');
  assert.deepEqual(latidos.map((e) => e.frames), [3, 6]);
});

test('B6: el verify solo se registra cuando cambia', () => {
  const c = cfg({ stops: { maxRuntimeMs: 6000, maxTaps: 50, maxConsecutiveMisses: 30 } });
  const r = arrancar({
    guion: [{ match: HIT }, { match: null }, { match: HIT }, { match: null }],
    settings: settings({ logEveryFrames: 1000 }),
    cfg: c,
  });
  const verificaciones = r.logs.filter((e) => e.kind === 'verify');
  assert.equal(verificaciones.length, 1, 'el segundo gone es el mismo veredicto: no se repite');
  assert.equal(r.resultado.taps, 2);
});

// --- E1: caso compuesto ----------------------------------------------------
//
// Los mismos módulos que compone `main.js`, sin dobles de política: máquina,
// `toTap`, `effective` y `scaleRect` REALES sobre la config REAL de
// `src/config/`. Solo el mundo exterior es falso (pantalla, tapper, reloj).
// Es el único test que prueba que las piezas de los cuatro streams encajan
// entre sí; los de arriba prueban el bucle en aislamiento.

const settingsReales = require('../src/config/settings');
const targetsReales = require('../src/config/targets');
const { effective } = require('../src/core/config-validate');
const { scaleRect } = require('../src/core/scaling');
const { toTap } = require('../src/core/target-resolver');
const { makeRng } = require('../src/core/humanize');

const DEVICE_E1 = { width: 1440, height: 3200 };
// Un candidato dentro de la region escalada, en px NATIVOS del dispositivo:
// es lo que devolvería el motor de match, y no debe escalarse en ningún sitio.
const HIT_E1 = { point: { x: 1150, y: 2080 }, similarity: 0.93 };

// Stops de test: los reales (30 misses, 10 min) pedirían un guion enorme.
// maxConsecutiveMisses sigue por encima de `fallbackAfterMisses` (8), que es
// la invariante que `effective` comprueba.
const STOPS_E1 = { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 12 };

function componer(opciones) {
  const o = opciones || {};
  const id = 'close-loot-bag';
  const task = { targetId: id, verify: 'target-gone', stops: STOPS_E1 };
  // Composición idéntica a la de `main.js`: el id entra por `target.id`.
  const c = effective(settingsReales, Object.assign({ id: id }, targetsReales[id]), task);
  const s = Object.assign({}, settingsReales, o.settings || {});
  const regionDev = scaleRect(c.region, s.baseResolution, DEVICE_E1);

  const screen = fakeScreen(o.guion || []);
  const taps = [];
  const logs = [];
  let reloj = 0;
  const runner = createRunner({
    machine: machine,
    toTap: toTap,
    cfg: c,
    regionDev: regionDev,
    baseRes: s.baseResolution,
    deviceRes: DEVICE_E1,
    settings: s,
    screen: screen,
    tapper: { tap: function (tap) { taps.push(tap); } },
    clock: { now: function () { return reloj; } },
    sleep: function (ms) { reloj += ms; },
    log: function (entrada) { logs.push(entrada); },
    rng: makeRng(1),
  });
  return { cfg: c, regionDev: regionDev, resultado: runner.run(), taps: taps, logs: logs, llamadas: screen.llamadas };
}

// Guion del plan: nada, nada, el objetivo, y ya nunca más.
function guionE1() {
  const guion = [{ match: null }, { match: null }, { match: HIT_E1 }, { match: null }];
  for (let i = 0; i < STOPS_E1.maxConsecutiveMisses; i += 1) guion.push({ match: null });
  return guion;
}

test('E1: config real + maquina real + toTap real → exactamente 1 tap y stop por misses', () => {
  const r = componer({ guion: guionE1(), settings: { dryRun: false } });

  assert.equal(r.taps.length, 1, 'el hit se toca una vez; el resto del guion son misses');
  assert.equal(r.resultado.taps, 1);
  assert.deepEqual(r.resultado.stop, { reason: 'maxConsecutiveMisses' });
  assert.equal(r.resultado.misses, STOPS_E1.maxConsecutiveMisses);

  // El ancla del template NO se escala: el tap cae sobre el punto del match,
  // movido como mucho `jitterPx`. Escalarlo (el error que `scaling.js` existe
  // para no cometer) lo dejaria a cientos de px del boton.
  const punto = r.taps[0].point;
  assert.ok(Math.abs(punto.x - HIT_E1.point.x) <= settingsReales.jitterPx, 'x dentro del jitter');
  assert.ok(Math.abs(punto.y - HIT_E1.point.y) <= settingsReales.jitterPx, 'y dentro del jitter');
  assert.ok(Number.isInteger(punto.x) && Number.isInteger(punto.y), 'px enteros');
  assert.ok(r.taps[0].durationMs >= settingsReales.tapDurationMs.min
    && r.taps[0].durationMs <= settingsReales.tapDurationMs.max, 'duracion dentro del rango');
});

test('E1: la region del target se escala una vez y es la que ve screen.match', () => {
  const r = componer({ guion: guionE1(), settings: { dryRun: false } });
  const base = settingsReales.baseResolution;
  const region = targetsReales['close-loot-bag'].region;
  assert.deepEqual(r.regionDev, [
    Math.round(region[0] * DEVICE_E1.width / base.width),
    Math.round(region[1] * DEVICE_E1.height / base.height),
    Math.round(region[2] * DEVICE_E1.width / base.width),
    Math.round(region[3] * DEVICE_E1.height / base.height),
  ]);
  r.llamadas.match.forEach((llamada) => {
    assert.deepEqual(llamada.region, r.regionDev, 'todos los frames miran la misma region escalada');
  });
});

test('E1: con el fallback deshabilitado (config real) 8 misses no producen tap a ciegas', () => {
  const r = componer({ guion: guionE1(), settings: { dryRun: false } });
  assert.equal(r.cfg.fallback.enabled, false, 'salvaguarda del spec: sin calibrar, no hay tap a ciegas');
  assert.ok(r.resultado.misses > r.cfg.fallbackAfterMisses, 'se rebaso el umbral del fallback');
  assert.equal(r.taps.length, 1, 'y aun asi el unico tap es el del template');
  assert.deepEqual(r.llamadas.regionDiff, [], 'sin fallback no se paga el diff');
});

test('E1: con los settings REALES (dryRun true) no se toca la pantalla', () => {
  const r = componer({ guion: guionE1() });
  assert.equal(settingsReales.dryRun, true, 'el default embarcado es dryRun');
  assert.deepEqual(r.taps, [], 'dryRun no llega al tapper');
  const entradas = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(entradas.length, 1);
  assert.equal(entradas[0].dryRun, true);
  assert.equal(entradas[0].source, 'template');
  assert.equal(r.resultado.taps, 1, 'pero el tap se cuenta igual');
});

test('E2: el registro real de la tarea compone con la config real', () => {
  const taskReal = require('../src/tasks/close-loot-bag');
  assert.ok(targetsReales[taskReal.targetId], 'la tarea apunta a un target que existe');
  const c = effective(
    settingsReales,
    Object.assign({ id: taskReal.targetId }, targetsReales[taskReal.targetId]),
    taskReal
  );
  // Los stops embarcados, sin overrides: es lo que correra en el movil.
  assert.deepEqual(c.stops, settingsReales.stops);
  assert.equal(c.verify, 'target-gone');
  assert.equal(c.template, targetsReales[taskReal.targetId].template);
  assert.ok(c.fallbackAfterMisses < c.stops.maxConsecutiveMisses,
    'el fallback tiene que poder actuar antes que el stop');
});
