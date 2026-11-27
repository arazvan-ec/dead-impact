'use strict';

// `main.js` es el composition root y hasta ahora solo se probaba con
// `node --check`, que dice que parsea. Lo que un cableado mal hecho rompe sin
// dejar de ser sintaxis válida es otra cosa: la cuarentena de una entrada
// inválida, soltar los recursos cuando el bucle revienta y resolver la
// geometría una vez por id y no una por frame.
//
// El fichero se ejecuta al requerirlo (`main();` al final) y eso NO se arregla
// con un guard de autorun: `require.main` es un nodismo que Rhino no define, así
// que en el móvil evaluaría a falso y la app no arrancaría —fallo mudo, en
// producción, para ganar comodidad aquí—. Está en `test/rhino-compat` §REGLAS y
// pone la suite roja. Se requiere y se deja correr, con
// `delete require.cache` entre escenarios.
//
// Los colaboradores se espían por ENVOLTURA sobre el módulo ya cacheado:
// `main.js` requiere el mismo objeto, así que ve el envoltorio y el resto del
// cableado sigue siendo el de verdad.

const test = require('node:test');
const assert = require('node:assert/strict');
const mocks = require('./mocks/autojs-globals.js');

const scaling = require('../src/core/scaling.js');
const screenModule = require('../src/autojs/screen.js');
const overlayModule = require('../src/autojs/overlay.js');
const watcherModule = require('../src/core/watcher.js');
const settings = require('../src/config/settings.js');

const RUTA_MAIN = require.resolve('../main.js');

// Una grabada válida: la misma forma que deja el flujo de F1.
const GRABADA = {
  template: 'assets/templates/bolsa-de-loot@1080x2340.png',
  region: [648, 1320, 432, 480],
  threshold: 0.85,
  mode: 'detect',
  name: 'Bolsa de loot',
  tapAt: { x: 864, y: 1560 },
  baseResolution: { width: 1080, height: 2340 },
  task: { targetId: 'bolsa-de-loot', verify: 'target-gone' },
};

// Y una rota: el threshold fuera de rango es un error de ESA entrada, así que
// `byId` lo agrupa bajo su id y la cuarentena puede aislarla.
const ROTA = Object.assign({}, GRABADA, {
  threshold: 4,
  name: 'Rota',
  task: { targetId: 'rota', verify: 'none' },
});

// Los ids de la capa repo, leídos de la config REAL que `main.js` carga. Los
// recuentos de abajo se escriben contra esta lista y no a mano: `conMain` dobla
// solo la capa device, así que cada alta en `src/config/targets.js` cambia lo
// que estos casos deben esperar, y un número literal los deja mintiendo — o,
// peor, invita a relajarlos para que vuelvan a verde.
const IDS_DEL_REPO = Object.keys(require('../src/config/targets.js'));

function conMain(opciones, cuerpo) {
  const o = opciones || {};
  const store = o.store === undefined ? { 'bolsa-de-loot': GRABADA, rota: ROTA } : o.store;
  // `o.flujos`: `{nombre: objeto|texto}` sembrado en `data/flows/<nombre>.json`.
  const ficheros = { 'data/targets.json': JSON.stringify(store) };
  Object.keys(o.flujos || {}).forEach((nombre) => {
    const contenido = o.flujos[nombre];
    ficheros[`data/flows/${nombre}.json`] = typeof contenido === 'string' ? contenido : JSON.stringify(contenido);
  });
  // `o.rutas`: lo mismo para `data/routes/<nombre>.json`.
  Object.keys(o.rutas || {}).forEach((nombre) => {
    const contenido = o.rutas[nombre];
    ficheros[`data/routes/${nombre}.json`] = typeof contenido === 'string' ? contenido : JSON.stringify(contenido);
  });
  const spies = mocks.install(Object.assign({ files: ficheros }, o.mocks || {}));
  // `o.alDormir(ms, registro)`: gancho sobre `sleep`, que es lo que mueve el
  // hilo de flujos. Es la forma de conducirlo sin hilos reales: el hilo espera
  // pidiendo `sleep(250)` y el gancho decide cuándo soltar la interfaz.
  if (o.alDormir) {
    const dormirReal = globalThis.sleep;
    globalThis.sleep = function (ms) {
      dormirReal(ms);
      o.alDormir(ms, registro);
    };
  }

  const originales = {
    scaleRect: scaling.scaleRect,
    createScreen: screenModule.createScreen,
    createOverlay: overlayModule.createOverlay,
    createWatcher: watcherModule.createWatcher,
    maxRuntimeMs: settings.stops.maxRuntimeMs,
  };

  // El bucle real para en su primera vuelta por la regla 2 (`now - startedAt >=
  // maxRuntimeMs`), que es la forma de conducirlo sin doblarlo: se muta el
  // `settings` YA cacheado, que es el mismo objeto que `main.js` tiene.
  //
  // Efecto colateral aprovechado: un `maxRuntimeMs` de 0 es además un settings
  // INVÁLIDO (`settings.stops.maxRuntimeMs debe ser un número > 0`), así que
  // cada escenario recorre también el camino del error que no es de ningún id.
  // Su caso propio está abajo.
  settings.stops.maxRuntimeMs = 0;

  const registro = { escalados: [], watchers: [], liberadas: { screen: 0, overlay: 0 }, spies: spies };

  scaling.scaleRect = function (rect, baseRes, deviceRes) {
    registro.escalados.push({ rect: rect, baseRes: baseRes });
    return originales.scaleRect(rect, baseRes, deviceRes);
  };
  screenModule.createScreen = function (deps) {
    const real = originales.createScreen(deps);
    return Object.assign({}, real, {
      release: function () { registro.liberadas.screen += 1; return real.release(); },
    });
  };
  overlayModule.createOverlay = function (deps) {
    const real = originales.createOverlay(deps);
    registro.overlay = Object.assign({}, real, {
      release: function () { registro.liberadas.overlay += 1; return real.release(); },
    });
    return registro.overlay;
  };
  watcherModule.createWatcher = function (deps) {
    registro.watchers.push(deps);
    const real = originales.createWatcher(deps);
    return {
      run: function () {
        if (o.watcherLanza) throw new Error('boom en el bucle');
        return real.run();
      },
    };
  };

  try {
    delete require.cache[RUTA_MAIN];
    require(RUTA_MAIN);
    registro.burbuja = spies.floaty.windows[0];
    cuerpo(spies, registro);
  } finally {
    delete require.cache[RUTA_MAIN];
    scaling.scaleRect = originales.scaleRect;
    screenModule.createScreen = originales.createScreen;
    overlayModule.createOverlay = originales.createOverlay;
    watcherModule.createWatcher = originales.createWatcher;
    settings.stops.maxRuntimeMs = originales.maxRuntimeMs;
    mocks.uninstall();
  }
}

function arrancarBucle(registro) {
  registro.burbuja.run.emitir('click');
  return registro.watchers[registro.watchers.length - 1];
}

test('F3 la burbuja es la interfaz por defecto: el script la pinta y NO arranca el bucle solo', () => {
  conMain({}, (spies, registro) => {
    assert.equal(spies.floaty.windows.length, 1, 'una burbuja, creada al arrancar');
    assert.deepEqual(registro.watchers, [],
      'sin ▶ no hay bucle: `dryRun` y la burbuja son las dos salvaguardas del arranque');
    assert.ok(spies.toasts.some((t) => /dryRun/.test(t)), 'y el aviso de dryRun se da al arrancar');
  });
});

test('el log se copia a fichero desde el arranque, antes de pedir permisos', () => {
  conMain({}, (spies) => {
    assert.deepEqual(spies.console.setGlobalLogConfig.map((c) => c.file), [settings.logFile]);
  });
});

test('F3 ▶ arranca el watcher con las automatizaciones de las DOS capas', () => {
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);

    assert.deepEqual(deps.automations.map((a) => a.id).sort(),
      ['bolsa-de-loot', 'close-loot-bag', 'craft-and-close-smoker'],
      'la capa repo y la device se funden por id: el bucle las vigila a la vez');
    assert.equal(deps.deviceRes.width, 1080);
    assert.equal(typeof deps.isCancelled, 'function', '■ de la burbuja es el stop del bucle');
  });
});

// Una automatización en `off` no se escanea: ni pide su plantilla, ni cuenta
// misses. Desde el log sale del run con cero de todo, exactamente igual que una
// que escanea y no ve nada nunca. El 2026-09-17 esa ambigüedad costó una sesión
// entera sobre un log de 225 frames en el que `craft-and-close-smoker` no había
// pedido su plantilla ni una vez.
test('F3 el arranque del bucle dice a quién vigila, en qué modo y con qué plantilla', () => {
  const lineas = [];
  const original = console.log;
  console.log = function (mensaje) { lineas.push(String(mensaje)); };
  try {
    conMain({}, (spies, registro) => { arrancarBucle(registro); });
  } finally {
    console.log = original;
  }

  IDS_DEL_REPO.concat(['bolsa-de-loot']).forEach((id) => {
    const suya = lineas.filter((l) => l.indexOf('[' + id + '] ') === 0 && / · region \[/.test(l));
    assert.equal(suya.length, 1,
      `una línea de arranque para ${id}, y una sola: ${lineas.join(' | ')}`);
    assert.match(suya[0], /\] (act|detect|off) · /,
      'el modo va delante: es lo que decide si esa automatización llega a mirar la pantalla');
    assert.match(suya[0], /\.png · /, 'y la plantilla que va a buscar, que es el otro cero silencioso');
  });
  assert.equal(lineas.filter((l) => l.indexOf('[rota]') === 0).length, 0,
    'la que se queda en cuarentena no se anuncia como vigilada');
});

// El latido del watcher no sabe nada de la captura, y `screen` no sabe nada del
// latido: juntarlos es del cableado. Sin esto, «N frames, 0 taps, 0 misses» no
// dice si el bucle llegó a mirar la pantalla.
test('F3 el latido lleva la cuenta de la captura', () => {
  const lineas = [];
  const original = console.log;
  console.log = function (mensaje) { lineas.push(String(mensaje)); };
  try {
    conMain({}, (spies, registro) => {
      const deps = arrancarBucle(registro);
      deps.log({ kind: 'heartbeat', frames: 25, taps: 0, misses: 0 });
    });
  } finally {
    console.log = original;
  }

  const latidos = lineas.filter((l) => l.indexOf('latido:') === 0);
  assert.ok(latidos.length > 0, `tiene que haber latido: ${lineas.join(' | ')}`);
  assert.match(latidos[latidos.length - 1], /capture\(\): \d+ llamadas, \d+ imágenes/,
    'la cuenta va en la misma línea: es el mismo ritmo y la misma pregunta');
});

test('F3 una entrada inválida queda en cuarentena con su toast y las demás arrancan', () => {
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);

    const ids = deps.automations.map((a) => a.id);
    assert.equal(ids.indexOf('rota'), -1, 'la inválida no entra en el bucle');
    // Las del repo + la grabada `bolsa-de-loot`. `rota` no cuenta: es la que
    // se queda en cuarentena, que es lo que este caso mide.
    assert.equal(ids.length, IDS_DEL_REPO.length + 1,
      'y las demás arrancan: no arrancar dejaría al owner sin interfaz');
    assert.ok(spies.toasts.some((t) => /rota.*cuarentena/i.test(t)),
      `el owner tiene que saber cuál se ha quedado fuera: ${spies.toasts.join(' | ')}`);
  });
});

test('F3 la task sale de src/tasks/ para las del repo y de la entrada para las grabadas', () => {
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);
    const porId = {};
    deps.automations.forEach((a) => { porId[a.id] = a.cfg; });

    assert.equal(porId['close-loot-bag'].verify, 'target-gone');
    assert.equal(porId['bolsa-de-loot'].verify, 'target-gone',
      'una grabada no tiene fichero en src/tasks/: lleva su task dentro');
    assert.equal(porId['bolsa-de-loot'].fallback.enabled, false,
      'y nace sin fallback: el tap a ciegas no se enciende desde el móvil');
  });
});

test('F3 `scaleRect` se resuelve UNA vez por id, no una por frame, y con SU baseResolution', () => {
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);

    assert.equal(registro.escalados.length, deps.automations.length,
      'dos multiplicaciones por frame para un valor que no cambia es lo que esto evita');
    const bases = registro.escalados.map((e) => e.baseRes.height).sort();
    assert.deepEqual(bases, [1080, 2340, 2400],
      'cada una con la baseResolution de su entrada: la grabada trae la del móvil que la grabó');
  });
});

test('F3 si el watcher lanza, `screen.release()` y `overlay.release()` corren UNA vez cada uno', () => {
  conMain({ watcherLanza: true }, (spies, registro) => {
    arrancarBucle(registro);

    assert.deepEqual(registro.liberadas, { screen: 1, overlay: 1 },
      'las plantillas cacheadas y las ventanas floaty son recursos del sistema');
    assert.ok(spies.toasts.some((t) => /boom en el bucle/.test(t)),
      'y el error no se traga: la burbuja se cierra diciendo por qué');
  });
});

test('F3 el bucle corre en un worker: el hilo de la interfaz no se queda bloqueado', () => {
  conMain({}, (spies, registro) => {
    const antes = spies.threads.length;
    arrancarBucle(registro);

    assert.equal(spies.threads.length, antes + 1,
      'el bucle bloquea durante minutos; arrancarlo en el handler congelaría ■');
  });
});

test('F3 conmutar el modo desde el panel llega al cfg VIVO del bucle', () => {
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);
    const grabada = deps.automations.filter((a) => a.id === 'bolsa-de-loot')[0];
    assert.equal(grabada.cfg.mode, 'detect');

    // Lo que hace el owner en el paso 3 del Job 7: ve que detecta bien y arma
    // la acción. El watcher relee `cfg.mode` en cada vuelta precisamente por esto.
    registro.burbuja.panel.emitir('click');
    spies.floaty.windows[1]['toggle:bolsa-de-loot:action'].emitir('click');

    assert.equal(grabada.cfg.mode, 'act',
      'sin este canal, activar la acción no haría nada hasta el ▶ siguiente');
  });
});

test('F3 sin permiso de superposición no hay bucle ni recursos colgando', () => {
  conMain({ mocks: { floatyPermission: false } }, (spies, registro) => {
    assert.deepEqual(registro.watchers, []);
    assert.ok(spies.toasts.some((t) => /superposici/i.test(t)));
    assert.equal(registro.burbuja, undefined, 'sin permiso no se crea ninguna ventana');
  });
});

test('F3 sin ninguna automatización utilizable se avisa y no se arranca el bucle', () => {
  // La capa repo trae sus targets, así que para quedarse sin nada hay que
  // romperlos TODOS desde la capa device, que es la que pisa por campo. Se
  // deriva de la config real: con la lista escrita a mano, el alta siguiente
  // dejaría una entrada sana en pie y este caso pasaría a probar otra cosa.
  const rotos = {};
  IDS_DEL_REPO.forEach((id) => { rotos[id] = { threshold: 9 }; });
  conMain({ store: rotos }, (spies, registro) => {
    registro.burbuja.run.emitir('click');

    assert.deepEqual(registro.watchers, []);
    assert.ok(spies.toasts.some((t) => /graba una/i.test(t)));
  });
});

test('F3 un settings inválido se AVISA por toast, no solo por consola, y el run sigue', () => {
  // Antes de este cableado, un settings inválido paraba el arranque entero con
  // su aviso. Degradarlo a `console.log` habría cambiado «no arranco y te digo
  // por qué» por «arranco raro y no te lo digo»: en el móvil nadie está mirando
  // la consola de AutoJS6.
  conMain({}, (spies, registro) => {
    const deps = arrancarBucle(registro);

    assert.ok(spies.toasts.some((t) => /settings inválidos/i.test(t)),
      `el error de settings tiene que verse: ${spies.toasts.join(' | ')}`);
    assert.equal(deps.automations.length, IDS_DEL_REPO.length + 1,
      'y no pone en cuarentena a nadie: no es culpa de ninguna entrada');
  });
});

test('F3 una entrada device que declara `fallback` queda en CUARENTENA', () => {
  // La salvaguarda mayor del spec. `validate` decide la capa por el id, así que
  // un registro device con el id de un target del REPO contaba como repo y su
  // `fallback` pasaba el filtro: bastaba editar el JSON a mano para encender el
  // tap a ciegas por coordenadas sin haberlas calibrado.
  conMain({
    store: { 'close-loot-bag': { fallback: { x: 999, y: 999, enabled: true } } },
  }, (spies, registro) => {
    registro.burbuja.run.emitir('click');

    const deps = registro.watchers[registro.watchers.length - 1];
    const ids = deps ? deps.automations.map((a) => a.id) : [];
    assert.equal(ids.indexOf('close-loot-bag'), -1,
      'la entrada manipulada no corre');
    assert.ok(spies.toasts.some((t) => /fallback/i.test(t) && /cuarentena/i.test(t)),
      `y se dice por qué: ${spies.toasts.join(' | ')}`);
  });
});

test('F3 un run que termina normal NO suelta la burbuja ni las plantillas', () => {
  // La otra mitad del caso de arriba: soltarlas en un `finally` cerraría la
  // burbuja al primer ■, y con ella la única interfaz desde la que se vuelve a
  // pulsar ▶ o se graba. Solo un error del bucle justifica cerrar.
  conMain({}, (spies, registro) => {
    arrancarBucle(registro);

    assert.deepEqual(registro.liberadas, { screen: 0, overlay: 0 },
      'el run ha terminado, pero la burbuja sigue siendo la interfaz');
  });
});

// --- F4: flujos (PR-2) ------------------------------------------------------

const fs = require('node:fs');
const path = require('node:path');
const flowValidate = require('../src/core/flow-validate.js');

const FLUJO_EJEMPLO = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'flows', 'ahumadero.json'), 'utf8'));

// La pantalla reconoce lo que se le pida: el título del ahumadero a 0.95.
const VE_EL_TITULO = {
  matchTemplate: function () {
    return mocks.crearResultado([{ point: { x: 200, y: 50 }, similarity: 0.95 }]);
  },
};

function capturandoLog(cuerpo) {
  const lineas = [];
  const original = console.log;
  console.log = function (mensaje) { lineas.push(String(mensaje)); };
  try {
    cuerpo(lineas);
  } finally {
    console.log = original;
  }
}

// El hilo de flujos espera con `sleep(250)`: la primera espera ociosa es que ya
// no hay nada pedido, y ahí se suelta la interfaz para que el hilo termine.
function soltarAlEstarOcioso(ms, registro) {
  if (ms === 250) registro.overlay.release();
}

test('F4 el flujo de ejemplo pasa flow-validate contra los targets REALES del repo', () => {
  const veredicto = flowValidate.validate(FLUJO_EJEMPLO, IDS_DEL_REPO);
  assert.deepEqual(veredicto, { ok: true });
});

test('F4 elegir un flujo en la burbuja lo corre en dryRun: recorre los nodos, no pulsa y dice por qué paró', () => {
  capturandoLog((lineas) => {
    conMain({ flujos: { ahumadero: FLUJO_EJEMPLO }, mocks: Object.assign({ select: 0 }, VE_EL_TITULO), alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select[0].items, ['Ahumadero: crear y cerrar']);
      const nodos = lineas.filter((l) => /^\[flujo ahumadero\] nodo /.test(l));
      assert.deepEqual(nodos.map((l) => /nodo (\S+)/.exec(l)[1]), ['ahumadero-abierto', 'crear-y-cerrar'],
        'el log muestra la secuencia de nodos');
      assert.equal(lineas.filter((l) => /TAP SIMULADO/.test(l)).length, 2, 'los dos taps de la secuencia, simulados');
      assert.deepEqual(spies.press, [], 'dryRun: ni un toque al dispositivo');
      assert.ok(lineas.some((l) => /\[flujo ahumadero\] stop: done/.test(l)));
      const estado = registro.burbuja.estado.textos;
      assert.match(estado[estado.length - 1], /Ahumadero: crear y cerrar · parada: done en crear-y-cerrar/,
        'la burbuja enseña el motivo de parada');
      assert.ok(estado.some((t) => /nodo ahumadero-abierto/.test(t)), 'y enseñó el nodo mientras corría');
    });
  });
});

test('F4 con dryRun apagado el flujo pulsa de verdad las coordenadas de la secuencia', () => {
  const original = settings.dryRun;
  settings.dryRun = false;
  try {
    conMain({ flujos: { ahumadero: FLUJO_EJEMPLO }, mocks: Object.assign({ select: 0 }, VE_EL_TITULO), alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.equal(spies.press.length, 2);
      assert.ok(Math.abs(spies.press[0].x - 1673) <= 3 && Math.abs(spies.press[0].y - 983) <= 3, 'Crear');
      assert.ok(Math.abs(spies.press[1].x - 2255) <= 3 && Math.abs(spies.press[1].y - 59) <= 3, 'cerrar');
    });
  } finally {
    settings.dryRun = original;
  }
});

test('F4 el watcher recibe isPaused y está pausado SOLO mientras corre el flujo', () => {
  const muestras = [];
  let deps = null;
  conMain({
    flujos: { ahumadero: FLUJO_EJEMPLO },
    mocks: Object.assign({ select: 0 }, VE_EL_TITULO),
    alDormir: (ms, registro) => {
      if (ms === 250) { registro.overlay.release(); return; }
      muestras.push(deps.isPaused());
    },
  }, (spies, registro) => {
    deps = arrancarBucle(registro);
    assert.equal(deps.isPaused(), false, 'sin flujo, el watcher manda');

    registro.burbuja.flujos.emitir('click');

    assert.ok(muestras.length > 0 && muestras.every((m) => m === true),
      'durante TODO el flujo el watcher no pulsa');
    assert.equal(deps.isPaused(), false, 'y al acabar vuelve a mandar');
  });
});

test('F4 ■ para un flujo en marcha: killed, ni un toque, y la tecla de volumen se suelta', () => {
  capturandoLog((lineas) => {
    conMain({
      flujos: { ahumadero: FLUJO_EJEMPLO },
      mocks: Object.assign({ select: 0 }, VE_EL_TITULO),
      alDormir: (ms, registro) => {
        if (ms === 250) { registro.overlay.release(); return; }
        registro.burbuja.stop.emitir('click');
      },
    }, (spies, registro) => {
      const original = settings.dryRun;
      settings.dryRun = false;
      try {
        registro.burbuja.flujos.emitir('click');
      } finally {
        settings.dryRun = original;
      }

      assert.ok(lineas.some((l) => /\[flujo ahumadero\] stop: killed/.test(l)));
      assert.deepEqual(spies.press, [], 'cancelado antes del primer gesto: no cae ni un tap');
      const ultima = spies.events.interceptions[spies.events.interceptions.length - 1];
      assert.deepEqual(ultima, { tecla: 'volume_down', activa: false }, 'al acabar, el volumen vuelve a ser el volumen');
    });
  });
});

test('F4 la tecla de volumen para el flujo en marcha por la misma vía que ■', () => {
  capturandoLog((lineas) => {
    conMain({
      flujos: { ahumadero: FLUJO_EJEMPLO },
      mocks: Object.assign({ select: 0 }, VE_EL_TITULO),
      alDormir: (ms, registro) => {
        if (ms === 250) { registro.overlay.release(); return; }
        registro.spies.events.pulsar('volume_down');
      },
    }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.ok(lineas.some((l) => /\[flujo ahumadero\] stop: killed/.test(l)));
    });
  });
});

test('F4 un flujo inválido se descarta del selector con sus errores y los demás siguen', () => {
  const roto = Object.assign({}, FLUJO_EJEMPLO, {
    id: 'roto',
    title: 'Roto',
    nodes: Object.assign({}, FLUJO_EJEMPLO.nodes, {
      'ahumadero-abierto': Object.assign({}, FLUJO_EJEMPLO.nodes['ahumadero-abierto'], {
        recognize: { kind: 'template', target: 'no-existe' },
      }),
    }),
  });
  capturandoLog((lineas) => {
    conMain({
      flujos: { ahumadero: FLUJO_EJEMPLO, roto: roto, ilegible: '{ no es json' },
      mocks: { select: -1 },
    }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select[0].items, ['Ahumadero: crear y cerrar'],
        'solo lo que pasa flow-validate se ofrece');
      assert.ok(lineas.some((l) => /roto\.json descartado/.test(l)));
      assert.ok(lineas.some((l) => /no-existe/.test(l)), 'con el error concreto');
      assert.ok(lineas.some((l) => /ilegible\.json descartado/.test(l)));
    });
  });
});

test('F4 un flujo con un recognize features se elige pero NO corre: aún sin cablear', () => {
  const conFeatures = Object.assign({}, FLUJO_EJEMPLO, {
    id: 'features',
    title: 'Por features',
    nodes: Object.assign({}, FLUJO_EJEMPLO.nodes, {
      'crear-y-cerrar': Object.assign({}, FLUJO_EJEMPLO.nodes['crear-y-cerrar'], {
        recognize: { kind: 'features', target: 'craft-and-close-smoker' },
      }),
    }),
  });
  capturandoLog((lineas) => {
    conMain({ flujos: { features: conFeatures }, mocks: Object.assign({ select: 0 }, VE_EL_TITULO), alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.ok(lineas.some((l) => /stop: unsupported/.test(l)));
      assert.deepEqual(spies.press, []);
    });
  });
});

// --- F5: rutas grabadas desde la burbuja (PR-4a) ----------------------------

const PASOS_RUTA = [
  { dir: { dx: 0, dy: -1 }, ms: 600 },
  { dir: { dx: 1, dy: 0 }, ms: 300 },
];

// Un flujo de un solo nodo que camina una ruta del disco.
function flujoDeRuta(ruta) {
  return {
    id: 'ir',
    title: 'Ir a la fundición',
    start: 'ir',
    limits: { maxRuntimeMs: 60000, maxSteps: 5 },
    nodes: { ir: { recognize: { kind: 'always' }, action: { kind: 'route', route: ruta }, next: [], timeoutMs: 1000 } },
  };
}

function conAjuste(nombre, valor, cuerpo) {
  const original = settings[nombre];
  settings[nombre] = valor;
  try {
    cuerpo();
  } finally {
    settings[nombre] = original;
  }
}

test('F5 el repo no trae rutas: cada ruta sale en ⛓ y caminaría, así que solo las graba el owner', () => {
  const dirRutas = path.join(__dirname, '..', 'data', 'routes');
  const rutas = fs.existsSync(dirRutas) ? fs.readdirSync(dirRutas).filter((f) => f.endsWith('.json')) : [];
  assert.deepEqual(rutas, []);
});

test('F5 un flujo con una acción route camina la ruta grabada: un WALK por paso, SIMULADOS con dryRun', () => {
  capturandoLog((lineas) => {
    conMain({ flujos: { ir: flujoDeRuta('mi-ruta') }, rutas: { 'mi-ruta': { id: 'mi-ruta', title: 'Mi ruta', steps: PASOS_RUTA } },
      mocks: { select: 0 }, alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select[0].items, ['Ir a la fundición', '🧭 Ruta: Mi ruta']);
      const caminos = lineas.filter((l) => /^\[flujo ir\] WALK SIMULADO/.test(l));
      assert.equal(caminos.length, 2, 'un WALK por paso de la ruta');
      assert.deepEqual(spies.gestures, [], 'dryRun: ni un gesto');
      assert.ok(lineas.some((l) => /\[flujo ir\] stop: done/.test(l)));
    });
  });
});

test('F5 con dryRun apagado la ruta sale por el joystick de settings, con la duración de cada paso', () => {
  conAjuste('dryRun', false, () => {
    conMain({ flujos: { ir: flujoDeRuta('mi-ruta') }, rutas: { 'mi-ruta': { id: 'mi-ruta', title: 'Mi ruta', steps: PASOS_RUTA } },
      mocks: { select: 0 }, alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      const { center, radius } = settings.flowJoystick;
      assert.deepEqual(spies.gestures.map((g) => ({ durationMs: g.durationMs, points: g.points.slice(0, 2) })), [
        { durationMs: 600, points: [[center.x, center.y], [center.x, center.y - radius]] },
        { durationMs: 300, points: [[center.x, center.y], [center.x + radius, center.y]] },
      ]);
    });
  });
});

test('F5 un flujo que usa una ruta que no existe se descarta con su error y no sale en el selector', () => {
  capturandoLog((lineas) => {
    conMain({ flujos: { ir: flujoDeRuta('fantasma') }, mocks: { select: 0 } }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select, [], 'no hay nada que elegir');
      assert.ok(lineas.some((l) => /route "fantasma" no es una ruta que exista/.test(l)));
    });
  });
});

test('F5 una ruta vacía o rota se descarta con su error, y el flujo que la usaba con ella', () => {
  capturandoLog((lineas) => {
    conMain({ flujos: { ir: flujoDeRuta('vacia') },
      rutas: { vacia: { id: 'vacia', title: 'Vacía', steps: [] }, rota: '{ no es json' }, mocks: { select: 0 } }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select, []);
      assert.ok(lineas.some((l) => /ruta data\/routes\/vacia\.json descartada/.test(l)));
      assert.ok(lineas.some((l) => /ruta data\/routes\/rota\.json descartada/.test(l)));
      assert.ok(lineas.some((l) => /route "vacia" no es una ruta que exista/.test(l)));
    });
  });
});

test('F5 con 🛡 encendido, 🧭 lo dice en la burbuja: no abre el panel ni mueve nada', () => {
  conMain({}, (spies, registro) => {
    registro.burbuja.rutas.emitir('click');

    assert.equal(spies.floaty.windows.length, 1, 'solo la burbuja: el panel no se abrió');
    assert.deepEqual(spies.gestures, []);
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /🧭 necesita 🛡 apagado/);
    assert.deepEqual(spies.toasts.filter((t) => /🧭/.test(t)), []);
  });
});

test('F5 grabar de punta a punta: 🧭, una flecha con gesto REAL, guardar, y un flujo la usa', () => {
  conAjuste('dryRun', false, () => {
    // Un flujo que usa una ruta que todavía no existe: no aparece en el selector.
    conMain({ flujos: { ir: flujoDeRuta('aparicion-fundicion') },
      mocks: { select: 0, rawInput: 'Aparición → Fundición' }, alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');
      assert.deepEqual(spies.dialogs.select, [], 'sin la ruta, el flujo no sale');

      registro.burbuja.rutas.emitir('click');
      const panel = spies.floaty.windows[1];
      assert.ok(panel, '🧭 con 🛡 apagado abre el panel');

      panel['ms-800'].emitir('click');
      panel['flecha-n'].emitir('click');
      panel['ms-300'].emitir('click');
      panel['flecha-se'].emitir('click');

      const { center, radius } = settings.flowJoystick;
      const diagonal = Math.round(radius * Math.SQRT1_2);
      assert.deepEqual(spies.gestures.map((g) => ({ durationMs: g.durationMs, points: g.points.slice(0, 2) })), [
        { durationMs: 800, points: [[center.x, center.y], [center.x, center.y - radius]] },
        { durationMs: 300, points: [[center.x, center.y], [center.x + diagonal, center.y + diagonal]] },
      ], 'cada flecha camina por el joystick, que es el mismo gesto de un nodo walk');
      assert.deepEqual(spies.press, [], 'y ningún tap: caminar no pulsa');

      panel.guardar.emitir('click');

      const guardada = JSON.parse(spies.files.contenido('data/routes/aparicion-fundicion.json'));
      assert.deepEqual(guardada, {
        id: 'aparicion-fundicion',
        title: 'Aparición → Fundición',
        steps: [{ dir: { dx: 0, dy: -1 }, ms: 800 }, { dir: { dx: 1, dy: 1 }, ms: 300 }],
      });
      assert.deepEqual(flowValidate.validateRoute(guardada), { ok: true });
      assert.equal(panel.cerrada, true, 'guardar cierra el panel');
      assert.equal(spies.files.contenido('data/routes/aparicion-fundicion.json.tmp'), undefined);

      // Y el flujo que la esperaba ya es válido y la camina, sin reiniciar el script.
      spies.gestures.length = 0;
      registro.burbuja.flujos.emitir('click');
      assert.deepEqual(spies.dialogs.select[0].items, ['Ir a la fundición', '🧭 Ruta: Aparición → Fundición']);
      assert.equal(spies.gestures.length, 2, 'el flujo camina los dos pasos grabados');
    });
  });
});

test('una ruta guardada sale sola en ⛓ y elegirla la recorre, sin escribir ningún flujo', () => {
  capturandoLog((lineas) => {
    conMain({ rutas: { 'mi-ruta': { id: 'mi-ruta', title: 'Mi ruta', steps: PASOS_RUTA } },
      mocks: { select: 0 }, alDormir: soltarAlEstarOcioso }, (spies, registro) => {
      registro.burbuja.flujos.emitir('click');

      assert.deepEqual(spies.dialogs.select[0].items, ['🧭 Ruta: Mi ruta']);
      const caminos = lineas.filter((l) => /^\[flujo ruta-mi-ruta\] WALK/.test(l));
      assert.equal(caminos.length, PASOS_RUTA.length, 'un WALK por paso de la ruta');
      assert.ok(lineas.some((l) => /\[flujo ruta-mi-ruta\] stop: done/.test(l)));
    });
  });
});

test('F5 «Probar» reproduce lo grabado por el mismo camino, y Cancelar no escribe nada', () => {
  conAjuste('dryRun', false, () => {
    conMain({}, (spies, registro) => {
      registro.burbuja.rutas.emitir('click');
      const panel = spies.floaty.windows[1];
      panel['flecha-e'].emitir('click');
      panel['flecha-n'].emitir('click');
      spies.gestures.length = 0;

      panel.probar.emitir('click');

      assert.equal(spies.gestures.length, 2);
      assert.deepEqual(spies.gestures.map((g) => g.points[1]),
        [[settings.flowJoystick.center.x + settings.flowJoystick.radius, settings.flowJoystick.center.y],
          [settings.flowJoystick.center.x, settings.flowJoystick.center.y - settings.flowJoystick.radius]]);

      panel.cancelar.emitir('click');
      assert.equal(panel.cerrada, true);
      assert.deepEqual(spies.files.rutas().filter((r) => /data\/routes/.test(r)), []);
    });
  });
});

test('F5 apagar 🛡 a mitad: el panel abierto no mueve nada y no apunta pasos', () => {
  conAjuste('dryRun', false, () => {
    conMain({}, (spies, registro) => {
      registro.burbuja.rutas.emitir('click');
      const panel = spies.floaty.windows[1];

      registro.burbuja.dryRun.emitir('click');
      panel['flecha-n'].emitir('click');

      assert.deepEqual(spies.gestures, [], 'dryRun sigue suprimiendo todos los gestos');
      panel.guardar.emitir('click');
      const estado = panel.estado.textos;
      assert.equal(estado[estado.length - 1], 'Ruta vacía: pulsa una flecha');
    });
  });
});

test('F5 soltar la interfaz (✕) cierra el panel de rutas', () => {
  conAjuste('dryRun', false, () => {
    conMain({}, (spies, registro) => {
      registro.burbuja.rutas.emitir('click');
      const panel = spies.floaty.windows[1];

      registro.burbuja.salir.emitir('click');

      assert.equal(panel.cerrada, true);
    });
  });
});

// --- PR-4b-1: 📍 de punta a punta, con los módulos REALES -------------------

const sitioValidate = require('../src/core/place.js');

// Un clip es una imagen NUEVA y sabe de dónde se recortó: el doble de findImage
// responde según el trozo. Sin esto el clip del doble por defecto devuelve el
// propio frame, y reciclar «el recorte» reciclaría la captura.
function clipConOrigenDeMain(img, x, y, w, h) {
  const recorte = mocks.crearImagen({ width: w, height: h, nombre: 'recorte' });
  recorte.origen = { x: x, y: y };
  return recorte;
}

function mocksDeSitios(extra) {
  return Object.assign({
    device: { width: 2316, height: 1080 },
    clip: clipConOrigenDeMain,
    // La referencia que se lee de disco es el PNG que se guardó: un minimapa.
    read: () => mocks.crearImagen({ width: 277, height: 273, nombre: 'referencia-leida' }),
    // Todos los trozos aparecen 2 px a la derecha y 23 más arriba en la
    // referencia: el personaje ha subido.
    findImage: (ref, trozo) => (esUnaToma(ref)
      ? { x: trozo.origen.x, y: trozo.origen.y }
      : { x: trozo.origen.x + 2, y: trozo.origen.y - 23 }),
  }, extra);
}

// La referencia se toma dos veces y la segunda se busca en la primera: ahí el
// personaje está quieto, (0, 0). Lo que se busca en la referencia LEÍDA de disco
// (`images.read`) es lo que cambia de sitio.
function esUnaToma(ref) {
  return ref.nombre === 'recorte';
}

test('P1 📍 de punta a punta: el primero crea la referencia en (0, 0), el segundo localiza y guarda', () => {
  capturandoLog((lineas) => conMain({ mocks: mocksDeSitios({}) }, (spies, registro) => {
    registro.burbuja.sitio.emitir('click');

    assert.deepEqual(JSON.parse(spies.files.contenido('data/places/sitio-1.json')),
      { id: 'sitio-1', title: 'sitio-1', x: 0, y: 0, ref: 'referencia.png@277x273' });
    assert.equal(spies.images.save.length, 1);
    assert.deepEqual([spies.images.save[0].formato, spies.images.save[0].calidad], ['png', 100]);
    assert.notEqual(spies.files.contenido('data/places/referencia.png'), undefined, 'la referencia queda en su sitio');
    assert.equal(spies.files.contenido('data/places/referencia.png.tmp'), undefined);
    assert.ok(lineas.some((l) => /(^|\s)sitio: sitio-1 en \(0, 0\)$/.test(l)));

    registro.burbuja.sitio.emitir('click');

    const fundicion = JSON.parse(spies.files.contenido('data/places/sitio-2.json'));
    assert.deepEqual(fundicion, { id: 'sitio-2', title: 'sitio-2', x: 2, y: -23, ref: 'referencia.png@277x273' });
    assert.deepEqual(sitioValidate.validate(fundicion), { ok: true });
    assert.equal(spies.images.save.length, 1, 'la referencia no se reescribe');
    assert.ok(lineas.some((l) => /(^|\s)sitio: sitio-2 en \(2, -23\)$/.test(l)));
    assert.ok(lineas.some((l) => /minimapa: trozos \(2, -23\) · \(2, -23\) · \(2, -23\)$/.test(l)));
    assert.deepEqual(spies.toasts.filter((t) => /sitio|📍|referencia/i.test(t)), [], 'sin toast');
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /^📍 Guardado sitio-2 en \(2, -23\)$/);
    assert.deepEqual(spies.gestures, [], 'ni un gesto');
  }));
});

test('P1 sin consenso (8 px entre dos trozos, el tercero perdido): se dice y no se guarda nada', () => {
  let k = 0;
  const hallazgos = [{ x: 23, y: -1 }, { x: 31, y: 4 }, null];
  capturandoLog((lineas) => conMain({
    store: {},
    mocks: mocksDeSitios({
      findImage: (ref, trozo) => {
        if (esUnaToma(ref)) return { x: trozo.origen.x, y: trozo.origen.y };
        const h = hallazgos[k % 3];
        k += 1;
        return h && { x: trozo.origen.x + h.x, y: trozo.origen.y + h.y };
      },
    }),
  }, (spies, registro) => {
    registro.burbuja.sitio.emitir('click');
    const antes = spies.files.rutas().filter((r) => /data\/places\//.test(r));
    assert.equal(antes.length, 2, 'la referencia y el primer sitio');

    registro.burbuja.sitio.emitir('click');

    assert.deepEqual(spies.files.rutas().filter((r) => /data\/places\//.test(r)), antes, 'no se guarda NADA');
    assert.ok(lineas.some((l) => /sitio: no localizado \(los trozos no coinciden/.test(l)));
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /No localizado.*No guardo nada/);
    assert.equal(spies.dialogs.rawInput.length, 0, '📍 no pregunta nombres');
  }));
});

test('P1 con sitios en data/places/ pero sin referencia.png: 📍 no crea otra referencia que los deje huérfanos', () => {
  const viejo = { id: 'fundicion', title: 'Fundición', x: 0, y: 0, ref: 'referencia.png@277x273' };
  capturandoLog((lineas) => conMain({
    mocks: mocksDeSitios({
      rawInput: 'Nuevo',
      files: { 'data/targets.json': '{}', 'data/places/fundicion.json': JSON.stringify(viejo) },
    }),
  }, (spies, registro) => {
    registro.burbuja.sitio.emitir('click');

    assert.equal(spies.files.contenido('data/places/referencia.png'), undefined, 'no hay referencia nueva');
    assert.equal(spies.files.contenido('data/places/nuevo.json'), undefined);
    assert.equal(spies.images.save.length, 0);
    assert.deepEqual(spies.images.clip, [], 'ni recorta ningún minimapa');
    assert.ok(lineas.some((l) => /sitio: no localizado \(hay 1 sitio\(s\) en data\/places\/ y falta referencia\.png/.test(l)));
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /restáurala o borra data\/places\//);
  }));
});

test('P1 con un sitio medido contra otra referencia: 📍 se niega y no guarda nada', () => {
  const ajeno = { id: 'fundicion', title: 'Fundición', x: 3, y: 4, ref: 'referencia.png@450x455' };
  capturandoLog(() => conMain({
    mocks: mocksDeSitios({
      rawInput: 'Nuevo',
      files: {
        'data/targets.json': '{}',
        'data/places/fundicion.json': JSON.stringify(ajeno),
        'data/places/referencia.png': '<png 277x273>',
      },
    }),
  }, (spies, registro) => {
    registro.burbuja.sitio.emitir('click');

    assert.equal(spies.files.contenido('data/places/nuevo.json'), undefined);
    assert.equal(spies.dialogs.rawInput.length, 0);
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /otra referencia \(fundicion\).*referencia\.png@277x273/);
  }));
});

// --- PR-4b-2: «📍 Ir a <sitio>» de punta a punta, con los módulos REALES ----

const REF_SITIOS = 'referencia.png@277x273';

function sitioEnDisco(id, x, y) {
  return JSON.stringify({ id: id, title: id, x: x, y: y, ref: REF_SITIOS });
}

// Un mundo que SE MUEVE con cada gesto: el personaje anda `ms / 32` px en la
// dirección del joystick (el segundo punto del trazo respecto al centro), y el
// minimapa de ahora lo ve en la referencia desplazado esa cantidad. `ctx.spies`
// se rellena cuando `conMain` ya ha instalado los dobles.
function mocksDeIrA(ctx, sitios, pared) {
  const posicion = () => {
    let x = 0;
    let y = 0;
    ctx.spies.gestures.forEach((g) => {
      if (pared && pared(g)) return;
      const c = settings.flowJoystick;
      const dx = (g.points[1][0] - c.center.x) / c.radius;
      const dy = (g.points[1][1] - c.center.y) / c.radius;
      x += dx * g.durationMs / settings.navigate.msPerPx;
      y += dy * g.durationMs / settings.navigate.msPerPx;
    });
    return { x: Math.round(x), y: Math.round(y) };
  };
  const files = { 'data/targets.json': '{}', 'data/places/referencia.png': '<png 277x273>' };
  Object.keys(sitios).forEach((id) => { files[`data/places/${id}.json`] = sitios[id]; });
  return mocksDeSitios({
    select: 0,
    files: files,
    findImage: (ref, trozo) => {
      const p = posicion();
      return { x: trozo.origen.x + p.x, y: trozo.origen.y + p.y };
    },
  });
}

test('P2 ⛓ ofrece «📍 Ir a <sitio>» por cada sitio guardado, después de los flujos y las rutas', () => {
  const ctx = {};
  const mocksIrA = mocksDeIrA(ctx, { salida: sitioEnDisco('salida', 0, 0), al: sitioEnDisco('al', 23.5, -50) });
  mocksIrA.files['data/routes/mi-ruta.json'] = JSON.stringify({ id: 'mi-ruta', title: 'Mi ruta', steps: PASOS_RUTA });
  capturandoLog(() => conMain({
    mocks: Object.assign(mocksIrA, { select: -1 }),
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    assert.deepEqual(spies.dialogs.select[0].items, ['🧭 Ruta: Mi ruta', '📍 Ir a al', '📍 Ir a salida']);
  }));
});

test('P2 un sitio con datos inválidos no sale en ⛓ y se dice en el log', () => {
  const ctx = {};
  capturandoLog((lineas) => conMain({
    mocks: Object.assign(mocksDeIrA(ctx, { roto: JSON.stringify({ id: 'roto', title: 'Roto', x: 'a', y: 0, ref: REF_SITIOS }) }), { select: -1 }),
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    assert.deepEqual(spies.dialogs.select, [], 'no hay nada que elegir');
    assert.ok(lineas.some((l) => /sitio data\/places\/roto\.json descartado: place\.x y place\.y deben ser números/.test(l)));
  }));
});

test('P2 con 🛡 encendido «Ir a» no camina ni simula un bucle: lo dice en la burbuja', () => {
  const ctx = {};
  capturandoLog((lineas) => conMain({
    mocks: mocksDeIrA(ctx, { al: sitioEnDisco('al', 23.5, -50) }), alDormir: soltarAlEstarOcioso,
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    assert.deepEqual(spies.gestures, []);
    assert.equal(lineas.filter((l) => /^ir-a: al desde/.test(l)).length, 0, 'ni un paso simulado');
    assert.deepEqual(spies.images.clip, [], 'ni siquiera captura el minimapa');
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /^📍 Ir a al: 🛡 encendido: no camino/);
    assert.deepEqual(spies.toasts.filter((t) => /📍|ir-a/i.test(t)), [], 'sin toast');
  }));
});

test('P2 «Ir a» de verdad: localiza, anda por el joystick y llega, con una línea de log por paso', () => {
  const ctx = {};
  conAjuste('dryRun', false, () => capturandoLog((lineas) => conMain({
    mocks: mocksDeIrA(ctx, { al: sitioEnDisco('al', 0, -50) }), alDormir: soltarAlEstarOcioso,
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    const pasos = lineas.filter((l) => /^ir-a: al desde/.test(l));
    assert.ok(pasos.length >= 2 && pasos.length <= 4, `pasos: ${pasos.length}`);
    assert.equal(pasos[0], 'ir-a: al desde (0, 0) → paso arriba 600 ms');
    assert.equal(spies.gestures.length, pasos.length, 'un gesto de joystick por línea');
    const { center, radius } = settings.flowJoystick;
    assert.deepEqual(spies.gestures[0].points.slice(0, 2), [[center.x, center.y], [center.x, center.y - radius]]);
    assert.ok(lineas.some((l) => /^ir-a: al fin: llegado \(/.test(l)));
    const estado = registro.burbuja.estado.textos;
    assert.equal(estado[estado.length - 1], '📍 Llegué a al');
    assert.deepEqual(spies.press, [], 'caminar no pulsa');
    assert.deepEqual(spies.toasts.filter((t) => /📍|ir-a/i.test(t)), [], 'sin toast');
    assert.equal(registro.liberadas.overlay, 1);
  })));
});

test('P2 «Ir a» contra un obstáculo: para atascado con el motivo en la burbuja', () => {
  const ctx = {};
  conAjuste('dryRun', false, () => capturandoLog((lineas) => conMain({
    mocks: mocksDeIrA(ctx, { al: sitioEnDisco('al', 0, -50) }, () => true), alDormir: soltarAlEstarOcioso,
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    assert.equal(spies.gestures.length, 3);
    assert.ok(lineas.some((l) => /^ir-a: al fin: atascado /.test(l)));
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /^📍 Atascado yendo a al/);
  })));
});

test('P2 «Ir a» un sitio medido con otra referencia se niega sin andar', () => {
  const ctx = {};
  const ajeno = JSON.stringify({ id: 'al', title: 'al', x: 0, y: -50, ref: 'referencia.png@450x455' });
  conAjuste('dryRun', false, () => capturandoLog((lineas) => conMain({
    mocks: mocksDeIrA(ctx, { al: ajeno }), alDormir: soltarAlEstarOcioso,
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.flujos.emitir('click');

    assert.deepEqual(spies.gestures, []);
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /se midió con otra referencia \(referencia\.png@450x455\)/);
  })));
});

test('P2 con el panel ☰ abierto «Ir a» no camina', () => {
  const ctx = {};
  conAjuste('dryRun', false, () => capturandoLog(() => conMain({
    mocks: mocksDeIrA(ctx, { al: sitioEnDisco('al', 0, -50) }), alDormir: soltarAlEstarOcioso,
  }, (spies, registro) => {
    ctx.spies = spies;
    registro.burbuja.panel.emitir('click');
    registro.burbuja.flujos.emitir('click');

    assert.deepEqual(spies.gestures, []);
    const estado = registro.burbuja.estado.textos;
    assert.match(estado[estado.length - 1], /cierra el panel ☰ antes/);
  })));
});
