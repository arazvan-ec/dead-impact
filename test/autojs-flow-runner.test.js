'use strict';

// `src/autojs/flow-runner.js` ejecuta gestos con globals de AutoJS6 (`gesture`,
// `swipe`, `back`), así que corre con los globals falsos de
// `test/mocks/autojs-globals.js`. La máquina, `toTap` y `esHit` son los REALES:
// lo que se dobla es lo que habla con el dispositivo (`screen`, `tapper`) y el
// reloj, que avanza solo cuando el corredor duerme.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const fixtures = require('./fixtures.js');

const machine = require('../src/core/flow-machine.js');
const targetResolver = require('../src/core/target-resolver.js');
const taskMachine = require('../src/core/task-machine.js');

const RUTA_RUNNER = path.join(__dirname, '..', 'src', 'autojs', 'flow-runner.js');

function cargarRunner() {
  delete require.cache[require.resolve(RUTA_RUNNER)];
  return require(RUTA_RUNNER);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

const DEVICE = { width: 2316, height: 1080 };

function ajustes(over) {
  return fixtures.settingsFalsos(Object.assign({
    dryRun: false,
    jitterPx: 0,
    flowSettleMs: 600,
    flowKillPollMs: 100,
    flowJoystick: { center: { x: 300, y: 800 }, radius: 100 },
    flowJoystickRampMs: 100,
  }, over || {}));
}

function nodo(extra) {
  return Object.assign({
    recognize: { kind: 'always' },
    action: { kind: 'none' },
    next: [],
    timeoutMs: 2000,
    onTimeout: 'abort',
  }, extra || {});
}

function plantilla(target) {
  return { kind: 'template', target: target };
}

const RECONOCEDORES = {
  listo: { template: 'listo.png', threshold: 0.85, region: [0, 0, 500, 200] },
  vacio: { template: 'vacio.png', threshold: 0.85, region: null },
  fin: { template: 'fin.png', threshold: 0.85, region: null },
};

// Un flujo de dos edificios: «listo» se pulsa, «vacio» se sale con back; el
// final es `fin`.
function flujoDe(nodes, limits) {
  return {
    id: 'prueba',
    title: 'Prueba',
    start: 'camp',
    limits: limits || { maxRuntimeMs: 600000, maxSteps: 50 },
    nodes: nodes,
  };
}

// Banco de pruebas: reloj que avanza con `sleep`, `orden` compartido por todo
// lo que ocurre (captura, sleep, tap, gesto) y una pantalla que contesta lo que
// diga `pantalla(plantilla, ahora, orden)`.
function banco(over) {
  const o = over || {};
  const reloj = { t: 1000 };
  const orden = [];
  const registro = { logs: [], publicaciones: [], taps: [] };
  const ajuste = o.settings || ajustes();

  const screen = {
    capture: function () {
      orden.push('capture');
      if (o.capture) return o.capture(orden, reloj);
      return { nombre: 'frame' };
    },
    match: function (frame, descriptor) {
      orden.push('match:' + descriptor.template);
      const similarity = o.pantalla ? o.pantalla(descriptor.template, reloj.t, orden) : null;
      return similarity === null || similarity === undefined
        ? null
        : { point: { x: 1200, y: 900 }, similarity: similarity };
    },
  };
  const tapper = {
    tap: function (orden_) {
      orden.push('tap');
      registro.taps.push(orden_);
      if (o.alTocar) o.alTocar(orden_);
    },
  };
  const cancelaciones = { n: 0 };
  const corredor = cargarRunner().createFlowRunner({
    machine: machine,
    screen: screen,
    tapper: tapper,
    toTap: targetResolver.toTap,
    isHit: taskMachine.esHit,
    settings: ajuste,
    clock: { now: function () { return reloj.t; } },
    sleep: function (ms) {
      orden.push('sleep:' + ms);
      reloj.t += ms;
      if (o.alDormir) o.alDormir(ms, orden, cancelaciones);
    },
    log: function (entrada) { registro.logs.push(entrada); },
    publish: function (estado) { registro.publicaciones.push(estado); },
    isCancelled: function () { return o.cancelado ? o.cancelado(orden, reloj) : false; },
    rng: function () { return 0.5; },
    trazoDeJoystick: require('../src/core/joystick-trazo.js').trazoDeJoystick,
  });
  return { screen: screen, corredor: corredor, orden: orden, reloj: reloj, registro: registro, ajuste: ajuste };
}

// Los dos primeros puntos de un trazo de joystick (apoyo y borde) y su
// duración: el resto es el vaivén que mantiene el dedo en el borde.
function inicio(g) {
  return { durationMs: g.durationMs, points: g.points.slice(0, 2) };
}

function correr(b, flow, extra) {
  return b.corredor.run(Object.assign({ flow: flow, recognizers: RECONOCEDORES, deviceRes: DEVICE }, extra || {}));
}

function nodosDelLog(b) {
  return b.registro.logs.filter((l) => l && l.kind === 'flow-node').map((l) => l.node);
}

// --- recorrido --------------------------------------------------------------

test('recorre los nodos en el orden de la máquina y para en el terminal con done', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1', 'b1-vacio'] }),
      b1: nodo({ recognize: plantilla('listo'), action: { kind: 'tap', at: 'match' }, next: ['fin'] }),
      'b1-vacio': nodo({ recognize: plantilla('vacio'), action: { kind: 'back' }, next: ['fin'] }),
      fin: nodo({ recognize: plantilla('fin') }),
    });
    const b = banco({
      pantalla: (plantillaPng) => {
        if (plantillaPng === 'listo.png') return 0.95;
        if (plantillaPng === 'fin.png') return 0.9;
        return 0.2;
      },
    });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done');
    assert.deepEqual(nodosDelLog(b), ['camp', 'b1', 'fin']);
    assert.equal(resultado.steps, 3);
    assert.equal(b.registro.taps.length, 1, 'un solo tap: el del match de b1');
    assert.equal(spies.backs, 0, 'b1-vacio no se entró: no hay back');
  });
});

test('gana el primer candidato aunque el segundo también acierte, y no paga su match', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['listo', 'vacio'] }),
      listo: nodo({ recognize: plantilla('listo') }),
      vacio: nodo({ recognize: plantilla('vacio') }),
    });
    const b = banco({ pantalla: () => 0.99 });

    correr(b, flow);

    assert.deepEqual(nodosDelLog(b), ['camp', 'listo']);
    assert.ok(!b.orden.includes('match:vacio.png'),
      'la máquina elige el primero de next: mirar el segundo es coste sin efecto');
  });
});

test('el tap a match pulsa el punto del match en píxeles del dispositivo', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'] }),
      b1: nodo({ recognize: plantilla('listo'), action: { kind: 'tap', at: 'match' } }),
    });
    const b = banco({ pantalla: () => 0.95 });

    correr(b, flow);

    assert.deepEqual(b.registro.taps.map((t) => t.point), [{ x: 1200, y: 900 }],
      'sin jitter, el punto del match tal cual: no se reescala');
  });
});

test('un candidato bajo su umbral no cuenta: el flujo espera y acaba en abort por timeout', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'], timeoutMs: 1500 }),
      b1: nodo({ recognize: plantilla('listo') }),
    });
    const b = banco({ pantalla: () => 0.8 });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'abort');
    assert.deepEqual(nodosDelLog(b), ['camp']);
    assert.ok(b.registro.logs.some((l) => l.kind === 'flow-match' && l.similarity === 0.8),
      'la similarity de lo que no llega al umbral sale en el log: es lo que se calibra');
  });
});

test('el timeout lleva al nodo de rescate de onTimeout', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'], timeoutMs: 1000, onTimeout: 'rescate' }),
      b1: nodo({ recognize: plantilla('listo') }),
      rescate: nodo({ action: { kind: 'back' } }),
    });
    const b = banco({ pantalla: () => null });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done');
    assert.deepEqual(nodosDelLog(b), ['camp', 'rescate']);
    assert.equal(spies.backs, 1);
  });
});

test('sin frame (captura perdida) no se reconoce nada y el reloj sigue corriendo', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'], timeoutMs: 1500 }),
      b1: nodo({ recognize: plantilla('listo') }),
    });
    const b = banco({ capture: () => null, pantalla: () => 0.99 });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'abort');
    assert.ok(!b.orden.some((paso) => paso.indexOf('match:') === 0), 'sin frame no hay match');
  });
});

test('con solo candidatos always no se captura', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b'] }),
      b: nodo({ action: { kind: 'back' } }),
    });
    const b = banco();

    correr(b, flow);

    assert.ok(!b.orden.includes('capture'), 'la captura es lo que domina el coste del frame');
  });
});

// --- acciones ---------------------------------------------------------------

test('swipe, back y walk salen por los gestos de AutoJS6 con los datos del nodo', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ next: ['s'] }),
      s: nodo({ action: { kind: 'swipe', from: { x: 100, y: 200 }, to: { x: 300, y: 400 }, ms: 250 }, next: ['w'] }),
      w: nodo({ action: { kind: 'walk', dir: { dx: 1, dy: 0 }, ms: 700 }, next: ['b'] }),
      b: nodo({ action: { kind: 'back' } }),
    });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done');
    assert.deepEqual(spies.swipes, [{ x1: 100, y1: 200, x2: 300, y2: 400, durationMs: 250 }]);
    assert.deepEqual(spies.gestures.map(inicio), [{ durationMs: 700, points: [[300, 800], [400, 800]] }],
      'walk: gesture(ms, centro, borde, …mantener) sobre el joystick de settings');
    assert.equal(spies.backs, 1);
  });
});

test('walk normaliza la dirección: una diagonal no saca el dedo del joystick', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ action: { kind: 'walk', dir: { dx: 1, dy: 1 }, ms: 500 }, next: ['n'] }),
      n: nodo({ action: { kind: 'walk', dir: { dx: 0, dy: -3 }, ms: 500 } }),
    });
    const b = banco();

    correr(b, flow);

    const [diagonal, arriba] = spies.gestures.map((g) => g.points[1]);
    assert.deepEqual(diagonal, [371, 871], 'radio 100 en diagonal: 300+70.7, 800+70.7');
    assert.deepEqual(arriba, [300, 700], 'dir de longitud 3 arrastra UN radio, no tres');
  });
});

test('una secuencia hace los taps con la espera previa de cada paso', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({
        action: { kind: 'sequence', steps: [{ x: 10, y: 20, waitMs: 0 }, { x: 30, y: 40, waitMs: 600 }] },
      }),
    });
    const b = banco();

    correr(b, flow);

    assert.deepEqual(b.registro.taps.map((t) => t.point), [{ x: 10, y: 20 }, { x: 30, y: 40 }]);
    const entreTaps = b.orden.slice(b.orden.indexOf('tap') + 1, b.orden.lastIndexOf('tap'));
    assert.equal(entreTaps.filter((p) => p.indexOf('sleep:') === 0).reduce((s, p) => s + Number(p.slice(6)), 0), 600);
  });
});

// --- dryRun -----------------------------------------------------------------

test('dryRun suprime tap, swipe, walk y back, y los registra como SIMULADOS', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ next: ['t'] }),
      t: nodo({ recognize: plantilla('listo'), action: { kind: 'tap', at: 'match' }, next: ['s'] }),
      s: nodo({ action: { kind: 'swipe', from: { x: 1, y: 2 }, to: { x: 3, y: 4 }, ms: 100 }, next: ['w'] }),
      w: nodo({ action: { kind: 'walk', dir: { dx: 0, dy: 1 }, ms: 300 }, next: ['b'] }),
      b: nodo({ action: { kind: 'back' } }),
    });
    const b = banco({ settings: ajustes({ dryRun: true }), pantalla: () => 0.95 });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done', 'el flujo recorre sus nodos igual');
    assert.equal(b.registro.taps.length, 0);
    assert.deepEqual(spies.swipes, []);
    assert.deepEqual(spies.gestures, []);
    assert.equal(spies.backs, 0);
    const acciones = b.registro.logs.filter((l) => l.kind === 'flow-action');
    assert.deepEqual(acciones.map((a) => a.action), ['TAP', 'SWIPE', 'WALK', 'BACK']);
    assert.ok(acciones.every((a) => a.dryRun === true), 'cada una queda como simulada en el log');
  });
});

test('dryRun se lee en cada acción: apagarlo desde la burbuja a mitad de flujo vale ya', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ action: { kind: 'back' }, next: ['b'] }),
      b: nodo({ action: { kind: 'back' } }),
    });
    const ajuste = ajustes({ dryRun: true });
    const b = banco({
      settings: ajuste,
      // El dueño apaga 🛡 cuando el primer back ya se ha registrado.
      alDormir: () => {
        if (b.registro.logs.some((l) => l.kind === 'flow-action')) ajuste.dryRun = false;
      },
    });

    correr(b, flow);

    assert.equal(spies.backs, 1, 'el primer back fue simulado; el segundo, real');
  });
});

// --- asentar, dueño único ---------------------------------------------------

test('tras la acción de un nodo hay una espera de asentado ANTES de la siguiente captura', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'] }),
      b1: nodo({ recognize: plantilla('listo'), action: { kind: 'tap', at: 'match' }, next: ['fin'] }),
      fin: nodo({ recognize: plantilla('fin') }),
    });
    const b = banco({ pantalla: () => 0.95 });

    correr(b, flow);

    const tap = b.orden.indexOf('tap');
    const siguiente = b.orden.indexOf('capture', tap);
    assert.ok(siguiente > tap, 'hay una captura después del tap');
    const entre = b.orden.slice(tap + 1, siguiente);
    const dormido = entre.filter((p) => p.indexOf('sleep:') === 0).reduce((s, p) => s + Number(p.slice(6)), 0);
    assert.ok(dormido >= b.ajuste.flowSettleMs,
      `entre el tap y la captura siguiente se duerme >= ${b.ajuste.flowSettleMs} ms (fue ${dormido})`);
  });
});

test('un frame que aún enseña lo anterior no se reconoce de nuevo: el asentado deja que cambie', () => {
  conMocks({}, () => {
    // El juego: «listo» sigue en pantalla 400 ms tras pulsar, y «fin» aparece
    // después. Sin asentado, la captura inmediata vería «listo» otra vez.
    let pulsadoEn = null;
    const flow = flujoDe({
      camp: nodo({ next: ['b1'] }),
      b1: nodo({ recognize: plantilla('listo'), action: { kind: 'tap', at: 'match' }, next: ['fin', 'b1'] }),
      fin: nodo({ recognize: plantilla('fin') }),
    });
    const b = banco({
      alTocar: () => { pulsadoEn = b.reloj.t; },
      pantalla: (png, ahora) => {
        const reciente = pulsadoEn !== null && ahora - pulsadoEn < 400;
        if (png === 'listo.png') return pulsadoEn === null || reciente ? 0.95 : 0.1;
        if (png === 'fin.png') return pulsadoEn !== null && !reciente ? 0.95 : 0.1;
        return 0.1;
      },
    });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done');
    assert.deepEqual(nodosDelLog(b), ['camp', 'b1', 'fin'], 'b1 no se entra dos veces');
    assert.equal(b.registro.taps.length, 1);
  });
});

test('el watcher queda pausado mientras corre un flujo y se libera al terminar', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ action: { kind: 'back' }, next: ['t'] }),
      t: nodo({ action: { kind: 'tap', at: { x: 5, y: 6 } } }),
    });
    const vistos = [];
    let corredorRef = null;
    const b = banco({
      alTocar: () => { vistos.push(corredorRef.isActive()); },
      alDormir: () => { vistos.push(corredorRef.isActive()); },
    });
    corredorRef = b.corredor;

    assert.equal(b.corredor.isActive(), false, 'antes de correr no hay dueño');
    correr(b, flow);

    assert.ok(vistos.length > 0 && vistos.every((v) => v === true), 'activo durante TODA la ejecución');
    assert.equal(b.corredor.isActive(), false, 'liberado al terminar');
  });
});

test('la bandera de activo se alza antes del primer gesto y tras esperar el asentado inicial', () => {
  conMocks({}, () => {
    const flow = flujoDe({ camp: nodo({ action: { kind: 'tap', at: { x: 1, y: 1 } } }) });
    const b = banco();

    correr(b, flow);

    assert.equal(b.orden[0], 'sleep:100', 'primero se espera: la vuelta del watcher en vuelo acaba');
    const antesDelTap = b.orden.slice(0, b.orden.indexOf('tap'))
      .filter((p) => p.indexOf('sleep:') === 0).reduce((s, p) => s + Number(p.slice(6)), 0);
    assert.ok(antesDelTap >= b.ajuste.flowSettleMs);
  });
});

test('un error dentro del bucle es un motivo de parada y suelta el dueño', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'] }),
      b1: nodo({ recognize: plantilla('listo') }),
    });
    const b = banco({ capture: () => { throw new Error('boom de captura'); } });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'error');
    assert.match(resultado.stop.message, /boom de captura/);
    assert.equal(b.corredor.isActive(), false, 'si no, el watcher se quedaría pausado para siempre');
    assert.ok(b.registro.publicaciones.some((p) => p.kind === 'stop' && p.reason === 'error'));
  });
});

// --- parada -----------------------------------------------------------------

test('cancelar para con killed y no remata la lista de efectos: ni un tap más', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({
        action: { kind: 'sequence', steps: [
          { x: 1, y: 1, waitMs: 0 }, { x: 2, y: 2, waitMs: 0 }, { x: 3, y: 3, waitMs: 0 },
        ] },
        next: ['otro'],
      }),
      otro: nodo({ action: { kind: 'tap', at: { x: 9, y: 9 } } }),
    });
    const b = banco({ cancelado: (orden) => orden.includes('tap') });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'killed');
    assert.equal(b.registro.taps.length, 1, 'tras el primer tap llegó ■: los otros dos no caen');
  });
});

test('cancelar en mitad de una espera larga para en una ranura, no al final de la espera', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'], timeoutMs: 60000 }),
      b1: nodo({ recognize: plantilla('listo') }),
    });
    let dormidos = 0;
    const b = banco({
      pantalla: () => null,
      cancelado: () => dormidos >= 8,
      alDormir: () => { dormidos += 1; },
    });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'killed');
    const total = b.orden.filter((p) => p.indexOf('sleep:') === 0).reduce((s, p) => s + Number(p.slice(6)), 0);
    assert.ok(total <= 8 * 100 + 100, `las esperas se trocean en flowKillPollMs: ${total} ms dormidos`);
  });
});

test('cancelado de antemano: no hay ni un gesto ni una captura', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({ camp: nodo({ action: { kind: 'back' } }) });
    const b = banco({ cancelado: () => true });

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'killed');
    assert.equal(spies.backs, 0);
    assert.ok(!b.orden.includes('capture'));
  });
});

test('maxSteps para el flujo con su motivo', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['camp2'] }),
      camp2: nodo({ next: ['camp'] }),
    }, { maxRuntimeMs: 600000, maxSteps: 4 });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'maxSteps');
    assert.equal(resultado.steps, 4);
  });
});

// --- salvaguardas de entrada ------------------------------------------------

test('un nodo features se rechaza ANTES de pulsar nada: aún no se sabe reconocerlo', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ action: { kind: 'back' }, next: ['t'] }),
      t: nodo({ recognize: { kind: 'features', target: 'listo' } }),
    });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'unsupported');
    assert.equal(spies.backs, 0, 'ni el back del primer nodo: el flujo no corre');
    assert.deepEqual(b.orden, []);
  });
});

test('un nodo text se reconoce con matchText y tap at:match pulsa el centro del texto', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['t'] }),
      t: nodo({ recognize: { kind: 'text', text: 'Recoger', region: [100, 200, 600, 100] },
        action: { kind: 'tap', at: 'match' } }),
    });
    const b = banco();
    const llamadas = [];
    b.screen.matchText = function (frame, texto, region) {
      llamadas.push([texto, region]);
      return { point: { x: 321, y: 234 }, similarity: 1, text: 'RECOGER' };
    };

    correr(b, flow);

    assert.deepEqual(llamadas[0], ['Recoger', [100, 200, 600, 100]], 'la región va en píxeles del dispositivo, sin escalar');
    assert.equal(b.registro.taps[0].point.x, 321);
    assert.equal(b.registro.taps[0].point.y, 234);
  });
});

test('un target sin reconocedor se rechaza antes de empezar', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['t'] }),
      t: nodo({ recognize: plantilla('no-resuelto') }),
    });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'unsupported');
    assert.match(resultado.stop.message, /no-resuelto/);
  });
});

// --- burbuja y latencia -----------------------------------------------------

test('publica el nodo actual y el motivo de parada para la burbuja', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b'] }),
      b: nodo({ action: { kind: 'back' } }),
    });
    const b = banco();

    correr(b, flow);

    assert.deepEqual(b.registro.publicaciones.map((p) => [p.kind, p.kind === 'stop' ? p.reason : p.node]), [
      ['node', 'camp'], ['node', 'b'], ['stop', 'done'],
    ]);
    assert.equal(b.registro.publicaciones[0].title, 'Prueba');
  });
});

test('el resumen final trae vueltas y ms medios por vuelta: la base del Perf de PR-2', () => {
  conMocks({}, () => {
    const flow = flujoDe({
      camp: nodo({ next: ['b1'] }),
      b1: nodo({ recognize: plantilla('listo') }),
    });
    const b = banco({
      capture: (orden, reloj) => { reloj.t += 40; return { nombre: 'frame' }; },
      pantalla: (png, ahora) => 0.95,
    });

    const resultado = correr(b, flow);

    assert.ok(resultado.laps >= 1);
    assert.equal(resultado.meanLapMs, 40);
    const parada = b.registro.logs.find((l) => l.kind === 'flow-stop');
    assert.equal(parada.meanLapMs, 40);
  });
});

// --- rutas y el panel (PR-4a) ----------------------------------------------

test('walk(dir, ms) sale por el MISMO gesto que un nodo walk, y dice que se ejecutó', () => {
  conMocks({}, (spies) => {
    const b = banco();

    assert.equal(b.corredor.walk({ dx: 1, dy: 0 }, 700), true);

    assert.deepEqual(spies.gestures.map(inicio), [{ durationMs: 700, points: [[300, 800], [400, 800]] }]);
    // Y MANTIENE el dedo en el borde: el arrastre lento de centro a borde (solo
    // dos puntos) no movió al personaje en el móvil.
    const resto = spies.gestures[0].points.slice(2);
    assert.ok(resto.length > 10, 'sin vaivén en el borde, el paso es el arrastre que no anda');
    resto.forEach((p) => assert.ok(Math.hypot(p[0] - 400, p[1] - 800) <= 2));
    const accion = b.registro.logs.filter((l) => l.kind === 'flow-action');
    assert.deepEqual(accion.map((a) => [a.action, a.dryRun]), [['WALK', false]]);
  });
});

test('walk con dryRun: no hay gesto, se registra SIMULADO y devuelve false', () => {
  conMocks({}, (spies) => {
    const b = banco({ settings: ajustes({ dryRun: true }) });

    assert.equal(b.corredor.walk({ dx: 0, dy: -1 }, 300), false);

    assert.deepEqual(spies.gestures, []);
    const accion = b.registro.logs.filter((l) => l.kind === 'flow-action');
    assert.deepEqual(accion.map((a) => [a.action, a.dryRun]), [['WALK', true]]);
  });
});

test('walk devuelve false si Android no completa el gesto, y lo deja en el log', () => {
  conMocks({}, () => {
    const b = banco();
    const origen = globalThis.gesture;
    globalThis.gesture = function () { origen.apply(null, arguments); return false; };
    assert.equal(b.corredor.walk({ dx: 0, dy: -1 }, 600), false,
      'un gesto cancelado no puede grabarse como un paso que anduvo');
    const accion = b.registro.logs.find((l) => l && l.kind === 'flow-action');
    assert.equal(accion.detail.completed, false);
    globalThis.gesture = origen;
  });
});

test('walk se niega mientras corre un flujo y es dueño de los gestos solo durante el paso', () => {
  conMocks({}, (spies) => {
    let intento;
    const b = banco({
      alDormir: (ms, orden) => {
        // El corredor duerme el asentado inicial DENTRO de run: el flujo ya es el dueño.
        if (intento === undefined) intento = b.corredor.walk({ dx: 1, dy: 0 }, 300);
      },
    });
    const flow = flujoDe({ camp: nodo({}) });

    correr(b, flow);

    assert.equal(intento, false, 'con un flujo en marcha el panel no mueve al personaje');
    assert.deepEqual(spies.gestures, []);
    assert.equal(b.corredor.isActive(), false);

    // Y fuera de un flujo: activo solo mientras dura el gesto.
    let activoDentro;
    globalThis.gesture = function () { activoDentro = b.corredor.isActive(); return true; };
    assert.equal(b.corredor.walk({ dx: 1, dy: 0 }, 300), true);
    assert.equal(activoDentro, true, 'el watcher se pausa mientras camina el panel');
    assert.equal(b.corredor.isActive(), false, 'y se suelta después, también si el gesto lanza');
    globalThis.gesture = function () { throw new Error('boom'); };
    assert.throws(() => b.corredor.walk({ dx: 1, dy: 0 }, 300), /boom/);
    assert.equal(b.corredor.isActive(), false);
  });
});

test('walkSession: dueño de los gestos durante TODO el bucle, también entre paso y paso', () => {
  conMocks({}, (spies) => {
    const b = banco();
    const activoEn = [];
    const hecho = b.corredor.walkSession((camina) => {
      activoEn.push(b.corredor.isActive());
      assert.equal(camina({ dx: 1, dy: 0 }, 700), true);
      activoEn.push(b.corredor.isActive());
      assert.equal(camina({ dx: 0, dy: -1 }, 300), true);
    });

    assert.equal(hecho, true);
    assert.deepEqual(activoEn, [true, true], 'el watcher sigue pausado en el hueco entre dos pasos');
    assert.equal(b.corredor.isActive(), false, 'y se suelta al acabar');
    assert.deepEqual(spies.gestures.map(inicio), [
      { durationMs: 700, points: [[300, 800], [400, 800]] },
      { durationMs: 300, points: [[300, 800], [300, 700]] },
    ], 'el mismo gesto que walk');
    const accion = b.registro.logs.filter((l) => l.kind === 'flow-action');
    assert.deepEqual(accion.map((a) => [a.id, a.action, a.dryRun]), [['ir-a', 'WALK', false], ['ir-a', 'WALK', false]]);
  });
});

test('walkSession con dryRun: el gesto no sale y camina() devuelve false', () => {
  conMocks({}, (spies) => {
    const b = banco({ settings: ajustes({ dryRun: true }) });
    let devuelto;
    b.corredor.walkSession((camina) => { devuelto = camina({ dx: 0, dy: -1 }, 300); });
    assert.equal(devuelto, false);
    assert.deepEqual(spies.gestures, []);
  });
});

test('walkSession espera el asentado antes del primer gesto, se niega con un dueño y suelta la bandera si fn lanza', () => {
  conMocks({}, () => {
    const dormido = [];
    let dentro;
    const b = banco({ alDormir: (ms) => { dormido.push(ms); } });

    assert.throws(() => b.corredor.walkSession(() => {
      dentro = b.corredor.walkSession(() => { throw new Error('no debe correr'); });
      throw new Error('boom');
    }), /boom/);

    assert.equal(dentro, false, 'con un dueño en marcha no entra otra sesión');
    assert.ok(dormido.length > 0 && dormido[0] > 0, 'asienta antes de empezar');
    assert.equal(b.corredor.isActive(), false);
    assert.equal(b.corredor.walkSession(() => {}), true, 'y la siguiente sí entra');
  });
});

test('una acción walks hace un gesto por paso, en orden, y ■ entre pasos para el resto', () => {
  conMocks({}, (spies) => {
    const steps = [
      { dir: { dx: 0, dy: -1 }, ms: 600 },
      { dir: { dx: 1, dy: 0 }, ms: 300 },
      { dir: { dx: 0, dy: 1 }, ms: 1000 },
    ];
    const flow = flujoDe({ camp: nodo({ action: { kind: 'walks', steps: steps } }) });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'done');
    assert.deepEqual(spies.gestures.map(inicio), [
      { durationMs: 600, points: [[300, 800], [300, 700]] },
      { durationMs: 300, points: [[300, 800], [400, 800]] },
      { durationMs: 1000, points: [[300, 800], [300, 900]] },
    ]);

    // ■ tras el primer gesto: el segundo y el tercero no salen.
    spies.gestures.length = 0;
    let parar = false;
    const origen = globalThis.gesture;
    globalThis.gesture = function () { parar = true; return origen.apply(null, arguments); };
    const c = banco({ cancelado: () => parar });
    const cortado = correr(c, flow);
    assert.equal(cortado.stop.reason, 'killed');
    assert.equal(spies.gestures.length, 1, 'solo el paso ya empezado');
  });
});

test('una acción route sin resolver no arranca: unsupported, sin un solo gesto', () => {
  conMocks({}, (spies) => {
    const flow = flujoDe({
      camp: nodo({ action: { kind: 'tap', at: { x: 1, y: 1 } }, next: ['r'] }),
      r: nodo({ action: { kind: 'route', route: 'fundicion' } }),
    });
    const b = banco();

    const resultado = correr(b, flow);

    assert.equal(resultado.stop.reason, 'unsupported');
    assert.match(resultado.stop.message, /ruta "fundicion" sin resolver/);
    assert.equal(b.registro.taps.length, 0, 'ni el tap del nodo anterior');
    assert.deepEqual(spies.gestures, []);
  });
});
