'use strict';

// Tabla de casos de `src/core/watcher.js` — el bucle que vigila N
// automatizaciones a la vez. Es el hermano multi-automatización de
// `src/runner.js`: tampoco decide política (eso es del task-machine), pero sí
// es dueño del ARBITRAJE entre automatizaciones, que el runner no tenía:
// quién consume el único tap del frame, quién está vencida y cuánto duerme el
// bucle.
//
// Las reglas 1–9 y su orden están en
// `.claude/flywheel/specs/overlay-config-mode.plan.md` §`src/core/watcher.js`.
// Aquí hay un caso por regla, no ejemplos sueltos.
//
// Corre en Node 22: la norma de sintaxis de `test/rhino-compat` aplica a `src/`
// y `main.js`, no a `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');

const { createWatcher } = require('../src/core/watcher');
const { settingsFalsos } = require('./fixtures');

const DEVICE_RES = { width: 1440, height: 3200 };
const BASE_RES = { width: 1080, height: 2400 };

// cfg con la forma que produce `effective()`. El `id` viaja dentro porque es lo
// que el composition root le pone (`Object.assign({id: id}, target)`), y es la
// forma que tiene la máquina falsa de saber de quién es el state que recibe.
function cfg(id, extra) {
  const base = {
    id: id,
    template: 'assets/templates/' + id + '@1080x2400.png',
    region: [0, 0, 1080, 2400],
    threshold: 0.85,
    mode: 'act',
    tapAt: null,
    baseResolution: BASE_RES,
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

function automatizacion(id, extra) {
  return { id: id, cfg: cfg(id, extra), regionDev: [0, 0, 1440, 3200] };
}

// Doble de la máquina: un guion de salidas por id. Cada paso es
// `{actions, cambios}`; agotado el guion, todo son SLEEP de `scanIntervalMs`,
// así que el bucle nunca se queda sin datos y termina por un stop global.
//
// `nacenDone` deja un id en DONE desde `init`, que es como se prueba la regla
// 3a sin tener que conducir la máquina hasta ahí.
function maquinaFalsa(opciones) {
  const o = opciones || {};
  const guiones = o.guiones || {};
  const nacenDone = o.nacenDone || [];
  const indices = {};
  const pasos = [];
  return {
    pasos: pasos,
    esHit: function (match, threshold) {
      return !!match && match.similarity >= threshold;
    },
    init: function (c, now) {
      const done = nacenDone.indexOf(c.id) !== -1;
      return {
        cfg: c,
        phase: done ? 'DONE' : 'SCAN',
        taps: 0,
        misses: 0,
        detections: 0,
        startedAt: now,
        lastVerify: null,
        stop: done ? { reason: 'maxTaps' } : null,
      };
    },
    step: function (state, event, now) {
      const id = state.cfg.id;
      pasos.push({ id: id, event: event, now: now });
      const guion = guiones[id] || [];
      const i = indices[id] === undefined ? 0 : indices[id];
      indices[id] = i + 1;
      const paso = i < guion.length ? guion[i] : null;
      if (!paso) {
        return { state: state, actions: [{ type: 'SLEEP', ms: state.cfg.scanIntervalMs }] };
      }
      return {
        state: Object.assign({}, state, paso.cambios || {}),
        actions: paso.actions || [],
      };
    },
  };
}

// Doble de `screen`: mismo guion que en `runner.test.js` — `null` = frame
// perdido, `{match, diff}` = frame capturado con esa observación. Agotado el
// guion todos los frames se pierden.
function pantallaFalsa(guion) {
  const llamadas = { capture: 0, match: [], regionDiff: [] };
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
      const observacion = entrada.match;
      if (observacion === undefined || observacion === null) return null;
      // Un guion puede dar una observación distinta por id: `{match: {<id>: …}}`.
      if (observacion.similarity !== undefined) return observacion;
      const porId = observacion[target.__id];
      return porId === undefined ? null : porId;
    },
    regionDiff: function (prev, img, region) {
      llamadas.regionDiff.push({ prev: prev, img: img, region: region });
      const entrada = guion[img.__i];
      return entrada.diff === undefined ? null : entrada.diff;
    },
  };
}

// Arranca el watcher con dobles para todo. El reloj falso solo avanza en
// `sleep`, igual que en `runner.test.js`: el bucle es determinista y los stops
// por tiempo se alcanzan sin esperar.
function arrancar(opciones) {
  const o = opciones || {};
  const automations = o.automations || [];
  const s = settingsFalsos(o.settings || {});
  const machine = o.machine || maquinaFalsa({});
  const screen = o.screen || pantallaFalsa(o.guion || []);
  const taps = [];
  const logs = [];
  const sleeps = [];
  const publicados = [];
  const toTapArgs = [];
  let reloj = o.startAt === undefined ? 0 : o.startAt;
  const watcher = createWatcher({
    machine: machine,
    toTap: o.toTap || function (args) {
      toTapArgs.push(args);
      return { point: { x: args.anchor.x + 1, y: args.anchor.y + 2 }, durationMs: 99 };
    },
    automations: automations,
    deviceRes: o.deviceRes || DEVICE_RES,
    settings: s,
    screen: screen,
    tapper: { tap: function (tap) { taps.push(tap); } },
    clock: { now: function () { return reloj; } },
    sleep: function (ms) { sleeps.push(ms); reloj += ms; },
    log: function (entrada) { logs.push(entrada); },
    rng: function () { return 0.5; },
    isCancelled: o.isCancelled,
    publish: function (estado) { publicados.push(estado); },
  });
  return {
    resultado: watcher.run(),
    taps: taps,
    logs: logs,
    sleeps: sleeps,
    publicados: publicados,
    toTapArgs: toTapArgs,
    pasos: machine.pasos,
    llamadas: screen.llamadas,
    settings: s,
  };
}

// --- C3: esqueleto y stops globales ---------------------------------------

test('C3 regla 1: isCancelled → stop user, y ni se captura pantalla', () => {
  let veces = 0;
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('b')],
    isCancelled: function () { veces += 1; return true; },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
  assert.equal(r.llamadas.capture, 0, 'el ■ de la burbuja corta antes de capturar');
  assert.equal(veces, 1);
  assert.deepEqual(r.logs.filter((e) => e.kind === 'stop'), [{ kind: 'stop', reason: 'user' }]);
});

test('C3 regla 1: isCancelled se consulta en cada vuelta, no solo al entrar', () => {
  let veces = 0;
  const r = arrancar({
    automations: [automatizacion('a')],
    guion: [{ match: null }, { match: null }, { match: null }],
    isCancelled: function () { veces += 1; return veces > 3; },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
  assert.equal(r.llamadas.capture, 3, 'se corta antes de capturar el cuarto frame');
});

test('C3 regla 2: maxRuntimeMs con reloj falso → stop maxRuntimeMs', () => {
  const r = arrancar({
    automations: [automatizacion('a')],
    settings: { stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  // El reloj solo avanza en `sleep`: 400 por vuelta (scanIntervalMs) hasta
  // alcanzar 1000 → tres vueltas y el stop en la cuarta.
  assert.equal(r.resultado.elapsedMs, 1200);
  assert.deepEqual(r.sleeps, [400, 400, 400]);
});

test('C3 regla 2: el maxRuntimeMs del watcher es el GLOBAL de settings, no el de una cfg', () => {
  // Cada automatización tiene además su propio `stops.maxRuntimeMs` dentro de
  // su cfg, que aplica su máquina y apaga solo esa automatización. El del bucle
  // es el de settings: son dos cotas distintas y confundirlas dejaría el run
  // entero a merced de la cfg más corta.
  const r = arrancar({
    automations: [automatizacion('a', { stops: { maxRuntimeMs: 100, maxTaps: 50, maxConsecutiveMisses: 30 } })],
    settings: { stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.resultado.elapsedMs, 1200, 'el bucle vive hasta el maxRuntimeMs de settings');
});

test('C3 regla 3a: todas las no-off en DONE → stop all-done', () => {
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('b')],
    machine: maquinaFalsa({ nacenDone: ['a', 'b'] }),
  });
  assert.deepEqual(r.resultado.stop, { reason: 'all-done' });
  assert.equal(r.llamadas.capture, 0);
  assert.deepEqual(r.sleeps, [], 'no llega a dormir: para en la primera vuelta');
});

test('C3 regla 3a: el CASO MIXTO — unas off y el resto DONE → all-done igual', () => {
  // Es el caso que se queda sin definir si «todas en DONE» se mira sobre el
  // array entero: una en `off` nunca llega a DONE, así que el bucle seguiría
  // vivo para siempre sin nadie a quien atender.
  const r = arrancar({
    automations: [
      automatizacion('apagada', { mode: 'off' }),
      automatizacion('b'),
      automatizacion('c'),
    ],
    machine: maquinaFalsa({ nacenDone: ['b', 'c'] }),
  });
  assert.deepEqual(r.resultado.stop, { reason: 'all-done' });
  assert.equal(r.llamadas.capture, 0);
});

test('C3 regla 3a: una sola no-off viva basta para que no haya all-done', () => {
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('viva')],
    machine: maquinaFalsa({ nacenDone: ['a'] }),
    settings: { stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  assert.ok(r.llamadas.capture > 0, 'la que sigue viva se atiende');
});

test('C3 regla 3a: con TODAS en off no hay all-done — no hay ninguna encendida que acabar', () => {
  // `all-done` significa «las encendidas terminaron»; sin ninguna encendida no
  // ha terminado nada, y el run sigue vivo esperando a que el panel encienda
  // alguna. Lo cierran ■ o `maxRuntimeMs`.
  const r = arrancar({
    automations: [automatizacion('a', { mode: 'off' }), automatizacion('b', { mode: 'off' })],
    settings: { stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  assert.equal(r.llamadas.capture, 0, 'sin detectores encendidos no se captura');
});

test('C3: el resultado lleva una fila por automatización, incluidas las off', () => {
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('apagada', { mode: 'off' })],
    machine: maquinaFalsa({ nacenDone: ['a'] }),
  });
  assert.deepEqual(Object.keys(r.resultado.byId).sort(), ['a', 'apagada']);
  assert.deepEqual(r.resultado.byId.a, { taps: 0, misses: 0, detections: 0, stop: { reason: 'maxTaps' } });
  assert.deepEqual(r.resultado.byId.apagada, { taps: 0, misses: 0, detections: 0, stop: null });
});

test('C3: el descriptor de plantilla se construye una vez por id y falla de inmediato si falta', () => {
  // Nota 4 de `close-loot-bag.plan.md` §Notas de contrato resueltas: pasar `cfg`
  // entero a `screen.match` funciona (el merge plano arrastra `template`) pero
  // deja el acoplamiento invisible, y con N automatizaciones el fallo llegaría
  // al móvil sin que ningún test lo viera. Se falla al construir, no por frame.
  assert.throws(
    () => arrancar({ automations: [automatizacion('a'), automatizacion('sin-plantilla', { template: null })] }),
    /template/
  );
  assert.throws(
    () => arrancar({ automations: [automatizacion('a', { template: 42 })] }),
    /template/
  );
  // Tambien las `off`: hoy no matchean, pero el panel puede encenderlas en
  // mitad del run y entonces ya no habria donde fallar.
  assert.throws(
    () => arrancar({ automations: [automatizacion('a', { mode: 'off', template: undefined })] }),
    /template/
  );
});

test('C3: sin automatizaciones el bucle no revienta y para por su cota global', () => {
  const r = arrancar({
    automations: [],
    settings: { stops: { maxRuntimeMs: 1000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
  assert.deepEqual(r.resultado.byId, {});
  assert.equal(r.llamadas.capture, 0);
});
