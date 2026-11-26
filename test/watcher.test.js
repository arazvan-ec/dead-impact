'use strict';

// Tabla de casos de `src/core/watcher.js` — el bucle que vigila N
// automatizaciones a la vez. Es el hermano multi-automatización de
// `src/runner.js`: tampoco decide política (eso es del task-machine), pero sí
// es dueño del ARBITRAJE entre automatizaciones, que el runner no tenía:
// quién consume el único tap del frame, quién está vencida y cuánto duerme el
// bucle.
//
// Las reglas 1–9 y su orden están en
// `docs/flywheel-legacy/specs/overlay-config-mode.plan.md` §`src/core/watcher.js`.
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
function TPL(id) {
  return 'assets/templates/' + id + '@1080x2400.png';
}

// Observación distinta por automatización en el mismo frame: la pantalla las
// distingue por el descriptor, que es `{template}` y nada más.
function porId(mapa) {
  const salida = {};
  Object.keys(mapa).forEach((id) => { salida[TPL(id)] = mapa[id]; });
  return salida;
}

function cfg(id, extra) {
  const base = {
    id: id,
    template: TPL(id),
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
      // Agotado el guion, todo son SLEEP de `scanIntervalMs`: el bucle nunca se
      // queda sin datos y termina por un stop global.
      if (!paso) {
        return { state: state, actions: [{ type: 'SLEEP', ms: state.cfg.scanIntervalMs }] };
      }
      return paso(state);
    },
  };
}

// Pasos de guion de la máquina falsa. Cada uno es `(state) → {state, actions}`,
// como la máquina real: así los contadores avanzan de verdad y el watcher no
// puede fingir que los lleva él.
function TAP(x, y, extra) {
  return function (state) {
    return {
      state: Object.assign({}, state, { taps: state.taps + 1, phase: 'COOLDOWN' }, extra || {}),
      actions: [
        { type: 'TAP', source: 'template', anchor: { x: x, y: y, space: 'device' } },
        { type: 'SLEEP', ms: state.cfg.cooldownMs },
      ],
    };
  };
}

function MISS() {
  return function (state) {
    return {
      state: Object.assign({}, state, { misses: state.misses + 1 }),
      actions: [{ type: 'SLEEP', ms: state.cfg.scanIntervalMs }],
    };
  };
}

function DORMIR(ms) {
  return function (state) {
    return { state: state, actions: [{ type: 'SLEEP', ms: ms }] };
  };
}

function VERIFY(veredicto) {
  return function (state) {
    return {
      state: Object.assign({}, state, {
        phase: 'SCAN',
        lastVerify: veredicto,
        misses: veredicto.ok ? 0 : state.misses + 1,
      }),
      actions: [{ type: 'SLEEP', ms: state.cfg.scanIntervalMs }],
    };
  };
}

function PARAR(reason) {
  return function (state) {
    return {
      state: Object.assign({}, state, { phase: 'DONE', stop: { reason: reason } }),
      actions: [{ type: 'STOP', reason: reason }],
    };
  };
}

const HIT = { point: { x: 500, y: 1200 }, similarity: 0.93 };
const FLOJO = { point: { x: 500, y: 1200 }, similarity: 0.5 };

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
      // El guion da la misma observación a todas, o una por id vía `porId()`.
      if (observacion.similarity !== undefined) return observacion;
      const suya = observacion[target.template];
      return suya === undefined ? null : suya;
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
    isPaused: o.isPaused,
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

// --- C4: O.4, los tres modos en el mismo frame -----------------------------
//
// `off` → ni match ni máquina. `detect` y `act` corren la MISMA máquina
// completa (A2-D1) y la única diferencia es si el gesto se ejecuta: en `detect`
// el tap se calcula y se loguea sin ejecutarlo, que es el `dryRun` por
// automatización que promete §R del spec.

// Un frame, tres automatizaciones y parada justo después: `maxRuntimeMs` 800
// coincide con el `cooldownMs` que dejan pendiente las que pulsan, así que la
// segunda vuelta no llega a capturar.
function tresModos(opciones) {
  const o = opciones || {};
  return arrancar({
    automations: [
      automatizacion('apagada', Object.assign({ mode: 'off' }, o.extraApagada || {})),
      automatizacion('detectora', Object.assign({ mode: 'detect' }, o.extraDetectora || {})),
      automatizacion('actuante', Object.assign({ mode: 'act' }, o.extraActuante || {})),
    ],
    machine: maquinaFalsa({
      guiones: {
        apagada: [TAP(10, 10)],
        detectora: o.guionDetectora || [TAP(300, 400)],
        actuante: o.guionActuante || [TAP(700, 800)],
      },
    }),
    guion: [{ match: porId({ apagada: HIT, detectora: HIT, actuante: HIT }), diff: 0.4 }],
    settings: Object.assign(
      { dryRun: false, stops: { maxRuntimeMs: 800, maxTaps: 50, maxConsecutiveMisses: 30 } },
      o.settings || {}
    ),
  });
}

test('C4 (O.4): con off/detect/act solo se hace match de dos, y la off ni pisa la maquina', () => {
  const r = tresModos({});
  assert.equal(r.llamadas.capture, 1, 'una sola captura para todas');
  assert.equal(r.llamadas.match.length, 2, 'la `off` no paga el match, que es lo que domina el frame');
  const plantillas = r.llamadas.match.map((ll) => ll.target.template);
  assert.deepEqual(plantillas, [TPL('detectora'), TPL('actuante')], 'y en el orden del array');
  assert.deepEqual(r.pasos.map((p) => p.id), ['detectora', 'actuante'], 'la `off` tampoco corre la maquina');
});

test('C4 (O.4): el tap real es SOLO de la de act; la de detect si avanza y cuenta deteccion', () => {
  const r = tresModos({});
  // El gesto: uno y solo uno.
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }], 'solo pulsa la de act');
  // Pero la de `detect` corrio la maquina completa y resolvio SU tap: es lo que
  // el owner mira para calibrar antes de armar la accion (A2-D1, O.7.3).
  const entradas = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(entradas.length, 2, 'las dos registran su tap resuelto');
  const detect = entradas.filter((e) => e.id === 'detectora')[0];
  assert.equal(detect.dryRun, true);
  assert.equal(detect.suppressedBy, 'mode');
  assert.deepEqual(detect.tap, { point: { x: 301, y: 402 }, durationMs: 99 }, 'dice DONDE pulsaria');
  const act = entradas.filter((e) => e.id === 'actuante')[0];
  assert.equal(act.dryRun, false);
  assert.equal(act.suppressedBy, null);
  // Y las dos suman su deteccion y su tap.
  assert.equal(r.resultado.byId.detectora.detections, 1);
  assert.equal(r.resultado.byId.detectora.taps, 1, 'la maquina avanzo igual (A2-D1)');
  assert.equal(r.resultado.byId.actuante.detections, 1);
  assert.equal(r.resultado.byId.actuante.taps, 1);
  assert.deepEqual(r.resultado.byId.apagada, { taps: 0, misses: 0, detections: 0, stop: null });
});

test('C4: `detections` cuenta hits, no candidatos — y con el predicado de la maquina', () => {
  const r = arrancar({
    automations: [automatizacion('flojo', { mode: 'detect' }), automatizacion('bueno', { mode: 'detect' })],
    machine: maquinaFalsa({ guiones: { flojo: [MISS()], bueno: [TAP(1, 2)] } }),
    guion: [{ match: porId({ flojo: FLOJO, bueno: HIT }) }],
    settings: { stops: { maxRuntimeMs: 400, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.resultado.byId.flojo.detections, 0, 'por debajo del umbral no es deteccion');
  assert.equal(r.resultado.byId.bueno.detections, 1);
  // Un candidato flojo sí se registra en el log: es lo que el owner mira para
  // decidir si baja el threshold.
  const matches = r.logs.filter((e) => e.kind === 'match');
  assert.deepEqual(matches.map((e) => e.id).sort(), ['bueno', 'flojo']);
});

test('C4: los contadores son independientes por id', () => {
  const r = arrancar({
    automations: [
      automatizacion('pulsa', { mode: 'act' }),
      automatizacion('falla', { mode: 'act' }),
    ],
    machine: maquinaFalsa({
      guiones: {
        pulsa: [TAP(700, 800), VERIFY({ ok: true, reason: 'gone' })],
        falla: [MISS(), MISS()],
      },
    }),
    guion: [{ match: porId({ pulsa: HIT }) }, { match: porId({ pulsa: HIT }) }],
    settings: { dryRun: false, stops: { maxRuntimeMs: 1300, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.resultado.byId.pulsa.taps, 1);
  assert.equal(r.resultado.byId.pulsa.misses, 0);
  assert.equal(r.resultado.byId.falla.taps, 0);
  assert.equal(r.resultado.byId.falla.misses, 2, 'los misses de una no contaminan a la otra');
  // `pulsa` ve UN solo frame con su objetivo: en el segundo esta en su
  // `cooldownMs` (800) y no esta vencida, mientras `falla` sigue escaneando a
  // 400. Es el ritmo por automatizacion en accion (A2-D4) y el motivo de que
  // los contadores no puedan ser un agregado del bucle.
  assert.equal(r.resultado.byId.pulsa.detections, 1);
  assert.equal(r.resultado.byId.falla.detections, 0);
});

test('C4: `diff` y `prev` solo se pagan con fallback.enabled, y por id', () => {
  const r = tresModos({
    extraDetectora: { fallback: { enabled: true, x: 900, y: 300 } },
  });
  assert.equal(r.llamadas.regionDiff.length, 1, 'solo la que tiene el fallback habilitado paga el diff');
  assert.equal(r.llamadas.regionDiff[0].prev, null, 'el primer frame no tiene anterior');
  assert.deepEqual(r.llamadas.regionDiff[0].region, [0, 0, 1440, 3200], 'la region llega ya escalada');
  const eventos = r.pasos.filter((p) => p.event.type === 'FRAME');
  const detectora = eventos.filter((p) => p.id === 'detectora')[0];
  const actuante = eventos.filter((p) => p.id === 'actuante')[0];
  assert.equal(detectora.event.diff, 0.4, 'a la del fallback le llega la medida');
  assert.equal(actuante.event.diff, null, 'a la otra no: sin fallback no hay verify que la necesite');
});

test('C4: `prev` se retiene por id y solo mientras el fallback esta habilitado', () => {
  const r = arrancar({
    automations: [automatizacion('con', { mode: 'act', fallback: { enabled: true, x: 900, y: 300 } })],
    guion: [{ match: null, diff: 0.1 }, { match: null, diff: 0.2 }],
    settings: { stops: { maxRuntimeMs: 800, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.llamadas.regionDiff.length, 2);
  assert.equal(r.llamadas.regionDiff[0].prev, null);
  assert.deepEqual(r.llamadas.regionDiff[1].prev, { __i: 0 }, 'prev es el frame anterior DE ESA automatizacion');
});

test('C4: sin frame va TICK a cada vencida, en los dos modos (A2-D1)', () => {
  const r = arrancar({
    automations: [
      automatizacion('detectora', { mode: 'detect' }),
      automatizacion('actuante', { mode: 'act' }),
      automatizacion('apagada', { mode: 'off' }),
    ],
    guion: [null],
    settings: { stops: { maxRuntimeMs: 400, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.llamadas.match.length, 0, 'sin frame no hay match que buscar');
  assert.deepEqual(r.pasos.map((p) => p.id), ['detectora', 'actuante']);
  r.pasos.forEach((p) => assert.deepEqual(p.event, { type: 'TICK' }, p.id));
});

test('C4: encender una `off` desde el panel en mitad del run la mete en la vuelta siguiente', () => {
  // El store en memoria es la fuente de verdad del run y el panel escribe sobre
  // el `cfg` que el watcher ya tiene: por eso el modo se relee en cada vuelta y
  // no se congela al arrancar.
  const dormida = automatizacion('dormida', { mode: 'off' });
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('siempre', { mode: 'act' }), dormida],
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { stops: { maxRuntimeMs: 1200, maxTaps: 50, maxConsecutiveMisses: 30 } },
    isCancelled: function () {
      vueltas += 1;
      if (vueltas === 2) dormida.cfg.mode = 'detect';
      return false;
    },
  });
  const suyos = r.pasos.filter((p) => p.id === 'dormida');
  assert.equal(suyos.length, 2, 'entra a partir de la vuelta en la que el panel la enciende');
  assert.equal(r.pasos.filter((p) => p.id === 'siempre').length, 3);
});

// --- C5: las dos vueltas que NO capturan -----------------------------------
//
// La captura es lo que domina el coste del frame, así que hay dos vueltas en
// las que no se paga: sin ningún detector encendido (3b) y con detectores
// encendidos pero ninguno vencido (3c, A2-D4). La segunda es la que hoy no
// existe y la que pagaría la captura entera mientras todas están en
// `cooldownMs`.

test('C5 regla 3b: sin detectores encendidos no se captura y se duerme idleIntervalMs', () => {
  const r = arrancar({
    automations: [automatizacion('a', { mode: 'off' }), automatizacion('b', { mode: 'off' })],
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 3000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.llamadas.capture, 0, 'ni una captura: es la optimizacion del spec');
  assert.equal(r.llamadas.match.length, 0);
  assert.deepEqual(r.pasos, [], 'ni un paso de maquina');
  assert.deepEqual(r.sleeps, [1000, 1000, 1000]);
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' });
});

test('C5 regla 3b: con una sola encendida ya se captura', () => {
  const r = arrancar({
    automations: [automatizacion('a', { mode: 'off' }), automatizacion('b', { mode: 'detect' })],
    guion: [{ match: null }],
    settings: { stops: { maxRuntimeMs: 400, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.llamadas.capture, 1);
});

test('C5 regla 3c (A2-D4): encendidas pero ninguna vencida → tampoco se captura', () => {
  // Las dos acaban de pulsar y estan en un `cooldownMs` largo. Sin 3c el bucle
  // pagaria una captura entera en cada vuelta para no dar un solo paso.
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('b')],
    machine: maquinaFalsa({ guiones: { a: [DORMIR(5000)], b: [DORMIR(5000)] } }),
    guion: [{ match: null }, { match: null }, { match: null }, { match: null }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 3000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.llamadas.capture, 1, 'solo la primera vuelta, en la que si estaban vencidas');
  assert.equal(r.pasos.length, 2, 'y solo esos dos pasos de maquina');
  assert.deepEqual(r.sleeps, [1000, 1000, 1000], 'las vueltas en vacio se acotan a idleIntervalMs');
});

test('C5 regla 3c: la espera se acota a idleIntervalMs para que ■ y maxRuntimeMs sigan respondiendo', () => {
  // Es la cota que hace que un `cooldownMs` de 5 s no deje el ■ de la burbuja
  // muerto 5 s: el bucle se despierta, no hay nada vencido y vuelve a dormir.
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [DORMIR(5000)] } }),
    guion: [{ match: null }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 } },
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
  // Tres vueltas de 1000 en vez de una espera de 5000: el ■ se atiende a la
  // siguiente vuelta en vacio, no cuando venza el cooldown.
  assert.equal(r.resultado.elapsedMs, 2000);
  assert.equal(r.llamadas.capture, 1, 'y las vueltas en vacio no cuestan una captura');
});

test('C5 regla 3c: si el vencimiento mas proximo es menor que idleIntervalMs, se duerme ESO', () => {
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [DORMIR(250)] } }),
    guion: [{ match: null }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 250, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.sleeps, [250], 'no se redondea al idle: el ritmo lo marca la maquina');
});

test('C5: una que acaba de pararse deja de contar para las vueltas en vacio', () => {
  const r = arrancar({
    automations: [automatizacion('para'), automatizacion('sigue', { mode: 'off' })],
    machine: maquinaFalsa({ guiones: { para: [PARAR('maxTaps')] } }),
    guion: [{ match: null }, { match: null }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 3000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  // Tras el STOP de la unica encendida, 3a cierra el run: no queda ninguna.
  assert.deepEqual(r.resultado.stop, { reason: 'all-done' });
  assert.equal(r.llamadas.capture, 1);
  assert.deepEqual(r.sleeps, [], 'no duerme esperando a una maquina que ya esta DONE');
});

// --- C6: un TAP por frame, y quién consume el slot -------------------------
//
// El slot existe para que no colisionen dos gestos reales. Lo consumen SOLO las
// de `act` —lo gaste o no el `dryRun` global, para que `dryRun` siga siendo una
// simulación fiel—, y una en `detect` nunca lo consume (A2-D2): observar no
// puede dejar sin pulsar a otra que sí está trabajando.
//
// `isCancelled` corta tras la primera vuelta en estos casos: lo que se observa
// es el arbitraje DENTRO de un frame, y una segunda vuelta lo enturbiaría.

function unaVuelta() {
  let vueltas = 0;
  return function () {
    vueltas += 1;
    return vueltas > 1;
  };
}

test('C6: dos en act que emiten TAP el mismo frame → un solo tapper.tap', () => {
  const r = arrancar({
    automations: [automatizacion('primera'), automatizacion('segunda')],
    machine: maquinaFalsa({ guiones: { primera: [TAP(700, 800)], segunda: [TAP(900, 1000)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }], 'gana la primera del array');
  assert.equal(r.logs.filter((e) => e.kind === 'tap').length, 1, 'y solo se registra ese');
});

test('C6: a la segunda de act se le DESCARTA la salida entera, no «el state menos el tap»', () => {
  // `step` es puro, asi que descartar es exacto. Aplicar la mitad —el state si,
  // el gesto no— dejaria `taps` subiendo sin que nadie pulse y los contadores
  // derivando sin que nada falle.
  const r = arrancar({
    automations: [automatizacion('primera'), automatizacion('segunda')],
    machine: maquinaFalsa({
      guiones: { primera: [TAP(700, 800)], segunda: [TAP(900, 1000, { misses: 7 })] },
    }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.equal(r.pasos.filter((p) => p.id === 'segunda').length, 1, 'su step SI se llamo');
  assert.deepEqual(r.resultado.byId.segunda, { taps: 0, misses: 0, detections: 1, stop: null },
    'pero de su salida no se aplico nada: ni el tap ni el resto del state');
});

test('C6: la que perdio el slot sigue vencida y lo intenta en la vuelta siguiente', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('primera'), automatizacion('segunda')],
    machine: maquinaFalsa({
      guiones: { primera: [TAP(700, 800)], segunda: [TAP(900, 1000), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });
  // La primera se fue a su `cooldownMs`; la segunda nunca aplico su SLEEP, asi
  // que sigue vencida y el frame siguiente es suyo.
  assert.deepEqual(r.taps, [
    { point: { x: 701, y: 802 }, durationMs: 99 },
    { point: { x: 901, y: 1002 }, durationMs: 99 },
  ]);
  assert.equal(r.resultado.byId.segunda.taps, 1, 'no se pierde el tap: se pospone un frame');
});

test('C6 (A2-D2): una en detect NO consume el slot — la de act pulsa igual', () => {
  // El orden es deliberado: la de `detect` va PRIMERA. Si consumiese el slot,
  // la de `act` —la que de verdad esta trabajando— se quedaria sin pulsar solo
  // porque alguien estaba mirando.
  const r = arrancar({
    automations: [
      automatizacion('observadora', { mode: 'detect' }),
      automatizacion('trabajadora', { mode: 'act' }),
    ],
    machine: maquinaFalsa({ guiones: { observadora: [TAP(300, 400)], trabajadora: [TAP(700, 800)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }], 'la de act pulsa');
  // Y la de `detect` SI avanza su state: corre la maquina completa (A2-D1).
  assert.equal(r.resultado.byId.observadora.taps, 1, 'la observadora avanza su state');
  const entradas = r.logs.filter((e) => e.kind === 'tap');
  assert.deepEqual(entradas.map((e) => e.id), ['observadora', 'trabajadora']);
  assert.deepEqual(entradas.map((e) => e.dryRun), [true, false]);
});

test('C6 (A2-D2): dos en detect y una en act — ninguna observadora toca el slot', () => {
  const r = arrancar({
    automations: [
      automatizacion('mira1', { mode: 'detect' }),
      automatizacion('mira2', { mode: 'detect' }),
      automatizacion('trabaja', { mode: 'act' }),
    ],
    machine: maquinaFalsa({
      guiones: { mira1: [TAP(100, 100)], mira2: [TAP(200, 200)], trabaja: [TAP(700, 800)] },
    }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }]);
  assert.equal(r.resultado.byId.mira1.taps, 1);
  assert.equal(r.resultado.byId.mira2.taps, 1);
  assert.equal(r.logs.filter((e) => e.kind === 'tap').length, 3, 'las tres resuelven y registran su tap');
});

test('C6: con el dryRun GLOBAL puesto, dos en act siguen dando UN solo tap resuelto', () => {
  // El slot lo consume la primera lo ejecute o no el `dryRun`: si no, el log de
  // una pasada en dryRun enseñaria dos taps donde en real solo habria uno, y
  // `dryRun` dejaria de ser una simulacion fiel de lo que pasaria sin el.
  const r = arrancar({
    automations: [automatizacion('primera'), automatizacion('segunda')],
    machine: maquinaFalsa({ guiones: { primera: [TAP(700, 800)], segunda: [TAP(900, 1000)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: true },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [], 'el dryRun global no deja pasar ningun gesto');
  const entradas = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(entradas.length, 1, 'UN tap resuelto, no dos');
  assert.equal(entradas[0].id, 'primera');
  assert.equal(r.resultado.byId.segunda.taps, 0);
});

test('C6: el slot se renueva en cada frame', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(700, 800), TAP(700, 800)] } }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false, cooldownMs: 800 },
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });
  assert.equal(r.taps.length, 2, 'un tap por frame, no un tap por run');
});

test('C6: una que no emite TAP nunca gasta el slot', () => {
  const r = arrancar({
    automations: [automatizacion('escanea'), automatizacion('pulsa')],
    machine: maquinaFalsa({ guiones: { escanea: [MISS()], pulsa: [TAP(700, 800)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }]);
  assert.equal(r.resultado.byId.escanea.misses, 1, 'y la que escanea avanza normal');
});

// --- C7: la puerta del gesto tiene dos llaves ------------------------------
//
// `tapper.tap` se llama solo si `cfg.mode === 'act'` **y** `settings.dryRun`
// está apagado. La primera llave es el `dryRun` por automatización (A2-D1); la
// segunda, el interruptor maestro, igual que en `runner.js:107-113`. Cualquiera
// de las dos suprime el gesto y registra igualmente el tap resuelto.
//
// Es una salvaguarda del spec, y el watcher es ahora el único sitio que la
// aplica en producción: tenerla fijada aquí es lo que impide que se pierda al
// pasar de un bucle a N.

function conPuerta(mode, dryRun) {
  return arrancar({
    automations: [automatizacion('unica', { mode: mode })],
    machine: maquinaFalsa({ guiones: { unica: [TAP(700, 800)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: dryRun },
    isCancelled: unaVuelta(),
  });
}

test('C7 regla 7: la tabla completa de las dos llaves', () => {
  const casos = [
    { mode: 'act', dryRun: false, gesto: true, motivo: null, nombre: 'act + dryRun apagado → se pulsa' },
    { mode: 'act', dryRun: true, gesto: false, motivo: 'dryRun', nombre: 'act + dryRun puesto → interruptor maestro' },
    { mode: 'detect', dryRun: false, gesto: false, motivo: 'mode', nombre: 'detect + dryRun apagado → dryRun por automatizacion' },
    { mode: 'detect', dryRun: true, gesto: false, motivo: 'mode', nombre: 'detect + dryRun puesto → las dos cerradas' },
  ];
  casos.forEach((caso) => {
    const r = conPuerta(caso.mode, caso.dryRun);
    assert.equal(r.taps.length, caso.gesto ? 1 : 0, caso.nombre);
    // En los cuatro casos el tap resuelto se registra: es lo unico que el owner
    // tiene para saber DONDE se pulsaria antes de dejar que se pulse.
    const entradas = r.logs.filter((e) => e.kind === 'tap');
    assert.equal(entradas.length, 1, `${caso.nombre}: el tap resuelto se registra igual`);
    assert.equal(entradas[0].dryRun, !caso.gesto, caso.nombre);
    assert.equal(entradas[0].suppressedBy, caso.motivo, `${caso.nombre}: con el motivo de la supresion`);
    assert.deepEqual(entradas[0].tap, { point: { x: 701, y: 802 }, durationMs: 99 }, caso.nombre);
    assert.equal(r.resultado.byId.unica.taps, 1, `${caso.nombre}: y la maquina avanza igual (A2-D3)`);
  });
});

test('C7 (A2-D1): `detect` es el dryRun por automatizacion — el tap resuelto es el MISMO que en act', () => {
  // Es lo que da sentido a calibrar por automatizacion: lo que el log enseña en
  // `detect` es exactamente lo que pasaria al encender la accion, no una
  // aproximacion. Si difiriera, la calibracion no probaria nada.
  const enDetect = conPuerta('detect', false);
  const enAct = conPuerta('act', false);
  const tapDetect = enDetect.logs.filter((e) => e.kind === 'tap')[0];
  const tapAct = enAct.logs.filter((e) => e.kind === 'tap')[0];
  assert.deepEqual(tapDetect.tap, tapAct.tap);
  assert.deepEqual(tapDetect.tap, enAct.taps[0], 'y es el que llega al tapper cuando se arma');
  assert.equal(tapDetect.source, tapAct.source);
});

test('C7: una en detect no desactiva a las demas — la puerta es por automatizacion', () => {
  const r = arrancar({
    automations: [automatizacion('mira', { mode: 'detect' }), automatizacion('pulsa', { mode: 'act' })],
    machine: maquinaFalsa({ guiones: { mira: [TAP(300, 400)], pulsa: [TAP(700, 800)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }]);
});

test('C7: el `dryRun` global manda sobre TODAS, tambien sobre las de act', () => {
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('b')],
    machine: maquinaFalsa({ guiones: { a: [TAP(1, 2)], b: [MISS()] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: true },
    isCancelled: unaVuelta(),
  });
  assert.deepEqual(r.taps, [], 'con el maestro puesto no se toca la pantalla');
});

test('C7: con los settings REALES (dryRun true) el watcher no toca la pantalla', () => {
  // La misma guarda que `runner.test.js` pone sobre el runner, ahora sobre el
  // bucle que de verdad corre en modo overlay: el default embarcado es dryRun.
  const settingsReales = require('../src/config/settings');
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(700, 800)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: settingsReales.dryRun },
    isCancelled: unaVuelta(),
  });
  assert.equal(settingsReales.dryRun, true, 'el default embarcado es dryRun');
  assert.deepEqual(r.taps, [], 'dryRun no llega al tapper');
  assert.equal(r.resultado.byId.a.taps, 1, 'pero el tap se cuenta igual');
});

test('C7: el ancla grabada se escala con la baseResolution DE SU ENTRADA, no con la de settings', () => {
  // `baseResolution` es por automatizacion (D4): la del movil que la grabo. Con
  // la global de settings, un tap grabado en otro movil caeria desplazado — y
  // en el movil del owner el error seria invisible, porque alli coinciden.
  const propia = { width: 720, height: 1600 };
  const r = arrancar({
    automations: [automatizacion('grabada', { baseResolution: propia })],
    machine: maquinaFalsa({ guiones: { grabada: [TAP(300, 400)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false, baseResolution: BASE_RES },
    isCancelled: unaVuelta(),
  });
  assert.equal(r.toTapArgs.length, 1);
  assert.deepEqual(r.toTapArgs[0].baseRes, propia);
  assert.deepEqual(r.toTapArgs[0].deviceRes, DEVICE_RES, 'deviceRes es unico para todo el run');
});

test('C7: toTap recibe el ancla y el source tal y como los emite la maquina', () => {
  const r = conPuerta('act', false);
  const args = r.toTapArgs[0];
  assert.equal(args.source, 'template');
  assert.deepEqual(args.anchor, { x: 700, y: 800, space: 'device' }, 'con su espacio: lo escala toTap');
  assert.equal(args.jitterPx, r.settings.jitterPx);
  assert.deepEqual(args.tapDurationMs, r.settings.tapDurationMs);
  assert.equal(typeof args.rng, 'function');
});

// --- C8: el ritmo es por automatización (regla 8, A2-D4) -------------------
//
// Un `SLEEP {ms}` de una máquina NO duerme el bucle: fija SU vencimiento. El
// bucle duerme una sola vez por vuelta, hasta el vencimiento más próximo.
//
// La alternativa —dormir el MÁXIMO de lo emitido— deja que la que acaba de
// pulsar (`cooldownMs` 800) frene a las que solo escanean (`scanIntervalMs`
// 400), que pierden una vuelta cada vez. Con A2-D1 eso incluye a una en
// `detect`, que solo observa: la misma fuga que A2-D2 cierra para el slot,
// escapándose por el canal del ritmo.

test('C8 regla 8: SLEEP 800 y SLEEP 400 → UNA llamada a sleep(400), no a sleep(800)', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('acaba-de-pulsar'), automatizacion('solo-escanea')],
    machine: maquinaFalsa({
      guiones: {
        'acaba-de-pulsar': [DORMIR(800)],
        'solo-escanea': [DORMIR(400), DORMIR(400)],
      },
    }),
    guion: [{ match: null }, { match: null }],
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });
  // Una sola llamada por vuelta y siempre al vencimiento mas PROXIMO: ninguna
  // de 800, que es lo que daria dormir el maximo de lo emitido.
  assert.deepEqual(r.sleeps, [400, 400]);
  // La regresion que da el maximo: con sleep(800) la de 400 no se atiende hasta
  // los 800 y pierde una vuelta cada vez.
  const segundaVuelta = r.pasos.filter((p) => p.now === 400);
  assert.deepEqual(segundaVuelta.map((p) => p.id), ['solo-escanea'],
    'la segunda vuelta atiende SOLO a la vencida');
  assert.equal(r.llamadas.match.length, 3, 'dos matches en el primer frame y UNO en el segundo');
  assert.equal(r.llamadas.match[2].target.template, TPL('solo-escanea'));
});

test('C8 regla 8: el cooldownMs de una no retrasa el scanIntervalMs de otra a lo largo del run', () => {
  // Cuatro vueltas: la que escanea a 400 tiene que entrar en todas; la que
  // duerme 800, solo cuando le toca.
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('lenta'), automatizacion('rapida')],
    machine: maquinaFalsa({
      guiones: {
        lenta: [DORMIR(800), DORMIR(800)],
        rapida: [DORMIR(400), DORMIR(400), DORMIR(400), DORMIR(400)],
      },
    }),
    guion: [{ match: null }, { match: null }, { match: null }, { match: null }],
    isCancelled: function () { vueltas += 1; return vueltas > 4; },
  });
  assert.deepEqual(r.sleeps, [400, 400, 400, 400], 'los vencimientos van cayendo, no se agregan');
  assert.equal(r.pasos.filter((p) => p.id === 'rapida').length, 4, 'la rapida no pierde ninguna vuelta');
  assert.equal(r.pasos.filter((p) => p.id === 'lenta').length, 2, 'la lenta entra a su ritmo');
});

test('C8 regla 8: una en detect tampoco marca el ritmo de las demas', () => {
  // Es la misma fuga que A2-D2 cierra para el slot de tap, por el canal del
  // ritmo: observar no puede hacer que otra pierda vueltas.
  let vueltas = 0;
  const r = arrancar({
    automations: [
      automatizacion('observadora', { mode: 'detect' }),
      automatizacion('trabajadora', { mode: 'act' }),
    ],
    machine: maquinaFalsa({
      guiones: {
        observadora: [DORMIR(5000)],
        trabajadora: [DORMIR(400), DORMIR(400), DORMIR(400)],
      },
    }),
    guion: [{ match: null }, { match: null }, { match: null }],
    isCancelled: function () { vueltas += 1; return vueltas > 3; },
  });
  assert.deepEqual(r.sleeps, [400, 400, 400]);
  assert.equal(r.pasos.filter((p) => p.id === 'trabajadora').length, 3,
    'la que trabaja mantiene su ritmo aunque la observadora duerma 5 s');
});

test('C8 regla 8: con un cooldownMs de 5000 el bucle despierta cada idleIntervalMs y atiende ■', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [DORMIR(5000)] } }),
    guion: [{ match: null }],
    settings: { idleIntervalMs: 1000, stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 } },
    isCancelled: function () { vueltas += 1; return vueltas > 3; },
  });
  assert.deepEqual(r.sleeps, [1000, 1000, 1000], 'la cota por idleIntervalMs, no un solo sleep de 5000');
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
  assert.equal(r.resultado.elapsedMs, 3000);
});

// --- C8: regla 9, qué publica la burbuja y qué se limita -------------------

test('C9 regla 9: una TRANSICION publica aunque caiga dentro de statusRefreshMs', () => {
  // Al reves —limitar tambien las transiciones— el throttle se tragaria un TAP
  // que cayera dentro de la ventana, y la burbuja no diria que se ha pulsado.
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a', { mode: 'detect' })],
    machine: maquinaFalsa({ guiones: { a: [MISS(), TAP(700, 800)] } }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { statusRefreshMs: 1000 },
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });
  const kinds = r.publicados.map((e) => e.kind);
  assert.equal(kinds.indexOf('tap') !== -1, true, 'el TAP publica');
  const tap = r.publicados.filter((e) => e.kind === 'tap')[0];
  assert.equal(tap.at, 400, 'y cae a los 400 ms, dentro de la ventana de 1000');
  // El refresco que NO es transicion (la similarity) si se limita: el segundo
  // frame tambien fue hit y no publico su match.
  const matches = r.publicados.filter((e) => e.kind === 'match');
  assert.deepEqual(matches.map((e) => e.at), [0], 'el refresco de similarity se limita a uno por ventana');
  assert.equal(r.resultado.byId.a.detections, 2, 'aunque las dos detecciones SI se cuentan');
});

test('C9 regla 9: pasada la ventana, el refresco de similarity vuelve a publicar', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a', { mode: 'detect' })],
    machine: maquinaFalsa({ guiones: { a: [MISS(), MISS(), MISS()] } }),
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { statusRefreshMs: 500, scanIntervalMs: 400 },
    isCancelled: function () { vueltas += 1; return vueltas > 3; },
  });
  // Frames en 0, 400 y 800: el de 400 cae dentro de la ventana del de 0; el de
  // 800 ya no.
  assert.deepEqual(r.publicados.filter((e) => e.kind === 'match').map((e) => e.at), [0, 800]);
});

test('C9 regla 9: verify y stop publican, y el estado lleva lo que la burbuja enseña', () => {
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('bolsa', { mode: 'act', name: 'Bolsa de loot' })],
    machine: maquinaFalsa({
      guiones: {
        bolsa: [TAP(700, 800), VERIFY({ ok: true, reason: 'gone' }), PARAR('maxTaps')],
      },
    }),
    guion: [{ match: HIT }, { match: null }, { match: null }],
    settings: { dryRun: false },
    isCancelled: function () { vueltas += 1; return vueltas > 3; },
  });
  const kinds = r.publicados.map((e) => e.kind);
  ['tap', 'verify', 'stop'].forEach((kind) => {
    assert.equal(kinds.indexOf(kind) !== -1, true, `falta la transicion ${kind}`);
  });
  // §R: la burbuja enseña la automatizacion detectada o pulsada, similarity,
  // taps, misses y el motivo de stop. Todo eso tiene que venir en el estado.
  const parada = r.publicados.filter((e) => e.kind === 'stop')[0];
  assert.equal(parada.id, 'bolsa');
  assert.equal(parada.name, 'Bolsa de loot');
  assert.equal(parada.mode, 'act');
  assert.equal(parada.reason, 'maxTaps');
  assert.equal(parada.taps, 1);
  assert.equal(parada.phase, 'DONE');
  assert.deepEqual(parada.stop, { reason: 'maxTaps' });
  const verify = r.publicados.filter((e) => e.kind === 'verify')[0];
  assert.deepEqual(verify.verify, { ok: true, reason: 'gone' });
});

test('C9 regla 9: un cambio de MODO publica aunque no pase nada mas', () => {
  const a = automatizacion('a', { mode: 'detect' });
  let vueltas = 0;
  const r = arrancar({
    automations: [a],
    machine: maquinaFalsa({ guiones: { a: [MISS(), MISS()] } }),
    guion: [{ match: null }, { match: null }],
    settings: { statusRefreshMs: 600000 },
    isCancelled: function () {
      vueltas += 1;
      if (vueltas === 2) a.cfg.mode = 'act';
      return vueltas > 2;
    },
  });
  // Con `statusRefreshMs` enorme, lo unico que puede publicar es una
  // transicion: aqui, que el owner ha armado la accion desde el panel.
  assert.deepEqual(r.publicados.map((e) => e.kind), ['phase']);
  assert.equal(r.publicados[0].mode, 'act');
});

test('C9: el log del watcher solo usa los kinds que `formatear()` sabe despachar', () => {
  // Contrato fijado en la nota 5 de `close-loot-bag.plan.md`: inventar una
  // entrada nueva deja el log del Job 7 —con el que el owner calibra— cayendo
  // al `JSON.stringify` del default de `main.js:32-52`.
  const CONOCIDOS = ['match', 'tap', 'verify', 'stop', 'heartbeat'];
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('a'), automatizacion('b', { mode: 'detect' })],
    machine: maquinaFalsa({
      guiones: {
        a: [TAP(700, 800), VERIFY({ ok: false, reason: 'visible' }), PARAR('maxTaps')],
        b: [MISS(), TAP(1, 2), MISS()],
      },
    }),
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { dryRun: false, logEveryFrames: 2 },
    isCancelled: function () { vueltas += 1; return vueltas > 3; },
  });
  assert.ok(r.logs.length > 0);
  r.logs.forEach((entrada) => {
    assert.equal(CONOCIDOS.indexOf(entrada.kind) !== -1, true, 'kind inventado: ' + entrada.kind);
  });
  assert.equal(r.logs.filter((e) => e.kind === 'heartbeat').length > 0, true, 'el latido tambien sale');
  // Y toda entrada de automatizacion lleva su id: con N a la vez, un log sin id
  // no dice de quien habla.
  r.logs.filter((e) => e.kind !== 'heartbeat' && e.reason === undefined).forEach((entrada) => {
    assert.equal(typeof entrada.id, 'string', JSON.stringify(entrada));
  });
});

// --- F2: el caso compuesto — módulos reales, no dobles ----------------------
//
// Todo lo de arriba doblaba la máquina y `toTap` para poder afirmar el
// ARBITRAJE sin arrastrar la política. Este caso hace lo contrario: `effective`,
// `task-machine` y `toTap` REALES sobre las dos clases de automatización que
// van a convivir en el móvil —una del repo y una grabada con `tapAt`— porque el
// escalado del tap grabado es justo lo que ningún doble puede equivocarse.
//
// Es el mismo cableado que hace `main.js` (F3): `effective` + `scaleRect` una
// vez por id, y `cfg.baseResolution` —no la de settings— como `baseRes`.

const configValidateReal = require('../src/core/config-validate');
const taskMachineReal = require('../src/core/task-machine');
const targetResolverReal = require('../src/core/target-resolver');
const scalingReal = require('../src/core/scaling');
const settingsDelRepo = require('../src/config/settings');
const targetsDelRepo = require('../src/config/targets');
const taskDelRepo = require('../src/tasks/close-loot-bag');

// El móvil que graba NO es el que definió `settings.baseResolution`: 2340 de
// alto contra 2400. Es lo que separa «se escaló» de «se escaló con la suya».
const BASE_GRABADA = { width: 1080, height: 2340 };
const DEVICE_F2 = { width: 1440, height: 3120 };
const TAP_GRABADO = { x: 864, y: 1560 };

// La entrada tal y como la deja el grabador (F1), con el modo ya en `act`
// porque el owner la activó desde el panel.
const GRABADA = {
  template: 'assets/templates/bolsa-de-loot@1080x2340.png',
  region: [648, 1320, 432, 480],
  threshold: 0.85,
  mode: 'act',
  name: 'Bolsa de loot',
  tapAt: TAP_GRABADO,
  baseResolution: BASE_GRABADA,
  task: { targetId: 'bolsa-de-loot', verify: 'target-gone' },
};

// El composition root en miniatura: `effective` una vez por id y la region
// escalada desde la baseResolution EFECTIVA de esa automatización.
function automatizacionReal(id, target, task, settings) {
  const cfg = configValidateReal.effective(settings, Object.assign({ id: id }, target), task);
  return {
    id: id,
    cfg: cfg,
    regionDev: scalingReal.scaleRect(cfg.region, cfg.baseResolution, DEVICE_F2),
  };
}

function observadas(mapa) {
  const salida = {};
  Object.keys(mapa).forEach((plantilla) => { salida[plantilla] = mapa[plantilla]; });
  return salida;
}

function componerF2() {
  const settings = Object.assign({}, settingsDelRepo, { dryRun: false });
  return {
    settings: settings,
    automations: [
      automatizacionReal('close-loot-bag', targetsDelRepo['close-loot-bag'], taskDelRepo, settings),
      automatizacionReal('bolsa-de-loot', GRABADA, GRABADA.task, settings),
    ],
  };
}

test('F2: el tap de una grabada se escala desde SU baseResolution, no la de settings', () => {
  const compuesto = componerF2();
  let vueltas = 0;
  const r = arrancar({
    automations: compuesto.automations,
    machine: taskMachineReal,
    toTap: targetResolverReal.toTap,
    deviceRes: DEVICE_F2,
    // `arrancar` fusiona sobre `settingsFalsos`, que son los mismos valores de
    // producción; lo que hace falta aquí es el gesto real.
    settings: { dryRun: false },
    guion: [
      {
        match: observadas({
          'assets/templates/close-loot-bag@1080x2400.png': { point: { x: 500, y: 1200 }, similarity: 0.93 },
          'assets/templates/bolsa-de-loot@1080x2340.png': { point: { x: 700, y: 1400 }, similarity: 0.91 },
        }),
      },
      {
        match: observadas({
          'assets/templates/bolsa-de-loot@1080x2340.png': { point: { x: 700, y: 1400 }, similarity: 0.91 },
        }),
      },
    ],
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });

  const taps = r.logs.filter((e) => e.kind === 'tap');
  assert.deepEqual(taps.map((t) => t.id), ['close-loot-bag', 'bolsa-de-loot'],
    'un TAP por frame: la segunda de `act` espera a la vuelta siguiente');

  assert.deepEqual(taps[0].tap.point, { x: 500, y: 1200 },
    'el punto del match ya viene en px nativos: escalarlo lo sacaría del botón');

  // 864 * 1440/1080 = 1152 ; 1560 * 3120/2340 = 2080.
  assert.deepEqual(taps[1].tap.point, { x: 1152, y: 2080 },
    'el `tapAt` está escrito en la baseResolution del móvil que grabó');
  assert.notEqual(
    scalingReal.scalePoint(TAP_GRABADO, settingsDelRepo.baseResolution, DEVICE_F2).y,
    taps[1].tap.point.y,
    'con la baseResolution del proceso saldría otro punto: es el error que solo se ve en el móvil');
});

test('F2: la region de cada una se escala con su propia base, y el fallback grabado nace apagado', () => {
  const compuesto = componerF2();
  const [repo, grabada] = compuesto.automations;

  assert.deepEqual(repo.regionDev, [864, 1716, 576, 624],
    'la del repo se escala desde settings.baseResolution, que es la suya');
  assert.deepEqual(grabada.regionDev, [864, 1760, 576, 640],
    'la grabada, desde 1080x2340: la misma region da otros píxeles');

  assert.equal(grabada.cfg.fallback.enabled, false,
    'una grabada no trae `fallback`: `effective` deja un booleano, nunca undefined');
  assert.equal(grabada.cfg.actionName, settingsDelRepo.defaultActionName,
    '`actionName` no se persiste: lo hereda de settings');
  assert.equal(grabada.cfg.mode, 'act');
});

test('F2: con la máquina real, el verify de una grabada con `tapAt` mira si el objetivo se fue', () => {
  // La regresión que mata C1: con `tapAt` como tercer valor de `source`, el
  // verify caía en la rama del fallback, pedía `state.noise` y devolvía
  // `no-baseline` en TODOS los verify — un miss por tap hasta parar.
  const compuesto = componerF2();
  let vueltas = 0;
  const r = arrancar({
    automations: [compuesto.automations[1]],
    machine: taskMachineReal,
    toTap: targetResolverReal.toTap,
    deviceRes: DEVICE_F2,
    settings: { dryRun: false },
    guion: [
      { match: { point: { x: 700, y: 1400 }, similarity: 0.91 } },
      { match: null },
    ],
    isCancelled: function () { vueltas += 1; return vueltas > 2; },
  });

  const verificados = r.logs.filter((e) => e.kind === 'verify');
  assert.equal(verificados.length, 1);
  assert.deepEqual(verificados[0].verify, { ok: true, reason: 'gone' },
    'el tap grabado tiene evidencia como el del template: el criterio es que desaparezca');
  assert.equal(r.resultado.byId['bolsa-de-loot'].misses, 0);
});

// --- T5: la adyacencia — quien esta a mitad de secuencia se queda el slot ---
//
// La UNICA regla que `tap-sequence` anade al arbitro, y la anade porque sin
// ella la adyacencia seria una casualidad: `slotGastado` se declara DENTRO de
// cada vuelta, asi que entre el paso 1 y el paso 2 otra automatizacion en `act`
// con hit puede llevarse el tap del frame. Es la tarea de mayor riesgo del
// reparto: por este codigo pasan TODAS las automatizaciones, incluidas las que
// no tienen nada que ver con una secuencia, y por eso hay tantos casos que
// acotan el dano como casos que prueban la regla.

// Paso intermedio de una secuencia: TAP y la espera del paso SIGUIENTE, con la
// fase en SEQUENCE. (`TAP` deja COOLDOWN, que es como cierra una secuencia.)
function PASO(x, y, esperaMs) {
  return function (state) {
    return {
      state: Object.assign({}, state, { taps: state.taps + 1, phase: 'SEQUENCE' }),
      actions: [
        { type: 'TAP', source: 'template', anchor: { x: x, y: y, space: 'device' } },
        { type: 'SLEEP', ms: esperaMs },
      ],
    };
  };
}

// Aborto por disparador ausente: sin TAP, de vuelta a SCAN y contando fallo.
function ABORTAR() {
  return function (state) {
    return {
      state: Object.assign({}, state, {
        phase: 'SCAN',
        lastVerify: { ok: false, reason: 'sequence-aborted' },
        misses: state.misses + 1,
      }),
      actions: [{ type: 'SLEEP', ms: state.cfg.scanIntervalMs }],
    };
  };
}

function dosVueltas() {
  let vueltas = 0;
  return function () { vueltas += 1; return vueltas > 2; };
}

function tresVueltas() {
  let vueltas = 0;
  return function () { vueltas += 1; return vueltas > 3; };
}

test('T5/metrica-6: a mitad de secuencia, otra de act con hit NO consume el tap del frame', () => {
  // La de la secuencia da su paso 1 y se va a esperar 1000 ms; la otra queda
  // vencida a los 400 y con hit. Sin la reserva, ese frame es suyo y la
  // secuencia entrega «paso 1 → lo que gane ese frame → paso 2».
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: { secuencia: [PASO(700, 800, 1000)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }],
    'el unico gesto real es el paso de la secuencia');
  assert.equal(r.resultado.byId.otra.taps, 0, 'a la otra se le descarta la salida entera');
});

test('T5: la reserva no depende del orden del array — la competidora va primera', () => {
  // `slotGastado` sí depende del orden (gana la primera que emite TAP). La
  // reserva no puede: la que esta a mitad de secuencia manda este a donde este
  // en la lista.
  const r = arrancar({
    automations: [automatizacion('otra'), automatizacion('secuencia')],
    machine: maquinaFalsa({
      guiones: { secuencia: [PASO(700, 800, 1000)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 701, y: 802 }, durationMs: 99 }]);
  assert.equal(r.resultado.byId.otra.taps, 0);
});

test('T5/dano acotado: sin secuencia en curso, el slot se disputa exactamente como hoy', () => {
  // El MISMO guion, con la primera dejando COOLDOWN en vez de SEQUENCE. Si este
  // caso y el anterior dieran lo mismo, la regla no estaria haciendo nada — o
  // estaria frenando a todo el mundo.
  const r = arrancar({
    automations: [automatizacion('primera'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: { primera: [TAP(700, 800)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [
    { point: { x: 701, y: 802 }, durationMs: 99 },
    { point: { x: 901, y: 1002 }, durationMs: 99 },
  ], 'la segunda pulsa en su frame, como siempre');
  assert.equal(r.resultado.byId.otra.taps, 1);
});

test('T5: una secuencia que ABORTA suelta el slot en la vuelta siguiente', () => {
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: {
        secuencia: [PASO(700, 800, 400), ABORTAR()],
        otra: [MISS(), MISS(), TAP(900, 1000)],
      },
    }),
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: tresVueltas(),
  });
  assert.deepEqual(r.taps, [
    { point: { x: 701, y: 802 }, durationMs: 99 },
    { point: { x: 901, y: 1002 }, durationMs: 99 },
  ], 'la vuelta del aborto sigue reservada; la siguiente ya no');
  assert.equal(r.resultado.byId.otra.taps, 1);
});

test('T5: una secuencia que PARA suelta el slot en la vuelta siguiente', () => {
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: {
        secuencia: [PASO(700, 800, 400), PARAR('maxTaps')],
        otra: [MISS(), MISS(), TAP(900, 1000)],
      },
    }),
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: tresVueltas(),
  });
  assert.equal(r.resultado.byId.otra.taps, 1, 'una DONE ya no esta habilitada, asi que no reserva nada');
  assert.equal(r.resultado.byId.secuencia.stop.reason, 'maxTaps');
});

test('T5: el ■ corta el run aunque haya una secuencia con el slot reservado', () => {
  // La reserva arbitra entre automatizaciones; no puede convertirse en un
  // candado sobre la cancelacion del owner, que se consulta antes de nada.
  let vueltas = 0;
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: { secuencia: [PASO(700, 800, 400)], otra: [MISS()] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: function () { vueltas += 1; return vueltas > 1; },
  });
  assert.equal(r.resultado.stop.reason, 'user');
});

test('T5 (A2-D2): una en detect a mitad de secuencia NO reserva el slot', () => {
  // Una `detect` calcula el tap y lo loguea sin ejecutarlo, asi que tampoco
  // consume el slot. Reservarlo la convertiria en un freno para las demas sin
  // llegar a pulsar nada — la misma fuga que A2-D2 cierra para el slot.
  const r = arrancar({
    automations: [
      automatizacion('observadora', { mode: 'detect' }),
      automatizacion('otra'),
    ],
    machine: maquinaFalsa({
      guiones: { observadora: [PASO(700, 800, 1000)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [{ point: { x: 901, y: 1002 }, durationMs: 99 }],
    'el unico gesto real es el de la que si esta trabajando');
});

test('T5: el slot lo reserva la de act aunque el dryRun global suprima el gesto', () => {
  // Igual que `slotGastado`: `dryRun` tiene que seguir siendo una simulacion
  // fiel de lo que pasaria sin el. Si la reserva dependiera de que el gesto
  // salga, `dryRun` mostraria una adyacencia que en real no se cumple.
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: { secuencia: [PASO(700, 800, 1000)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: true },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [], 'ningun gesto real, es dryRun');
  assert.equal(r.resultado.byId.otra.taps, 0, 'pero la reserva se respeta igual');
  const registrados = r.logs.filter((e) => e.kind === 'tap');
  assert.deepEqual(registrados.map((e) => e.id), ['secuencia'], 'y solo se registra el paso');
});

test('T5: una apagada desde el panel a mitad de secuencia deja de reservar', () => {
  // `off` sale de las habilitadas, asi que no reserva: el owner que apaga una
  // automatizacion no puede dejar el slot bloqueado para las demas.
  const secuencia = automatizacion('secuencia');
  const r = arrancar({
    automations: [secuencia, automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: { secuencia: [PASO(700, 800, 1000)], otra: [MISS(), TAP(900, 1000)] },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: (function () {
      let vueltas = 0;
      return function () {
        vueltas += 1;
        // El panel la apaga justo despues de su primer paso.
        if (vueltas === 2) secuencia.cfg.mode = 'off';
        return vueltas > 2;
      };
    }()),
  });
  assert.equal(r.resultado.byId.otra.taps, 1);
});

test('T5: la reservada sigue dando sus pasos — la reserva es para las OTRAS', () => {
  const r = arrancar({
    automations: [automatizacion('secuencia'), automatizacion('otra')],
    machine: maquinaFalsa({
      guiones: {
        secuencia: [PASO(700, 800, 400), TAP(710, 810)],
        otra: [MISS(), TAP(900, 1000)],
      },
    }),
    guion: [{ match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: dosVueltas(),
  });
  assert.deepEqual(r.taps, [
    { point: { x: 701, y: 802 }, durationMs: 99 },
    { point: { x: 711, y: 812 }, durationMs: 99 },
  ], 'los dos pasos seguidos, sin nada en medio');
  assert.equal(r.resultado.byId.otra.taps, 0);
});

// --- T7: dryRun y mode suprimen la secuencia ENTERA ------------------------
//
// Con la maquina REAL, no con el doble: lo que se afirma aqui es el camino
// completo —maquina, arbitro y las dos llaves del gesto— sobre una secuencia de
// verdad. Un `detect` que ejecutara el paso 2 seria la peor sorpresa posible, y
// es un fallo que un doble de maquina no podria delatar porque la secuencia la
// lleva ella.

const maquinaReal = require('../src/core/task-machine');

// Los tres pasos en la forma que produce `effective()`: el primero al punto del
// match —el caso que pide el plan—, los otros dos ciegos.
function TRES_PASOS_REALES() {
  return [
    { point: null, waitMs: 800 },
    { point: { x: 100, y: 200 }, waitMs: 300 },
    { point: { x: 300, y: 400 }, waitMs: 500 },
  ];
}

function cuatroVueltas() {
  let vueltas = 0;
  return function () { vueltas += 1; return vueltas > 4; };
}

// Corre una secuencia de tres pasos con la maquina real, cuatro frames con hit.
function correrSecuenciaReal(modo, dryRun) {
  return arrancar({
    automations: [automatizacion('seq', { mode: modo, tapAt: undefined, tapSteps: TRES_PASOS_REALES() })],
    machine: maquinaReal,
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }, { match: HIT }],
    settings: { dryRun: dryRun },
    isCancelled: cuatroVueltas(),
  });
}

test('T7/control: en act y sin dryRun, la secuencia real da sus tres gestos', () => {
  // El control que hace discriminar a los dos casos de abajo: sin el, «0 taps»
  // podria significar que la secuencia no corrio en absoluto.
  const r = correrSecuenciaReal('act', false);
  assert.equal(r.taps.length, 3);
  assert.deepEqual(r.toTapArgs.map((a) => a.anchor), [
    { x: 500, y: 1200, space: 'device' },
    { x: 100, y: 200, space: 'base' },
    { x: 300, y: 400, space: 'base' },
  ], 'el primero es el punto del match; los otros dos, los grabados');
});

test('T7/metrica-3: dryRun registra los 3 pasos y ejecuta 0', () => {
  const r = correrSecuenciaReal('act', true);
  const registrados = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(registrados.length, 3, 'los tres pasos se registran, con su tap resuelto');
  assert.deepEqual(registrados.map((e) => e.suppressedBy), ['dryRun', 'dryRun', 'dryRun']);
  assert.deepEqual(r.taps, [], 'y ninguno se ejecuta');
});

test("T7/metrica-3: mode 'detect' registra los 3 pasos y ejecuta 0", () => {
  const r = correrSecuenciaReal('detect', false);
  const registrados = r.logs.filter((e) => e.kind === 'tap');
  assert.equal(registrados.length, 3);
  assert.deepEqual(registrados.map((e) => e.suppressedBy), ['mode', 'mode', 'mode']);
  assert.deepEqual(r.taps, [], 'un detect que ejecutara el paso 2 seria la peor sorpresa posible');
});

test('T7: suprimida o no, la secuencia empieza en el punto del match y avanza igual', () => {
  // El `dryRun` es una simulacion FIEL: los mismos pasos, los mismos anclajes y
  // el mismo ritmo que en real. Si la supresion cambiara el recorrido, lo que
  // el owner ve al calibrar no seria lo que va a pasar.
  const real = correrSecuenciaReal('act', false);
  const seco = correrSecuenciaReal('act', true);
  const anclas = (r) => r.toTapArgs.map((a) => a.anchor);
  assert.deepEqual(anclas(seco), anclas(real));
  assert.deepEqual(seco.sleeps, real.sleeps, 'y el mismo ritmo entre paso y paso');
});

test('T7: en detect la secuencia tampoco se queda con el slot de las demas', () => {
  // La otra mitad de A2-D2 sobre una secuencia entera: observar no puede dejar
  // sin pulsar a quien si esta trabajando, ni siquiera durante tres pasos.
  const r = arrancar({
    automations: [
      automatizacion('observadora', { mode: 'detect', tapAt: undefined, tapSteps: TRES_PASOS_REALES() }),
      automatizacion('otra', { tapAt: undefined, tapSteps: [{ point: null, waitMs: 800 }] }),
    ],
    machine: maquinaReal,
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }],
    settings: { dryRun: false },
    isCancelled: tresVueltas(),
  });
  assert.equal(r.taps.length, 1, 'la de act pulsa su unico paso');
  assert.equal(r.resultado.byId.otra.taps, 1);
});

// --- PR-2 de flujos: pausa mientras un flujo es dueño de los taps ----------

test('pausa: con un flujo activo no hay captura, ni match, ni step, ni tap — y al acabar se reanuda', () => {
  let consultas = 0;
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(500, 1200)] } }),
    guion: [{ match: HIT }, { match: null }],
    // Las tres primeras vueltas el flujo es el dueño.
    isPaused: function () { consultas += 1; return consultas <= 3; },
    settings: { dryRun: false, stops: { maxRuntimeMs: 6000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.deepEqual(r.sleeps.slice(0, 3), [1000, 1000, 1000], 'en pausa se duerme idleIntervalMs por vuelta');
  assert.equal(r.llamadas.capture > 0, true, 'al acabar el flujo vuelve a capturar');
  assert.equal(r.llamadas.capture, r.pasos.length, 'cada captura posterior a la pausa es un step: nada se perdió antes');
  assert.equal(r.taps.length, 1, 'el primer HIT se pulsa DESPUÉS de la pausa, no durante');
  assert.deepEqual(r.logs.filter((e) => e.kind === 'pause'), [
    { kind: 'pause', paused: true },
    { kind: 'pause', paused: false },
  ]);
});

test('pausa: mientras dura, el watcher no emite NI UN tap aunque el frame sea un hit', () => {
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(500, 1200), TAP(500, 1200), TAP(500, 1200)] } }),
    guion: [{ match: HIT }, { match: HIT }, { match: HIT }, { match: HIT }],
    isPaused: function () { return true; },
    settings: { dryRun: false, stops: { maxRuntimeMs: 5000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.taps.length, 0);
  assert.equal(r.llamadas.capture, 0);
  assert.equal(r.pasos.length, 0, 'la máquina no avanza: ningún contador deriva en pausa');
  assert.deepEqual(r.resultado.stop, { reason: 'maxRuntimeMs' }, 'la cota global sigue valiendo en pausa');
});

test('pausa: un flujo que arranca MIENTRAS se captura descarta ese frame sin tap', () => {
  let pausa = false;
  const guion = [{ match: HIT }, { match: HIT }];
  const base = pantallaFalsa(guion);
  const screen = Object.assign({}, base, {
    capture: function () {
      const frame = base.capture();
      // El flujo se hace dueño justo después de que el watcher decidiera mirar.
      if (frame && frame.__i === 0) pausa = true;
      return frame;
    },
  });
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(500, 1200)] } }),
    screen: screen,
    isPaused: function () { return pausa; },
    settings: { dryRun: false, stops: { maxRuntimeMs: 3000, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.taps.length, 0, 'el hit del frame ya capturado no se pulsa');
  assert.equal(r.llamadas.match.length, 0, 'ni siquiera se hace match');
});

test('pausa: ■ sigue parando el bucle estando en pausa', () => {
  const r = arrancar({
    automations: [automatizacion('a')],
    isPaused: function () { return true; },
    isCancelled: function () { return true; },
  });
  assert.deepEqual(r.resultado.stop, { reason: 'user' });
});

test('pausa: sin isPaused el bucle se comporta como siempre', () => {
  const r = arrancar({
    automations: [automatizacion('a')],
    machine: maquinaFalsa({ guiones: { a: [TAP(500, 1200)] } }),
    guion: [{ match: HIT }],
    settings: { dryRun: false, stops: { maxRuntimeMs: 1500, maxTaps: 50, maxConsecutiveMisses: 30 } },
  });
  assert.equal(r.taps.length, 1);
  assert.equal(r.logs.filter((e) => e.kind === 'pause').length, 0);
});
