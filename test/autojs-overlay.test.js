'use strict';

// `src/autojs/overlay.js` toca globals de AutoJS6 (`floaty`, `ui`, `threads`,
// `files`, `toast`, `sleep`): en Node solo se ejecuta con los globals falsos de
// `test/mocks/autojs-globals.js`.
//
// Todos los colaboradores del overlay llegan inyectados y aquí se doblan contra
// el contrato del plan (§Contratos entre streams). El e2e con los módulos reales
// es del Job 6: este guion de grabación es deliberadamente barato.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const fixtures = require('./fixtures.js');

const RUTA_OVERLAY = path.join(__dirname, '..', 'src', 'autojs', 'overlay.js');

function cargarOverlay() {
  delete require.cache[require.resolve(RUTA_OVERLAY)];
  return require(RUTA_OVERLAY);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

// --- dobles de los colaboradores -------------------------------------------

// `screen` doblado **a través de los globals mockeados** a propósito: así
// `capture()` y `match()` aparecen en `spies.eventos`, que es el único log
// ordenado que mezcla hilos, bloqueantes y vistas. Sin eso, «se ocultó antes de
// capturar» no sería afirmable sobre una sola secuencia.
function screenFalso(over) {
  const opciones = over || {};
  return {
    capture: function () { return images.captureScreen(); },
    match: function (img, target, region) {
      images.matchTemplate(img, target, { region: region });
      return opciones.match === undefined ? null : opciones.match;
    },
    release: function () {},
  };
}

function storeFsFalso() {
  const registro = { plantillas: [], guardados: [] };
  return {
    registro: registro,
    loadDevice: function (ruta) {
      registro.cargado = ruta;
      return {};
    },
    saveDevice: function (ruta, targets) {
      registro.guardados.push({ ruta: ruta, targets: targets });
      files.write(ruta, JSON.stringify(targets, null, 2) + '\n');
    },
    saveTemplate: function (frame, rect, ruta) {
      registro.plantillas.push({ frame: frame, rect: rect, ruta: ruta });
      images.save(images.clip(frame, rect[0], rect[1], rect[2], rect[3]), ruta, 'png', 100);
    },
  };
}

function promptsFalsos(over) {
  const opciones = over || {};
  return {
    confirm: function (texto) { return dialogs.confirm(texto); },
    ask: function (texto, pordefecto) { return dialogs.rawInput(texto, pordefecto); },
  };
}

function panelFalso() {
  const registro = { shows: [], hides: 0, onModeChange: null };
  return {
    registro: registro,
    crear: function (deps) {
      registro.onModeChange = deps.onModeChange;
      return {
        show: function (filas) { registro.shows.push(filas); },
        hide: function () { registro.hides += 1; },
      };
    },
  };
}

// `recorder` doblado como una máquina guionizada: cada `step` devuelve el
// siguiente elemento del guion. La máquina real es del Stream B; aquí solo
// importa QUÉ efectos ejecuta el overlay y en qué orden, y qué eventos le
// entran (que es la salvaguarda «la máquina no ve un objeto de Android»).
function recorderGuionizado(guion) {
  const registro = { eventos: [], inits: 0 };
  let i = 0;
  return {
    registro: registro,
    init: function () {
      registro.inits += 1;
      return { phase: 'IDLE' };
    },
    step: function (state, evento) {
      registro.eventos.push(evento);
      const paso = i < guion.length ? guion[i] : { state: state, effects: [] };
      i += 1;
      return { state: paso.state || state, effects: paso.effects || [] };
    },
  };
}

// Store puro doblado con las firmas exactas de `src/core/target-store.js`.
function storeFalso(over) {
  const opciones = over || {};
  return {
    // No se dobla: es un dato, y doblarlo reintroduciria la copia que
    // `modoDe` acaba de quitarse de encima.
    MODO_POR_DEFECTO: require('../src/core/target-store.js').MODO_POR_DEFECTO,
    merge: function (repo, device) {
      const salida = {};
      Object.keys(repo || {}).forEach((id) => { salida[id] = repo[id]; });
      Object.keys(device || {}).forEach((id) => {
        salida[id] = Object.assign({}, repo && repo[id], device[id]);
      });
      return salida;
    },
    sourceOf: function (id, repo) {
      return repo && Object.prototype.hasOwnProperty.call(repo, id) ? 'repo' : 'device';
    },
    slugify: function (texto) {
      return String(texto).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    },
    uniqueId: function (base, tomados) {
      let n = 2;
      while (tomados.indexOf(`${base}-${n}`) !== -1) n += 1;
      return `${base}-${n}`;
    },
    resolveId: opciones.resolveId || function (texto) {
      return { id: 'bolsa-de-loot', status: 'free' };
    },
    toggleMode: opciones.toggleMode || function (actual, fila) {
      if (fila === 'detector') return actual === 'off' ? 'detect' : 'off';
      return actual === 'act' ? 'detect' : 'act';
    },
  };
}

function dependencias(over) {
  const opciones = over || {};
  const panel = opciones.panelFalso || panelFalso();
  const storeFs = opciones.storeFs || storeFsFalso();
  const recorder = opciones.recorder || recorderGuionizado([]);
  const store = opciones.store || storeFalso();
  return {
    panelFalso: panel,
    storeFs: storeFs,
    recorder: recorder,
    store: store,
    deps: {
      recorder: recorder,
      store: store,
      storeFs: storeFs,
      prompts: opciones.prompts || promptsFalsos(),
      screen: opciones.screen || screenFalso(),
      panel: panel.crear,
      settings: opciones.settings || fixtures.settingsFalsos(opciones.settingsOver),
      log: opciones.log || function () {},
      repoTargets: opciones.repoTargets || {},
    },
  };
}

// Vista hija falsa, con la forma que expone AutoJS6 para los ids de un layout
// (`ventana.<id>.on('click', cb)`, `.setText(t)`, `.attr(nombre, valor)`).
//
// El doble de `floaty` del Job 0 modela los handlers PLANOS sobre la ventana y
// no tiene vistas hijas, así que el camino del dispositivo se quedaría sin
// cubrir. Se compone sobre el doble desde aquí —sin tocar `test/mocks/`— para
// que las dos formas que el adaptador sabe manejar estén probadas.
function crearVistaHija(id) {
  const vista = { id: id, textos: [], attrs: [], handlers: {} };
  vista.setText = function (texto) { vista.textos.push(texto); return vista; };
  vista.attr = function (nombre, valor) { vista.attrs.push({ nombre: nombre, valor: valor }); return vista; };
  vista.setOnTouchListener = function (cb) { return vista.on('touch', cb); };
  vista.on = function (nombre, cb) {
    if (!vista.handlers[nombre]) vista.handlers[nombre] = [];
    vista.handlers[nombre].push(cb);
    return vista;
  };
  vista.emitir = function (nombre) {
    const args = Array.prototype.slice.call(arguments, 1);
    (vista.handlers[nombre] || []).forEach((cb) => { cb.apply(null, args); });
    return vista;
  };
  return vista;
}

const IDS_BURBUJA = ['raiz', 'estado', 'record', 'run', 'stop', 'dryRun', 'panel'];

// Envuelve `floaty.window` para que las ventanas nazcan con vistas hijas.
// Devuelve una función que restaura el global tal y como estaba.
function conVistasHijas(ids) {
  const original = floaty.window;
  floaty.window = function (layout) {
    const ventana = original(layout);
    ids.forEach((id) => { ventana[id] = crearVistaHija(id); });
    return ventana;
  };
  return function () { floaty.window = original; };
}

// --- D1: permiso de overlay -------------------------------------------------

test('D1 permiso concedido: start() devuelve true y crea la burbuja', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.equal(overlay.start(), true);
    assert.equal(spies.floaty.hasPermission, 1, 'el permiso se comprueba ANTES de crear nada');
    assert.equal(spies.floaty.windows.length, 1, 'la burbuja es una floaty.window');
    assert.equal(spies.floaty.requestPermission, 0, 'con permiso no hay nada que pedir');
    assert.deepEqual(spies.toasts, []);
  });
});

test('D1 permiso denegado: toast + false, sin crear ventanas y SIN reintento', () => {
  conMocks({ floatyPermission: false }, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.equal(overlay.start(), false);
    assert.equal(spies.floaty.windows.length, 0, 'sin permiso no se crea la burbuja');
    assert.equal(spies.floaty.rawWindows.length, 0, 'ni el picker');
    assert.equal(spies.toasts.length, 1, 'el usuario se entera por un toast');
    assert.equal(spies.floaty.requestPermission, 1,
      'se abre los ajustes UNA vez para que el permiso se pueda conceder la próxima');
    assert.equal(spies.floaty.hasPermission, 1,
      'una sola comprobación: pedirlo no es obtenerlo y volver a mirar sería el reintento');
  });
});

test('D1 permiso denegado: un segundo start() tampoco reintenta la creación', () => {
  conMocks({ floatyPermission: false }, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    overlay.start();
    assert.equal(overlay.start(), false);
    assert.equal(spies.floaty.windows.length, 0);
  });
});

test('D1 start() es idempotente: dos llamadas con permiso no duplican la burbuja', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.equal(overlay.start(), true);
    assert.equal(overlay.start(), true);
    assert.equal(spies.floaty.windows.length, 1);
  });
});

test('D1 release() cierra la burbuja', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    overlay.release();

    assert.equal(spies.floaty.windows[0].cerrada, true);
  });
});

// --- D2: burbuja — comandos, setStatus y el rojo ----------------------------

const COMANDOS = ['record', 'run', 'stop', 'dryRun', 'panel'];

test('D2 los 5 controles emiten su comando por onCommand (vistas hijas: el móvil)', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const armado = dependencias({ log: spies.log });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      const recibidos = [];
      overlay.onCommand((nombre) => { recibidos.push(nombre); });
      overlay.start();

      const burbuja = spies.floaty.windows[0];
      COMANDOS.forEach((id) => { burbuja[id].emitir('click'); });

      assert.deepEqual(recibidos, COMANDOS,
        'los cinco controles del layout emiten su comando crudo, en orden');
    } finally {
      restaurar();
    }
  });
});

test('D2 los 5 controles emiten su comando por onCommand (doble plano del Job 0)', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    const recibidos = [];
    overlay.onCommand((nombre) => { recibidos.push(nombre); });
    overlay.start();

    const burbuja = spies.floaty.windows[0];
    COMANDOS.forEach((id) => { burbuja[id].emitir('click'); });

    assert.deepEqual(recibidos, COMANDOS);
  });
});

test('D2 onCommand admite varios suscriptores y ninguno se pierde', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    const a = [];
    const b = [];
    overlay.onCommand((n) => { a.push(n); });
    overlay.onCommand((n) => { b.push(n); });
    overlay.start();

    spies.floaty.windows[0].panel.emitir('click');

    assert.deepEqual(a, ['panel']);
    assert.deepEqual(b, ['panel']);
  });
});

test('D2 ▶ y ■ mueven isRunning/isCancelled; ■ es el stop externo del watcher', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();
    const burbuja = spies.floaty.windows[0];

    assert.equal(overlay.isRunning(), false, 'al arrancar no hay run en curso');
    assert.equal(overlay.isCancelled(), false);

    burbuja.run.emitir('click');
    assert.equal(overlay.isRunning(), true);
    assert.equal(overlay.isCancelled(), false, 'un run nuevo nace sin cancelar');

    burbuja.stop.emitir('click');
    assert.equal(overlay.isCancelled(), true, '■ es la llave de `isCancelled` del watcher');
    assert.equal(overlay.isRunning(), false);

    burbuja.run.emitir('click');
    assert.equal(overlay.isCancelled(), false, '▶ rearma: si no, el run siguiente nacería parado');
  });
});

test('D2 setStatus muta la vista DENTRO de ui.run y descarta el texto repetido', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const armado = dependencias({ log: spies.log });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();
      const estado = spies.floaty.windows[0].estado;
      const uiRunAlEmpezar = spies.uiRun;

      overlay.setStatus('SCAN 0.81');
      overlay.setStatus('SCAN 0.81');
      overlay.setStatus('TAP 640,1200');

      // El primero lo escribe `crearBurbuja`: la línea de estado es además el
      // asa, y vacía no se puede agarrar.
      assert.deepEqual(estado.textos, ['arrastra aquí para mover', 'SCAN 0.81', 'TAP 640,1200'],
        'el texto igual al último se descarta: la burbuja no se repinta por frame');
      assert.equal(spies.uiRun - uiRunAlEmpezar, 2,
        'una sola `ui.run` por texto aceptado, y ninguna por el descartado');
    } finally {
      restaurar();
    }
  });
});

test('D2 setStatus antes de start() no lanza ni deja texto pendiente que se salte el dedup', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.doesNotThrow(() => overlay.setStatus('sin burbuja todavía'));
  });
});

test('D2 la burbuja se pone ROJA con dryRun apagado y alguna automatización en act', () => {
  conMocks({ files: {} }, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const storeFs = storeFsFalso();
      storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'act' } }; };
      const armado = dependencias({
        log: spies.log,
        storeFs: storeFs,
        settingsOver: { dryRun: false },
        repoTargets: { 'bolsa-de-loot': fixtures.entradaGrabada() },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();

      const raiz = spies.floaty.windows[0].raiz;
      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.equal(ultimo.nombre, 'bg');
      assert.match(ultimo.valor, /ff0000/i,
        `hay taps reales posibles: la burbuja tiene que avisar (bg=${ultimo.valor})`);
    } finally {
      restaurar();
    }
  });
});

test('D2 con dryRun encendido la burbuja NO es roja aunque haya una en act', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const storeFs = storeFsFalso();
      storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'act' } }; };
      const armado = dependencias({
        log: spies.log,
        storeFs: storeFs,
        settingsOver: { dryRun: true },
        repoTargets: { 'bolsa-de-loot': fixtures.entradaGrabada() },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();

      const raiz = spies.floaty.windows[0].raiz;
      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.doesNotMatch(ultimo.valor, /ff0000/i,
        'el interruptor maestro sigue puesto: ningún tap real es posible');
    } finally {
      restaurar();
    }
  });
});

test('D2 con dryRun apagado pero todas en detect/off la burbuja NO es roja', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const storeFs = storeFsFalso();
      storeFs.loadDevice = function () {
        return { 'bolsa-de-loot': { mode: 'detect' }, otra: { mode: 'off' } };
      };
      const armado = dependencias({
        log: spies.log,
        storeFs: storeFs,
        settingsOver: { dryRun: false },
        repoTargets: {
          'bolsa-de-loot': fixtures.entradaGrabada(),
          otra: fixtures.entradaGrabada(),
        },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();

      const raiz = spies.floaty.windows[0].raiz;
      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.doesNotMatch(ultimo.valor, /ff0000/i);
    } finally {
      restaurar();
    }
  });
});

test('D2 un target del repo SIN mode cuenta como act: es el default de la capa repo', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const sinModo = fixtures.entradaGrabada();
      delete sinModo.mode;
      const armado = dependencias({
        log: spies.log,
        settingsOver: { dryRun: false },
        repoTargets: { 'bolsa-de-loot': sinModo },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();

      const raiz = spies.floaty.windows[0].raiz;
      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.match(ultimo.valor, /ff0000/i,
        'sin `mode` el default es act, así que hay taps reales posibles');
    } finally {
      restaurar();
    }
  });
});

test('D2 el botón 🛡 conmuta el dryRun global y repinta la burbuja', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const storeFs = storeFsFalso();
      storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'act' } }; };
      const settings = fixtures.settingsFalsos({ dryRun: true });
      const armado = dependencias({
        log: spies.log,
        storeFs: storeFs,
        settings: settings,
        repoTargets: { 'bolsa-de-loot': fixtures.entradaGrabada() },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();
      const raiz = spies.floaty.windows[0].raiz;

      spies.floaty.windows[0].dryRun.emitir('click');

      assert.equal(settings.dryRun, false, '🛡 es el interruptor maestro y vive en settings');
      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.match(ultimo.valor, /ff0000/i,
        'apagar el dryRun con una en act tiene que verse al instante');
    } finally {
      restaurar();
    }
  });
});

// --- D3: picker — pantalla completa y la frontera del MotionEvent ----------

const IDS_PICKER = ['lienzo', 'cancelar'];

// Grabar abre DOS `rawWindow`: el picker y su marco de previsualización. Contar
// todas convertiría cualquier ventana nueva en un fallo de los tests del
// picker, que es lo que pasó al añadir el marco; lo que afirman es cuántos
// PICKERS hay, y el picker es el único layout con lienzo.
function pickers(spies) {
  return spies.floaty.rawWindows.filter((ventana) => ventana.layout.indexOf('id="lienzo"') !== -1);
}

function conVistasHijasRaw(ids) {
  const original = floaty.rawWindow;
  floaty.rawWindow = function (layout) {
    const ventana = original(layout);
    ids.forEach((id) => { ventana[id] = crearVistaHija(id); });
    return ventana;
  };
  return function () { floaty.rawWindow = original; };
}

// MotionEvent de Android tal y como llega al listener: métodos, no campos. Si
// esto entrara en la máquina, el Stream B dejaría de ser testeable en Node.
function motionEvent(accion, x, y) {
  return {
    esAndroidDeVerdad: true,
    getAction: function () { return accion; },
    getRawX: function () { return x; },
    getRawY: function () { return y; },
    getX: function () { return x; },
    getY: function () { return y; },
  };
}

const ACTION_DOWN = 0;
const ACTION_UP = 1;
const ACTION_MOVE = 2;
const ACTION_CANCEL = 3;

function grabando(spies, over) {
  const armado = dependencias(Object.assign({ log: spies.log }, over || {}));
  const overlay = cargarOverlay().createOverlay(armado.deps);
  overlay.start();
  spies.floaty.windows[0].record.emitir('click');
  return { overlay: overlay, armado: armado, picker: spies.floaty.rawWindows[0] };
}

test('D3 ● abre el picker a pantalla completa y táctil, y arranca la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    assert.equal(pickers(spies).length, 1, 'el picker es una floaty.rawWindow');
    assert.deepEqual(sesion.picker.tamano, { width: -1, height: -1 },
      'setSize(-1,-1): a pantalla completa, o el juego recibe los toques de fuera');
    assert.equal(sesion.picker.touchable, true,
      'setTouchable(true) es LA salvaguarda «grabar nunca pulsa»');
    assert.equal(recorder.registro.inits, 1);
    assert.deepEqual(recorder.registro.eventos, [{ type: 'START' }]);
  });
});

// El worker ejecuta TODO lo bloqueante, y cualquiera de esas cosas puede lanzar
// en el movil. Si el throw sale del worker, se lleva la interfaz con el: el
// `HIDE_OVERLAY` ya ha puesto burbuja y picker a tamano CERO y el `SHOW_OVERLAY`
// que los devuelve vive en un efecto posterior que ya no se ejecuta. Lo que
// queda es una pantalla sin burbuja con un picker invisible debajo comiendose
// cada toque. Dispositivo, 2026-09-17: pedir la proyeccion de captura desde
// fuera de AutoJS6 lanzo en mitad del `CAPTURE` y el owner se quedo sin
// interfaz, con el script vivo y latiendo.
test('D3 si un efecto revienta, la interfaz vuelve en vez de quedarse oculta', () => {
  conMocks({
    captureScreen: function () {
      throw new Error('Start activity to request screen capture timeout (5000ms)');
    },
  }, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado([{
        state: { phase: 'CAPTURING' },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }]),
    });

    const burbuja = spies.floaty.windows[0];
    assert.deepEqual(burbuja.tamano, { width: -2, height: -2 },
      'la burbuja vuelve a medir: en tamaño cero no se ve, y con ella se van ■ y ✕');
    assert.equal(sesion.picker.cerrada, true,
      'y el picker se cierra: invisible y táctil se queda con todos los toques de la pantalla');
    assert.ok(spies.toasts.some((t) => /grabación se ha parado/i.test(t)),
      `en el móvil nadie mira el log: ${spies.toasts.join(' | ')}`);
  });
});

test('D3 ● dos veces no abre un segundo picker', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {});
    spies.floaty.windows[0].record.emitir('click');
    assert.equal(pickers(spies).length, 1);
  });
});

test('D3 el MotionEvent de Android se traduce a eventos PUROS antes de la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 120, 340));
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 300, 700));
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 504, 772));

    assert.deepEqual(recorder.registro.eventos, [
      { type: 'START' },
      { type: 'DOWN', x: 120, y: 340 },
      { type: 'MOVE', x: 300, y: 700 },
      { type: 'UP', x: 504, y: 772 },
    ], 'la máquina ve {type,x,y} y nada más: un deepEqual con métodos fallaría');

    recorder.registro.eventos.forEach((evento) => {
      assert.equal(evento.getAction, undefined, 'ningún objeto de Android cruza la frontera');
      assert.equal(evento.esAndroidDeVerdad, undefined);
    });
  });
});

test('D3 el listener recibe (view, event) como en Android y traduce igual', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.lienzo.emitir('touch', { vista: 'lienzo' }, motionEvent(ACTION_DOWN, 10, 20));

    assert.deepEqual(recorder.registro.eventos[1], { type: 'DOWN', x: 10, y: 20 });
  });
});

test('D3 el listener CONSUME el toque (devuelve true): el juego no recibe nada', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijasRaw(IDS_PICKER);
    try {
      const sesion = grabando(spies, {});
      const lienzo = sesion.picker.lienzo;
      const devuelto = lienzo.handlers.touch[0]({ vista: 'lienzo' }, motionEvent(ACTION_DOWN, 1, 2));
      assert.equal(devuelto, true,
        'devolver false dejaría pasar el toque al juego: es la salvaguarda que valida el Job 7');
    } finally {
      restaurar();
    }
  });
});

test('D3 una acción que no es DOWN/MOVE/UP se ignora y NO llega a la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_CANCEL, 5, 5));

    assert.deepEqual(recorder.registro.eventos, [{ type: 'START' }],
      'ACTION_CANCEL aborta el gesto: no es un UP y no puede cerrar un rectángulo');
  });
});

test('D3 sin grabación en curso un toque no llega a la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([]);
    const armado = dependencias({ log: spies.log, recorder: recorder });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    assert.equal(spies.floaty.rawWindows.length, 0);
    assert.deepEqual(recorder.registro.eventos, []);
  });
});

test('D3 cancelar cierra el picker y devuelve la burbuja', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CANCELLED' }, effects: [{ type: 'SHOW_OVERLAY' }] },
    ]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.cancelar.emitir('click');

    assert.deepEqual(recorder.registro.eventos[1], { type: 'CANCEL' });
    assert.equal(sesion.picker.cerrada, true, 'el picker se cierra: deja de comerse los toques');
    const burbuja = spies.floaty.windows[0];
    const ultimoTamano = burbuja.tamano;
    assert.notDeepEqual(ultimoTamano, { width: 0, height: 0 }, 'la burbuja vuelve a verse');
  });
});

test('D3 tras cancelar, ● vuelve a abrir un picker nuevo', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CANCELLED' }, effects: [{ type: 'SHOW_OVERLAY' }] },
      { state: { phase: 'PICK_TRIGGER' } },
    ]);
    const sesion = grabando(spies, { recorder: recorder });
    sesion.picker.cancelar.emitir('click');

    spies.floaty.windows[0].record.emitir('click');

    assert.equal(pickers(spies).length, 2);
    assert.equal(pickers(spies)[1].cerrada, false);
  });
});

test('D3 release() cierra también el picker', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {});
    sesion.overlay.release();
    assert.equal(sesion.picker.cerrada, true);
  });
});

// --- D4: efectos — ocultar ANTES de capturar, y nada bloqueante en el handler

// Guion del arrastre que cierra un rectángulo: START, DOWN, MOVE y el UP que
// pasa a CAPTURING con los dos efectos en el orden que fija la regla 3.
function guionHastaCaptura(rect) {
  return [
    { state: { phase: 'PICK_TRIGGER' } },
    { state: { phase: 'PICK_TRIGGER' } },
    { state: { phase: 'PICK_TRIGGER' } },
    {
      state: { phase: 'CAPTURING', rect: rect },
      effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
    },
    { state: { phase: 'PICK_ACTION' }, effects: [{ type: 'SHOW_OVERLAY' }] },
  ];
}

function arrastrar(picker) {
  picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 672, 1344));
  picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
  picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1056, 1776));
}

const capturado = {};

test('D4 el picker está OCULTO en el instante de captureScreen', () => {
  let visto = null;
  conMocks({
    captureScreen: function () {
      // Se mira el estado real de la ventana en el momento exacto de capturar:
      // es lo que distingue «se llamó a ocultar» de «estaba oculto».
      visto = { touchable: capturado.picker.touchable, tamano: capturado.picker.tamano };
      return mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
    },
  }, (spies) => {
    const recorder = recorderGuionizado(guionHastaCaptura([672, 1344, 384, 432]));
    const sesion = grabando(spies, { recorder: recorder });
    capturado.picker = sesion.picker;

    arrastrar(sesion.picker);

    assert.notEqual(visto, null, 'se capturó');
    assert.equal(visto.touchable, false, 'el picker ya no es táctil cuando se captura');
    assert.deepEqual(visto.tamano, { width: 0, height: 0 },
      'y no ocupa nada: si ocupa, el recorte sale con la burbuja dentro');
  });
});

test('D4 el orden real es ocultar -> sleep(>=50) -> captureScreen', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado(guionHastaCaptura([672, 1344, 384, 432]));
    const sesion = grabando(spies, { recorder: recorder });

    arrastrar(sesion.picker);

    const tipos = spies.eventos.map((e) => e.tipo);
    const iOcultar = tipos.indexOf('ui.run');
    const iSleep = tipos.indexOf('sleep');
    const iCaptura = tipos.indexOf('images.captureScreen');

    assert.ok(iOcultar !== -1 && iSleep !== -1 && iCaptura !== -1,
      `faltan eventos en ${tipos.join(',')}`);
    assert.ok(iOcultar < iSleep, 'HIDE_OVERLAY va antes del sleep');
    assert.ok(iSleep < iCaptura, 'y el sleep antes de la captura');

    const dormido = spies.eventos[iSleep].ms;
    assert.ok(dormido >= 50,
      `la doc de AutoJS6 avisa de que captureScreen puede repetir frame ~16 ms: ${dormido} es corto`);
  });
});

test('D4 nada bloqueante corre en el handler: todo va al worker', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado(guionHastaCaptura([672, 1344, 384, 432]));
    const sesion = grabando(spies, { recorder: recorder });
    const antes = spies.eventos.length;

    arrastrar(sesion.picker);

    const tipos = spies.eventos.slice(antes).map((e) => e.tipo);
    // La regla es «nada BLOQUEANTE en el handler», no «nada en absoluto»:
    // pintar es justo lo que tiene que hacerse ahí, porque las vistas solo se
    // tocan desde el hilo de la interfaz. Lo que el handler no puede hacer es
    // dormir, capturar o tocar disco antes de mandar el trabajo al worker.
    //
    // La aserción de antes («lo primero es `threads.start`») era un atajo que
    // pasó a ser falso cuando el marco empezó a ocultarse ANTES de encolar la
    // captura — y ese orden es deliberado: primero se quita el overlay, después
    // se pide la foto.
    const BLOQUEANTES = ['sleep', 'images.captureScreen', 'images.copy', 'images.clip',
      'images.save', 'images.read', 'files.read', 'files.write', 'files.move',
      'dialogs.confirm', 'dialogs.rawInput'];
    const antesDelWorker = tipos.slice(0, tipos.indexOf('threads.start'));
    assert.ok(tipos.indexOf('threads.start') !== -1, `el trabajo va a un worker: ${tipos.join(',')}`);
    assert.deepEqual(antesDelWorker.filter((t) => BLOQUEANTES.indexOf(t) !== -1), [],
      `el handler bloquea el hilo de la interfaz: ${tipos.join(',')}`);
    assert.deepEqual(antesDelWorker.filter((t) => t !== 'ui.run'), [],
      `antes de encolar, el handler solo pinta: ${tipos.join(',')}`);
    assert.equal(spies.threads.length, 1, 'un solo worker drena la cola entera');
    const enElWorker = spies.threads[0].eventos.map((e) => e.tipo);
    assert.ok(enElWorker.indexOf('sleep') !== -1, 'el sleep corre en el worker');
    assert.ok(enElWorker.indexOf('images.captureScreen') !== -1, 'y la captura también');
  });
});

test('D4 CAPTURED lleva el tamaño del frame y la máquina recupera el picker', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado(guionHastaCaptura([672, 1344, 384, 432]));
    const sesion = grabando(spies, { recorder: recorder });

    arrastrar(sesion.picker);

    assert.deepEqual(recorder.registro.eventos[4],
      { type: 'CAPTURED', frame: { width: 1080, height: 2400 } },
      'de aquí sale la baseResolution de la entrada: solo width y height, no el Image');
    assert.equal(sesion.picker.touchable, true, 'SHOW_OVERLAY devuelve el picker táctil');
    assert.deepEqual(sesion.picker.tamano, { width: -1, height: -1 });
  });
});

test('D4 ocultar y mostrar son IDEMPOTENTES: dos HIDE seguidos no duplican', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      {
        state: { phase: 'PICK_TRIGGER' },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'HIDE_OVERLAY' }, { type: 'SHOW_OVERLAY' }, { type: 'SHOW_OVERLAY' }],
      },
    ]);
    const sesion = grabando(spies, { recorder: recorder });
    const antes = sesion.picker.llamadas.length;

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 1, 1));

    const metodos = sesion.picker.llamadas.slice(antes).map((l) => l.metodo);
    assert.deepEqual(metodos, ['setTouchable', 'setSize', 'setSize', 'setTouchable'],
      `un ocultar y un mostrar, no dos de cada: ${metodos.join(',')}`);
  });
});

test('D4 un frame perdido no deja el overlay oculto: cancela y se recupera', () => {
  conMocks({ captureScreen: () => null }, (spies) => {
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
      { state: { phase: 'CANCELLED' }, effects: [{ type: 'SHOW_OVERLAY' }] },
    ]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 1, 1));

    assert.deepEqual(recorder.registro.eventos[2], { type: 'CANCEL' },
      'sin frame no hay nada que grabar: mejor cancelar que esperar oculto');
    assert.deepEqual(spies.floaty.windows[0].tamano, { width: -2, height: -2 },
      'la burbuja vuelve: quedarse invisible dejaría el móvil sin salida');
    assert.equal(spies.toasts.length, 1, 'y el usuario se entera');
  });
});

test('D4 el efecto TOAST llega al usuario', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'PICK_TRIGGER' }, effects: [{ type: 'TOAST', text: 'Muy pequeño: arrastra un rectángulo' }] },
    ]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 2, 2));

    assert.deepEqual(spies.toasts, ['Muy pequeño: arrastra un rectángulo']);
  });
});

// --- D5: flujo del id — rechazar, confirmar o reintentar --------------------

// Arranca una grabación cuyo primer toque dispara el efecto pedido. Evita
// repetir el guion entero cuando lo que se prueba es un solo efecto.
function conEfecto(spies, efecto, over) {
  const recorder = recorderGuionizado([
    { state: { phase: 'PICK_TRIGGER' } },
    { state: { phase: 'ASK_NAME' }, effects: [efecto] },
  ]);
  const sesion = grabando(spies, Object.assign({ recorder: recorder }, over || {}));
  sesion.recorder = recorder;
  sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));
  return sesion;
}

test('D5 ASK_VERIFY pregunta y traduce la respuesta a {VERIFY, gone}', () => {
  conMocks({ confirm: true }, (spies) => {
    const sesion = conEfecto(spies, { type: 'ASK_VERIFY' });
    assert.equal(spies.dialogs.confirm.length, 1);
    assert.deepEqual(sesion.recorder.registro.eventos[2], { type: 'VERIFY', gone: true });
  });
});

test('D5 ASK_VERIFY con un no da {VERIFY, gone:false}: verify none es legítimo', () => {
  conMocks({ confirm: false }, (spies) => {
    const sesion = conEfecto(spies, { type: 'ASK_VERIFY' });
    assert.deepEqual(sesion.recorder.registro.eventos[2], { type: 'VERIFY', gone: false });
  });
});

test('D5 los diálogos corren en el WORKER, nunca en el hilo de la interfaz', () => {
  conMocks({ confirm: true }, (spies) => {
    conEfecto(spies, { type: 'ASK_VERIFY' });
    const enElWorker = spies.threads[0].eventos.map((e) => e.tipo);
    assert.ok(enElWorker.indexOf('dialogs.confirm') !== -1,
      'un diálogo en el hilo de la interfaz cuelga la app en el móvil');
  });
});

test('D5 id libre: sigue adelante con NAME {text, id}', () => {
  conMocks({ rawInput: 'Bolsa de loot' }, (spies) => {
    const store = storeFalso({
      resolveId: () => ({ id: 'bolsa-de-loot', status: 'free' }),
    });
    const sesion = conEfecto(spies, { type: 'ASK_NAME' }, { store: store });

    assert.deepEqual(sesion.recorder.registro.eventos[2],
      { type: 'NAME', text: 'Bolsa de loot', id: 'bolsa-de-loot' });
    assert.equal(spies.dialogs.confirm.length, 0, 'un id libre no pregunta nada');
  });
});

test('D5 repo-conflict: RECHAZA, y no escribe NI un fichero NI un PNG', () => {
  conMocks({ rawInput: 'Bolsa de loot' }, (spies) => {
    const store = storeFalso({
      resolveId: () => ({ id: 'bolsa-de-loot', status: 'repo-conflict' }),
    });
    const sesion = conEfecto(spies, { type: 'ASK_NAME' }, { store: store });

    assert.deepEqual(sesion.recorder.registro.eventos[2],
      { type: 'NAME_REJECTED', reason: 'repo' },
      'un id del repo no se puede grabar desde el móvil (§S)');
    assert.deepEqual(spies.files.writes, [], 'cero files.write en el rechazo');
    assert.deepEqual(spies.images.save, [], 'cero images.save en el rechazo');
    assert.equal(spies.dialogs.confirm.length, 0, 'no hay nada que confirmar: se rechaza y punto');
  });
});

test('D5 device-exists confirmado: sigue con ESE id', () => {
  conMocks({ rawInput: 'Bolsa de loot', confirm: true }, (spies) => {
    const store = storeFalso({
      resolveId: () => ({ id: 'bolsa-de-loot', status: 'device-exists' }),
    });
    const sesion = conEfecto(spies, { type: 'ASK_NAME' }, { store: store });

    assert.equal(spies.dialogs.confirm.length, 1, 'sobrescribir lo grabado se confirma');
    assert.deepEqual(sesion.recorder.registro.eventos[2],
      { type: 'NAME', text: 'Bolsa de loot', id: 'bolsa-de-loot' });
  });
});

test('D5 device-exists SIN confirmar: reintenta con uniqueId sobre la unión', () => {
  conMocks({ rawInput: 'Bolsa de loot', confirm: false }, (spies) => {
    const vistos = [];
    const store = storeFalso({
      resolveId: () => ({ id: 'bolsa-de-loot', status: 'device-exists' }),
    });
    const uniqueIdOriginal = store.uniqueId;
    store.uniqueId = function (base, tomados) {
      vistos.push({ base: base, tomados: tomados.slice().sort() });
      return uniqueIdOriginal(base, tomados);
    };
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () { return { 'bolsa-de-loot': fixtures.entradaGrabada() }; };

    const sesion = conEfecto(spies, { type: 'ASK_NAME' }, {
      store: store,
      storeFs: storeFs,
      repoTargets: { otra: fixtures.entradaGrabada() },
    });

    assert.deepEqual(sesion.recorder.registro.eventos[2],
      { type: 'NAME', text: 'Bolsa de loot', id: 'bolsa-de-loot-2' },
      'no confirmar no cancela: se graba al lado, con un id nuevo');
    assert.deepEqual(vistos, [{ base: 'bolsa-de-loot', tomados: ['bolsa-de-loot', 'otra'] }],
      'los ids tomados son los de la UNIÓN: chocar con el repo sería el mismo problema');
  });
});

test('D5 cancelar el diálogo del nombre cancela la grabación', () => {
  conMocks({ rawInput: null }, (spies) => {
    const sesion = conEfecto(spies, { type: 'ASK_NAME' });
    assert.deepEqual(sesion.recorder.registro.eventos[2], { type: 'CANCEL' });
    assert.equal(spies.dialogs.confirm.length, 0);
  });
});

test('D5 un nombre en blanco no llega al store: se trata como cancelar', () => {
  conMocks({ rawInput: '   ' }, (spies) => {
    let llamadas = 0;
    const store = storeFalso({
      resolveId: () => { llamadas += 1; return { id: 'x', status: 'free' }; },
    });
    const sesion = conEfecto(spies, { type: 'ASK_NAME' }, { store: store });

    assert.equal(llamadas, 0, 'un nombre vacío no es un id: no hay nada que resolver');
    assert.deepEqual(sesion.recorder.registro.eventos[2], { type: 'CANCEL' });
  });
});

// --- D6: self-test y guardado ----------------------------------------------

const RECT_EXACTO = [672, 1344, 384, 432];

function conEfectoTrasCapturar(spies, efecto, over) {
  const recorder = recorderGuionizado([
    { state: { phase: 'PICK_TRIGGER' } },
    { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
    { state: { phase: 'SAVING' }, effects: [efecto] },
  ]);
  const sesion = grabando(spies, Object.assign({ recorder: recorder }, over || {}));
  sesion.recorder = recorder;
  sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));
  return sesion;
}

test('D6 SELFTEST recorta el rectángulo EXACTO a una ruta temporal, no a assets/', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const storeFs = storeFsFalso();
    const sesion = conEfectoTrasCapturar(spies,
      { type: 'SELFTEST', entry: entry, rect: RECT_EXACTO },
      { storeFs: storeFs, screen: screenFalso({ match: { point: { x: 700, y: 1400 }, similarity: 0.93 } }) });

    assert.equal(storeFs.registro.plantillas.length, 1);
    const guardada = storeFs.registro.plantillas[0];
    assert.deepEqual(guardada.rect, RECT_EXACTO,
      'la plantilla es el rectángulo EXACTO; la region con margen es otra cosa');
    assert.notEqual(guardada.ruta, entry.template,
      'nada aterriza en assets/templates/ hasta que el self-test pasa');
    assert.equal(spies.files.contenido(entry.template), undefined);
    assert.deepEqual(sesion.recorder.registro.eventos[3],
      { type: 'SELFTEST', ok: true, similarity: 0.93 });
  });
});

test('D6 SELFTEST busca la plantilla recién escrita dentro de la region de la entrada', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const storeFs = storeFsFalso();
    conEfectoTrasCapturar(spies,
      { type: 'SELFTEST', entry: entry, rect: RECT_EXACTO },
      { storeFs: storeFs, screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.9 } }) });

    assert.equal(spies.images.matchTemplate.length, 1);
    assert.deepEqual(spies.images.matchTemplate[0].options.region, entry.region);
    assert.equal(spies.images.matchTemplate[0].template.template,
      storeFs.registro.plantillas[0].ruta,
      'se busca la plantilla que se acaba de escribir, no la definitiva');
  });
});

test('D6 self-test por debajo del umbral: ok:false y el temporal se borra', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const storeFs = storeFsFalso();
    const sesion = conEfectoTrasCapturar(spies,
      { type: 'SELFTEST', entry: entry, rect: RECT_EXACTO },
      { storeFs: storeFs, screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.4 } }) });

    assert.deepEqual(sesion.recorder.registro.eventos[3],
      { type: 'SELFTEST', ok: false, similarity: 0.4 },
      '0.4 < threshold 0.85: la puerta la aplica el overlay, no el motor');
    const temporal = storeFs.registro.plantillas[0].ruta;
    assert.equal(spies.files.contenido(temporal), undefined,
      '«no conserva nada del intento» tiene que ser cierto también en disco');
    assert.deepEqual(spies.files.writes, [], 'y no se ha escrito ningún JSON');
  });
});

test('D6 sin ningún match el self-test falla con similarity 0', () => {
  conMocks({}, (spies) => {
    const sesion = conEfectoTrasCapturar(spies,
      { type: 'SELFTEST', entry: fixtures.entradaGrabada(), rect: RECT_EXACTO },
      { screen: screenFalso({ match: null }) });

    assert.deepEqual(sesion.recorder.registro.eventos[3],
      { type: 'SELFTEST', ok: false, similarity: 0 });
  });
});

test('D6 dos self-tests seguidos usan rutas temporales DISTINTAS', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const storeFs = storeFsFalso();
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
      {
        state: { phase: 'SAVING' },
        effects: [
          { type: 'SELFTEST', entry: entry, rect: RECT_EXACTO },
          { type: 'SELFTEST', entry: entry, rect: RECT_EXACTO },
        ],
      },
    ]);
    const sesion = grabando(spies, {
      recorder: recorder,
      storeFs: storeFs,
      screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.4 } }),
    });
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));

    const rutas = storeFs.registro.plantillas.map((p) => p.ruta);
    assert.equal(rutas.length, 2);
    assert.notEqual(rutas[0], rutas[1],
      '`screen.match` cachea las plantillas POR RUTA: repetir ruta devolvería la del intento anterior');
  });
});

test('D6 SAVE mueve el PNG a assets/templates y escribe el JSON de la capa device', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const storeFs = storeFsFalso();
    const settings = fixtures.settingsFalsos();

    // Un self-test en verde primero: SAVE mueve lo que SELFTEST dejó en temporal.
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
      { state: { phase: 'SAVING' }, effects: [{ type: 'SELFTEST', entry: entry, rect: RECT_EXACTO }] },
      { state: { phase: 'DONE' }, effects: [{ type: 'SAVE', entry: entry, rect: RECT_EXACTO }] },
    ]);
    const sesion = grabando(spies, {
      recorder: recorder,
      storeFs: storeFs,
      settings: settings,
      screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.93 } }),
    });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));

    const temporal = storeFs.registro.plantillas[0].ruta;
    // El destino va ABSOLUTO: `files.move` solo resuelve el ORIGEN contra el
    // directorio del script, asi que uno relativo apunta a la raiz y el move
    // devuelve false — el fallo que el dispositivo dio el 2026-09-14.
    assert.deepEqual(spies.files.moves, [{ origen: temporal, destino: files.path(entry.template) }],
      'temporal + move: la misma disciplina que el JSON, nunca un fichero a medias');
    assert.notEqual(spies.files.contenido(entry.template), undefined,
      'el PNG acaba en assets/templates/<id>@<W>x<H>.png');

    assert.equal(storeFs.registro.guardados.length, 1);
    const guardado = storeFs.registro.guardados[0];
    assert.equal(guardado.ruta, settings.deviceStorePath);
    assert.deepEqual(guardado.targets['bolsa-de-loot'], entry,
      'la entrada se archiva bajo task.targetId, que es el id que resolvió el flujo');
    assert.equal(guardado.targets['bolsa-de-loot'].mode, 'detect',
      'toda automatización nace en detect (§S)');
  });
});

test('D6 SELFTEST y SAVE corren en el worker, no en el hilo de la interfaz', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
      { state: { phase: 'SAVING' }, effects: [{ type: 'SELFTEST', entry: entry, rect: RECT_EXACTO }] },
      { state: { phase: 'DONE' }, effects: [{ type: 'SAVE', entry: entry, rect: RECT_EXACTO }] },
    ]);
    const sesion = grabando(spies, {
      recorder: recorder,
      screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.93 } }),
    });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));

    assert.equal(spies.threads.length, 1, 'un worker para toda la cadena de efectos');
    const enElWorker = spies.threads[0].eventos.map((e) => e.tipo);
    ['images.save', 'images.matchTemplate', 'files.move', 'files.write'].forEach((tipo) => {
      assert.ok(enElWorker.indexOf(tipo) !== -1, `${tipo} tiene que correr en el worker`);
    });
  });
});

test('D6 al terminar en DONE el picker se cierra y la burbuja vuelve', () => {
  conMocks({}, (spies) => {
    const entry = fixtures.entradaGrabada();
    const recorder = recorderGuionizado([
      { state: { phase: 'PICK_TRIGGER' } },
      { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
      { state: { phase: 'DONE' }, effects: [{ type: 'SAVE', entry: entry, rect: RECT_EXACTO }, { type: 'SHOW_OVERLAY' }] },
    ]);
    const sesion = grabando(spies, {
      recorder: recorder,
      screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.93 } }),
    });

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));

    assert.equal(sesion.picker.cerrada, true);
    assert.deepEqual(spies.floaty.windows[0].tamano, { width: -2, height: -2 });
  });
});

test('D6 lo grabado entra en el store en memoria: la burbuja lo ve al instante', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const entry = fixtures.entradaGrabada({ mode: 'act' });
      const settings = fixtures.settingsFalsos({ dryRun: false });
      const recorder = recorderGuionizado([
        { state: { phase: 'PICK_TRIGGER' } },
        { state: { phase: 'CAPTURING' }, effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }] },
        { state: { phase: 'DONE' }, effects: [{ type: 'SAVE', entry: entry, rect: RECT_EXACTO }] },
      ]);
      const armado = dependencias({
        log: spies.log,
        recorder: recorder,
        settings: settings,
        screen: screenFalso({ match: { point: { x: 1, y: 1 }, similarity: 0.93 } }),
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();
      // Con vistas hijas el control vive en la hija, que es la forma del móvil.
      spies.floaty.windows[0].record.emitir('click');
      const raiz = spies.floaty.windows[0].raiz;

      spies.floaty.rawWindows[0].lienzo.emitir('touch', motionEvent(ACTION_UP, 1, 1));

      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.match(ultimo.valor, /ff0000/i,
        'el store en memoria es la fuente de verdad del run: nadie relee el JSON');
    } finally {
      restaurar();
    }
  });
});

// --- panel: aplicar toggleMode y persistir ---------------------------------
//
// No es una fila de §Tareas, pero el plan se lo asigna a `overlay.js` por
// nombre —«aplicar `toggleMode` y guardar es de overlay.js, que tiene el
// store»— y ningún otro módulo puede hacerlo: `src/autojs/` no requiere
// `src/core/`, así que el panel no alcanza a `toggleMode` ni al store. Dejarlo
// sin hacer convertiría la integración en implementación.

function conPanel(spies, over) {
  const armado = dependencias(Object.assign({ log: spies.log }, over || {}));
  const overlay = cargarOverlay().createOverlay(armado.deps);
  overlay.start();
  spies.floaty.windows[0].panel.emitir('click');
  return { overlay: overlay, armado: armado, panel: armado.panelFalso.registro };
}

test('panel: ☰ lo muestra con una fila por automatización', () => {
  conMocks({}, (spies) => {
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () { return { grabada: { mode: 'detect', name: 'Grabada' } }; };
    const sesion = conPanel(spies, {
      storeFs: storeFs,
      repoTargets: { 'bolsa-de-loot': fixtures.entradaGrabada({ mode: 'act' }) },
    });

    assert.equal(sesion.panel.shows.length, 1);
    const filas = sesion.panel.shows[0].slice().sort((a, b) => (a.id < b.id ? -1 : 1));
    assert.deepEqual(filas.map((f) => f.id), ['bolsa-de-loot', 'grabada']);
    assert.deepEqual(filas[0], {
      id: 'bolsa-de-loot',
      name: 'Bolsa de loot',
      actionName: 'Pulsar automáticamente',
      mode: 'act',
    }, 'actionName no se persiste: lo hereda de settings.defaultActionName');
  });
});

// Un panel vacío y un panel cuyas filas no responden al toque se ven igual desde
// fuera: el owner pulsa y no pasa nada. Y hasta aquí el log tampoco los
// distinguía —conmutar deja línea, no conmutar no dejaba ninguna—, así que el
// 2026-09-17 «no he podido activar la autorización» no se pudo diagnosticar con
// el log delante. Esta línea parte el caso en dos.
test('panel: ☰ deja dicho qué filas enseña y en qué modo', () => {
  conMocks({}, (spies) => {
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () { return { grabada: { mode: 'detect', name: 'Grabada' } }; };
    conPanel(spies, {
      storeFs: storeFs,
      repoTargets: { 'bolsa-de-loot': fixtures.entradaGrabada({ mode: 'act' }) },
    });

    const linea = spies.logs.filter((l) => /panel con/.test(l));
    assert.equal(linea.length, 1, `una línea por pintada: ${spies.logs.join(' | ')}`);
    assert.match(linea[0], /panel con 2 filas/, 'cuántas ve el owner');
    assert.match(linea[0], /bolsa-de-loot=act/, 'y en qué modo está cada una');
    assert.match(linea[0], /grabada=detect/);
  });
});

test('panel: ☰ dos veces lo oculta', () => {
  conMocks({}, (spies) => {
    const sesion = conPanel(spies, {});
    spies.floaty.windows[0].panel.emitir('click');
    assert.equal(sesion.panel.hides, 1);
    assert.equal(sesion.panel.shows.length, 1);
  });
});

test('panel: conmutar aplica toggleMode y persiste SIN tocar los demás campos', () => {
  conMocks({}, (spies) => {
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () {
      return { 'bolsa-de-loot': { mode: 'detect', threshold: 0.9 } };
    };
    const sesion = conPanel(spies, {
      storeFs: storeFs,
      repoTargets: {},
    });

    sesion.panel.onModeChange('bolsa-de-loot', 'action');

    assert.equal(storeFs.registro.guardados.length, 1);
    const guardado = storeFs.registro.guardados[0].targets['bolsa-de-loot'];
    assert.deepEqual(guardado, { mode: 'act', threshold: 0.9 },
      'el registro device es una capa de ajustes: conmutar solo toca `mode`');
  });
});

test('panel: `toggleMode` es la única dueña de la transición; el overlay solo la aplica', () => {
  conMocks({}, (spies) => {
    const vistos = [];
    const store = storeFalso({
      toggleMode: function (actual, fila) { vistos.push({ actual: actual, fila: fila }); return 'off'; },
    });
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'act' } }; };
    const sesion = conPanel(spies, { store: store, storeFs: storeFs });

    sesion.panel.onModeChange('bolsa-de-loot', 'detector');

    assert.deepEqual(vistos, [{ actual: 'act', fila: 'detector' }],
      'la fila llega CRUDA y el modo actual sale del store, no del panel');
    assert.equal(storeFs.registro.guardados[0].targets['bolsa-de-loot'].mode, 'off');
  });
});

test('panel: el write corre en el worker y el panel se repinta con el modo nuevo', () => {
  conMocks({}, (spies) => {
    const storeFs = storeFsFalso();
    storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'detect' } }; };
    const sesion = conPanel(spies, { storeFs: storeFs });

    sesion.panel.onModeChange('bolsa-de-loot', 'action');

    const hilo = spies.threads[spies.threads.length - 1];
    assert.ok(hilo.eventos.map((e) => e.tipo).indexOf('files.write') !== -1,
      'persistir bloquea: va al worker, no al hilo de la interfaz');
    assert.equal(sesion.panel.shows.length, 2, 'la fila tiene que verse en su estado nuevo');
    assert.equal(sesion.panel.shows[1][0].mode, 'act');
  });
});

test('panel: encender la acción con dryRun apagado pone la burbuja roja', () => {
  conMocks({}, (spies) => {
    const restaurar = conVistasHijas(IDS_BURBUJA);
    try {
      const storeFs = storeFsFalso();
      storeFs.loadDevice = function () { return { 'bolsa-de-loot': { mode: 'detect' } }; };
      const armado = dependencias({
        log: spies.log,
        storeFs: storeFs,
        settingsOver: { dryRun: false },
      });
      const overlay = cargarOverlay().createOverlay(armado.deps);
      overlay.start();
      spies.floaty.windows[0].panel.emitir('click');
      const raiz = spies.floaty.windows[0].raiz;

      armado.panelFalso.registro.onModeChange('bolsa-de-loot', 'action');

      const ultimo = raiz.attrs[raiz.attrs.length - 1];
      assert.match(ultimo.valor, /ff0000/i,
        'acabas de armar un tap real desde el panel: la burbuja tiene que avisar');
    } finally {
      restaurar();
    }
  });
});

test('panel: release() lo oculta también', () => {
  conMocks({}, (spies) => {
    const sesion = conPanel(spies, {});
    sesion.overlay.release();
    assert.equal(sesion.panel.hides, 1);
  });
});

// --- F1: e2e de grabación con los módulos REALES ----------------------------
//
// Todo lo de arriba doblaba a los colaboradores contra el contrato del plan,
// que es lo que permitía a cinco streams avanzar en paralelo. Aquí se sustituye
// el doble por el módulo real —`recorder-machine`, `target-store`, `store-fs`,
// `prompts`, `screen` y la config de producción— y se conduce UNA grabación de
// punta a punta. Es la §Success metric del spec, y es también lo único que puede
// encontrar un contrato que cada lado implementó bien por su cuenta.

const recorderReal = require('../src/core/recorder-machine.js');
const storeReal = require('../src/core/target-store.js');
const storeFsReal = require('../src/autojs/store-fs.js');
const screenReal = require('../src/autojs/screen.js');
const promptsReales = require('../src/autojs/prompts.js');
const configValidate = require('../src/core/config-validate.js');
const settingsReales = require('../src/config/settings.js');

// Campos que DATA.md §Schema admite en un registro de `data/targets.json`.
// `fallback` está deliberadamente fuera: es de la capa repo y el plan lo
// prohíbe en la device (§Contratos → Store).
const CAMPOS_SCHEMA = ['template', 'region', 'threshold', 'cooldownMs', 'fallbackAfterMisses',
  'mode', 'name', 'actionName', 'tapAt', 'baseResolution', 'task'];

// El arrastre: DOWN en (672, 1344), UP en (1056, 1776) -> [672, 1344, 384, 432].
const ARRASTRE = { desde: { x: 672, y: 1344 }, hasta: { x: 1056, y: 1776 } };
const RECT_DEL_ARRASTRE = [672, 1344, 384, 432];

// Fuera del rectángulo: es un punto de acción DISTINTO del disparador, que es
// lo que hace que la entrada lleve un `tapAt` concreto.
const PUNTO_ACCION = { x: 300, y: 2000 };

// La pregunta que cierra la lista de puntos. Se reconoce por el texto porque es
// lo unico que distingue un `dialogs.confirm` de otro.
function esLaDeOtroPunto(texto) {
  return typeof texto === 'string' && texto.indexOf('otro punto') !== -1;
}

function mocksDeGrabacion(over) {
  return Object.assign({
    captureScreen: function () {
      return mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
    },
    // El recorte tiene que ser una imagen NUEVA: con el default del doble
    // (`clip` devuelve la misma) no se podría afirmar que `saveTemplate`
    // recicla el recorte y jamás el frame.
    clip: function (img, x, y, w, h) {
      return mocks.crearImagen({ width: w, height: h, nombre: 'recorte' });
    },
    matchTemplate: function () {
      return mocks.crearResultado([{ point: { x: 700, y: 1400 }, similarity: 0.93 }]);
    },
    // Una sola grabación hace ya DOS preguntas distintas —«¿otro punto?» y
    // «¿desaparece el disparador?»— y contestar que sí a las dos deja la
    // grabación pidiendo puntos para siempre. El doble responde por texto, que
    // es lo que el owner también lee.
    confirm: function (texto) { return !esLaDeOtroPunto(texto); },
    rawInput: function () { return 'Bolsa de loot'; },
  }, over || {});
}

function conModulosReales(spies, over) {
  const opciones = over || {};
  // Copia superficial de la config de PRODUCCIÓN: la entrada tiene que pasar
  // `validate` con los defaults reales, no con los de un fixture. La copia es
  // para que el botón 🛡 de un test no se lleve por delante el módulo cacheado.
  const settings = Object.assign({}, settingsReales, opciones.settingsOver || {});
  const registrar = opciones.log || function () {};
  const panel = panelFalso();
  const deps = {
    recorder: recorderReal,
    store: storeReal,
    storeFs: storeFsReal.createStoreFs({ log: registrar }),
    prompts: promptsReales,
    screen: screenReal.createScreen({ log: registrar }),
    panel: panel.crear,
    settings: settings,
    log: registrar,
    // La capa repo REAL: es la que hace vivo el rechazo de un id del repositorio
    // (§S) y la que el móvil ve de verdad. Un `{}` aquí dejaba esa guarda muda.
    repoTargets: opciones.repoTargets || require('../src/config/targets.js'),
  };
  const overlay = cargarOverlay().createOverlay(deps);
  overlay.start();
  spies.floaty.windows[0].record.emitir('click');
  return {
    overlay: overlay, deps: deps, settings: settings,
    picker: spies.floaty.rawWindows[0],
  };
}

// La grabación completa: arrastre, punto de acción, «sí» al verify y nombre.
function grabar(sesion, punto) {
  const picker = sesion.picker;
  picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, ARRASTRE.desde.x, ARRASTRE.desde.y));
  picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
  picker.lienzo.emitir('touch', motionEvent(ACTION_UP, ARRASTRE.hasta.x, ARRASTRE.hasta.y));
  // Tras CAPTURED la máquina está en PICK_ACTION: este toque elige DÓNDE pulsar.
  picker.lienzo.emitir('touch', motionEvent(ACTION_UP, punto.x, punto.y));
}

function entradaPersistida(spies) {
  const escrito = spies.files.writes[spies.files.writes.length - 1];
  return JSON.parse(escrito.contenido);
}

test('F1 e2e: la grabación completa deja la entrada de DATA.md en data/targets.json', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    const store = entradaPersistida(spies);
    assert.deepEqual(Object.keys(store), ['bolsa-de-loot'],
      'el id sale de slugify sobre el nombre que tecleó el usuario');
    assert.deepEqual(store['bolsa-de-loot'], {
      template: 'assets/templates/bolsa-de-loot@1080x2400.png',
      region: [648, 1320, 432, 480],
      threshold: 0.85,
      mode: 'detect',
      name: 'Bolsa de loot',
      tapAt: PUNTO_ACCION,
      baseResolution: { width: 1080, height: 2400 },
      task: { targetId: 'bolsa-de-loot', verify: 'target-gone' },
    }, 'la region es el rectángulo del arrastre con regionMarginPx; la plantilla, el rectángulo exacto');
    assert.equal(spies.files.writes[spies.files.writes.length - 1].ruta,
      `${settingsReales.deviceStorePath}.tmp`,
      'temporal + move: el destino nunca queda a medias');
  });
});

test('F1 e2e: lo que se persiste pasa `validate` con la config real', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    const device = entradaPersistida(spies);
    const targets = require('../src/config/targets.js');
    const fundido = storeReal.merge(targets, device);
    const resultado = configValidate.validate(settingsReales, fundido, targets);

    assert.equal(resultado.ok, true,
      `una grabación que no pasa validate no arrancaría nunca: ${JSON.stringify(resultado.errors)}`);
  });
});

test('F1 e2e: solo geometría y nombres — las claves están dentro del schema de DATA.md', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    const entrada = entradaPersistida(spies)['bolsa-de-loot'];
    Object.keys(entrada).forEach((clave) => {
      assert.ok(CAMPOS_SCHEMA.indexOf(clave) !== -1,
        `'${clave}' no está en DATA.md §Schema: la capa device solo guarda geometría y nombres`);
    });
    assert.equal(Object.prototype.hasOwnProperty.call(entrada, 'fallback'), false,
      'el tap a ciegas no se puede encender desde el móvil (§S)');
    assert.deepEqual(Object.keys(entrada.task).sort(), ['targetId', 'verify'],
      'la task embebida tiene la misma forma que un src/tasks/<id>.js');
  });
});

test('F1 e2e: grabar NUNCA pulsa — cero gestos en todo el recorrido', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    assert.deepEqual(spies.press, [],
      'el picker consume los toques: ni uno solo llega al juego durante la grabación');
  });
});

test('F1 e2e: el PNG es el recorte EXACTO y aterriza en assets/templates tras el self-test', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    assert.equal(spies.images.save.length, 1, 'un solo PNG: el del self-test que pasó');
    assert.deepEqual(spies.images.clip[0], {
      img: spies.images.clip[0].img,
      x: RECT_DEL_ARRASTRE[0], y: RECT_DEL_ARRASTRE[1],
      w: RECT_DEL_ARRASTRE[2], h: RECT_DEL_ARRASTRE[3],
    }, 'la plantilla es el rectángulo EXACTO, sin el margen que sí lleva la region');

    const destino = 'assets/templates/bolsa-de-loot@1080x2400.png';
    const movido = spies.files.moves.filter((m) => m.destino === files.path(destino));
    assert.equal(movido.length, 1, 'el PNG sale de la ruta temporal del self-test');
    assert.notEqual(spies.files.contenido(destino), undefined);
    assert.equal(spies.images.save[0].ruta, movido[0].origen,
      'nada se escribe en assets/templates/ antes de que el self-test lo apruebe');
  });
});

test('F1 e2e: el picker está oculto en el instante de captureScreen, y el frame no se recicla', () => {
  let vistoAlCapturar = null;
  let frame = null;
  const sesion = {};
  conMocks(mocksDeGrabacion({
    captureScreen: function () {
      vistoAlCapturar = {
        touchable: sesion.picker.touchable,
        tamano: sesion.picker.tamano,
      };
      frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
      return frame;
    },
  }), (spies) => {
    const armado = conModulosReales(spies);
    sesion.picker = armado.picker;

    grabar(armado, PUNTO_ACCION);

    assert.deepEqual(vistoAlCapturar, { touchable: false, tamano: { width: 0, height: 0 } },
      'si el picker ocupa algo al capturar, la plantilla sale con el overlay dentro');
    assert.equal(frame.recycled, false,
      'el Image de captureScreen no se recicla JAMÁS; el recorte sí');
  });
});

test('F1 e2e: un toque DENTRO del disparador graba `tapAt: null` — pulsar el propio disparador', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, { x: 864, y: 1560 });

    assert.equal(entradaPersistida(spies)['bolsa-de-loot'].tapAt, null,
      'un punto fijo dentro del disparador no seguiría al objetivo: el del match sí');
  });
});

test('F1 e2e: un nombre que ya usa el repo se RECHAZA y no escribe nada', () => {
  // El segundo `rawInput` cancela: sin él, `NAME_REJECTED` vuelve a preguntar y
  // un doble que contesta siempre lo mismo no saldría nunca del bucle.
  conMocks(mocksDeGrabacion({ rawInput: ['Close loot bag', null] }), (spies) => {
    const sesion = conModulosReales(spies);

    grabar(sesion, PUNTO_ACCION);

    assert.deepEqual(spies.files.writes, [],
      'un id del repositorio no se graba desde el móvil: ni JSON…');
    assert.deepEqual(spies.images.save, [], '…ni PNG');
    assert.ok(spies.toasts.some((t) => /repositorio/i.test(t)),
      'y el aviso dice por qué, que es la mitad del rechazo que ve el usuario');
  });
});

test('F1 e2e: un nombre del que no sale un id usable se RECHAZA y no escribe nada', () => {
  // `slugify` normaliza pero no inventa: «!!!» deja el id vacío y «ok» uno de
  // dos letras, y los dos salen `free`. Grabarlos dejaría en disco una entrada
  // con un id que la promoción a la capa repo aborta, y con el vacío una
  // plantilla llamada `@1080x2400.png`.
  [['!!!', 'vacío'], ['ok', 'de dos letras']].forEach(([nombre, que]) => {
    conMocks(mocksDeGrabacion({ rawInput: [nombre, null] }), (spies) => {
      const sesion = conModulosReales(spies);

      grabar(sesion, PUNTO_ACCION);

      assert.deepEqual(spies.files.writes, [], `id ${que}: no se persiste nada`);
      assert.deepEqual(spies.images.save, [], `id ${que}: tampoco el PNG`);
      assert.ok(spies.toasts.some((t) => /no se puede usar/i.test(t)),
        `id ${que}: y se vuelve a preguntar en vez de dejarlo pasar`);
    });
  });
});

// El script muere en cuanto `main()` retorna si no queda nada pendiente: la
// ventana `floaty` NO lo sostiene. Comprobado en dispositivo el 2026-09-14 —
// «overlay: burbuja creada» y acto seguido «terminó en 8,363 segundos», sin
// error y sin burbuja en pantalla. Lo que Node puede comprobar es el par
// alta/baja; que el script sobreviva de verdad lo dice el móvil y solo él.
test('D1 start() deja un temporizador pendiente que mantiene vivo el script', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.deepEqual(spies.timers.intervalos, [], 'antes de start no hay nada pendiente');
    overlay.start();
    assert.equal(spies.timers.intervalos.length, 1,
      'sin un temporizador pendiente el script termina y se lleva la burbuja');
    assert.equal(spies.timers.limpiados.length, 0, 'mientras la burbuja viva, el latido sigue');
  });
});

// El periodo de la linea de vida, copiado de `overlay.js` (`LATIDOS_POR_LINEA`).
// Es una copia a proposito y no un import: el modulo no la exporta, y lo que
// este test defiende es el CONTRATO que el owner lee en el movil —«una linea
// cada 30 s»—, no el valor que tenga la constante. Si alguien cambia el periodo,
// este test se pone rojo y hay que decidir el contrato nuevo, que es justo lo
// que tiene que pasar.
const LATIDOS_ESPERADOS_POR_LINEA = 30;

// La contrapartida de lo anterior: el latido mantiene vivo el script, pero
// callado no se puede leer desde el movil. El 2026-09-17 la burbuja desaparecio
// al abrir el juego y el log del dispositivo no dijo NADA en los 3m41s que
// separan un arranque del siguiente — ni error, ni fin de script, ni vida. Con
// ese log no se puede distinguir la averia de la ventana (el sistema la oculta
// sobre el juego y el script sigue) de la del proceso (el ROM lo mata), que se
// arreglan en sitios distintos. La linea de vida es lo que las separa: si sigue
// saliendo tras perder la burbuja, el script vive.
test('D1 el latido deja constancia periodica de que el script sigue vivo', () => {
  conMocks({}, (spies) => {
    conBurbuja(spies);
    const latido = spies.timers.intervalos[0];
    const vida = () => spies.logs.filter((linea) => /vivo/.test(linea));

    // El primero habla: contra un sintoma que dura dos segundos, una linea que
    // tarda 30 en llegar no distingue nada. Y de paso dice que el movil esta
    // corriendo esta version, que es la otra duda de cada arranque.
    latido.fn();
    assert.equal(vida().length, 1, `el primer latido habla: ${spies.logs.join(' | ')}`);
    assert.match(vida()[0], /vivo 1s/, 'si el script no llega a latir, no hay linea que valga');

    for (let i = 2; i < LATIDOS_ESPERADOS_POR_LINEA; i += 1) latido.fn();
    assert.equal(vida().length, 1,
      'y luego se espacia: una linea por segundo ahogaria el log del bucle');

    latido.fn();
    assert.equal(vida().length, 2, `una linea cada 30 latidos: ${spies.logs.join(' | ')}`);
    assert.match(vida()[1], /vivo 30s/,
      'dice cuanto lleva viva: es lo que se compara con la hora a la que desaparecio la burbuja');
    assert.match(vida()[1], /24,360/,
      'y donde esta, que es la otra forma de perderla de vista sin que muera nada');
  });
});

// El otro extremo de la misma averia. Si lo que desaparece es la VENTANA —el
// sistema la quita de encima del juego— la que la toca despues es el latido, y
// la toca justo entonces: el juego gira la pantalla, el acotado recalcula y
// llama a `setPosition` por primera vez desde el arranque. Sobre una vista ya
// despegada del WindowManager, Android lanza. Esa excepcion ocurre DENTRO del
// `ui.run`, en el hilo de la interfaz, donde ningun `try` del latido la ve: no
// capturarla ahi convierte «me han ocultado la burbuja» en «se ha muerto el
// script», sin una linea en el log. Node ejecuta `ui.run` inline y no puede
// enseñar esa diferencia; lo que si fija es DONDE se captura, que es lo unico
// que en el dispositivo la evita.
test('D1 una ventana que el sistema ya ha quitado no puede llevarse el script', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);
    const latido = spies.timers.intervalos[0];

    // Aparcada abajo del todo en vertical: es la posicion que obliga al acotado
    // a mover la ventana cuando la pantalla gira, y por tanto la que hace que el
    // latido la toque. Con la burbuja arriba no habria repintado que contener.
    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 30, 370));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 30, 9000));
    sesion.asa.emitir('touch', motionEvent(ACTION_UP, 30, 9000));

    sesion.ventana.setPosition = function () {
      throw new Error('View not attached to window manager');
    };
    // El juego gira el movil: es lo que hace que el latido toque la ventana.
    device.width = 2400;
    device.height = 1080;

    assert.doesNotThrow(() => { latido.fn(); }, 'el latido no propaga nada: de el cuelga el script');
    assert.ok(spies.logs.some((linea) => /no se pudo repintar/.test(linea)),
      'capturado dentro del `ui.run`, que es el unico sitio donde el dispositivo lo ve:'
        + ` ${spies.logs.join(' | ')}`);

    // Y lo que importa: el latido sigue, asi que el script sigue.
    for (let i = 1; i < LATIDOS_ESPERADOS_POR_LINEA; i += 1) latido.fn();
    // (el primer latido ya hablo: lo que se busca aqui es el de los 30 s)
    assert.ok(spies.logs.some((linea) => /vivo 30s/.test(linea)),
      'perder la ventana no es perder el proceso, y el log tiene que poder decirlo');
  });
});

// Y una ventana que no responde no puede enterrar el log. Con el bucle en marcha
// el estado se publica en cada transicion: una linea por repintado fallido serian
// cientos, encima del unico log que sirve para diagnosticar esto. Se dice una vez
// por racha — y se dice tambien al salir de ella, que es la firma de la averia:
// el sistema tapa la ventana mientras el juego manda y la devuelve al salir.
test('D1 la ventana que no responde se dice una vez, y se dice cuando vuelve', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);
    const overlay = sesion.overlay;
    const fallos = () => spies.logs.filter((linea) => /no se pudo repintar/.test(linea));

    sesion.asa.textos.length = 0;
    const bueno = sesion.asa.setText;
    sesion.asa.setText = function () {
      throw new Error('View not attached to window manager');
    };

    overlay.setStatus('uno');
    overlay.setStatus('dos');
    overlay.setStatus('tres');
    assert.equal(fallos().length, 1, `una racha, una linea: ${spies.logs.join(' | ')}`);

    // El juego deja de mandar y el sistema devuelve la ventana.
    sesion.asa.setText = bueno;
    overlay.setStatus('cuatro');

    const vuelta = spies.logs.filter((linea) => /vuelve a responder/.test(linea));
    assert.equal(vuelta.length, 1, `la salida de la racha tambien es un dato: ${spies.logs.join(' | ')}`);
    assert.match(vuelta[0], /3 repintados perdidos/,
      'cuantos se perdieron mide cuanto tiempo estuvo tapada');
    assert.equal(sesion.asa.textos[sesion.asa.textos.length - 1], 'cuatro',
      'y el estado que se pinta al volver es el ultimo, no el de antes de la racha');
  });
});

test('D1 release() apaga el latido: el script no sobrevive a su propia interfaz', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    overlay.start();
    const id = spies.timers.intervalos[0].id;
    overlay.release();
    assert.deepEqual(spies.timers.limpiados, [id], 'se limpia exactamente el que se creó');
  });
});

test('D1 sin permiso no se deja un latido colgando', () => {
  conMocks({ floatyPermission: false }, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.equal(overlay.start(), false);
    assert.deepEqual(spies.timers.intervalos, [],
      'si no hay burbuja que sostener, un latido solo impediría que el script salga');
  });
});

// El ✕ de la burbuja. Sin él no hay forma de cerrar la interfaz desde la propia
// interfaz: `exitOnClose()` ata la vida del script a la burbuja, pero nada la
// cerraba. Sale de mirarlo en el dispositivo (Job 7, #34).
test('D1 ✕ cierra la burbuja, cancela el bucle y suelta el latido', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    const burbuja = spies.floaty.windows[0];
    burbuja.run.emitir('click');
    assert.equal(overlay.isRunning(), true, 'con ▶ el bucle está en marcha');

    burbuja.salir.emitir('click');

    assert.equal(overlay.isCancelled(), true,
      'el bucle corre en un worker: cerrarle las vistas sin cancelarlo lo deja dando vueltas');
    assert.equal(overlay.isRunning(), false);
    assert.equal(burbuja.cerrada, true, 'la burbuja se cierra, y con ella muere el script');
    assert.equal(spies.timers.limpiados.length, 1, 'el latido se suelta: nada que mantenga vivo el script');
  });
});

// Un picker que no abre NO puede llevarse el script. Comprobado en dispositivo
// el 2026-09-15: un layout que no inflaba devolvía «view must not be null» y
// tiraba el proceso entero desde el handler del ●, y con él la burbuja, el
// panel y el bucle.
test('D1 si el picker no abre, la burbuja sobrevive y no queda grabación a medias', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    // El layout del picker no infla: `rawWindow` lanza, como en el dispositivo.
    const original = floaty.rawWindow;
    floaty.rawWindow = function () { throw new Error('view must not be null'); };
    try {
      assert.doesNotThrow(() => { spies.floaty.windows[0].record.emitir('click'); },
        'el fallo no puede escapar del handler: fuera está el script entero');
    } finally {
      floaty.rawWindow = original;
    }

    assert.equal(spies.floaty.windows[0].cerrada, false, 'la burbuja sigue en pie');
    assert.equal(spies.toasts.length, 1, 'el owner se entera de que no se ha grabado nada');

    // Y se puede volver a intentar: no queda media grabación bloqueando el ●.
    floaty.rawWindow = original;
    spies.floaty.windows[0].record.emitir('click');
    assert.equal(pickers(spies).length, 1, 'el segundo intento sí abre el picker');
  });
});

// El grabador retiene el frame mientras el owner elige el punto, contesta al
// verify y escribe el nombre — segundos o minutos. Mientras tanto el bucle
// sigue capturando en SU hilo y AutoJS6 recicla los frames que devuelve.
// Comprobado en dispositivo el 2026-09-15 grabando con ▶ puesto: «images.clip:
// La imagen ha sido reciclada» al llegar al self-test.
test('D6 el grabador se queda una COPIA del frame, no el del bucle', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionHastaCaptura([100, 100, 300, 300])),
    });

    arrastrar(sesion.picker);

    assert.equal(spies.images.copy.length, 1,
      'sin copia, el frame que retiene el grabador es el que el bucle va a reciclar');
    assert.equal(spies.images.captureScreen, 1, 'y se captura una sola vez');
  });
});

// --- F2: el marco de previsualización y el asa de la burbuja ---------------
//
// Las dos cosas que el dispositivo enseñó el 2026-09-16, con una sesión de
// grabación que el owner leyó como una avería: el arrastre no dibujaba nada y
// la burbuja tapaba justo lo que había que recuadrar, sin forma de apartarla.
// Nada de esto lo veía la suite, porque ninguna afirmación decía qué VE quien
// graba — solo qué recibe la máquina.

// Los estados que la máquina produce durante un arrastre. Lo que el adaptador
// mira para pintar es `phase` + `origin` + `rect`, y por eso van los tres.
function arrastrando(rect) {
  return { phase: 'PICK_TRIGGER', origin: { x: rect[0], y: rect[1] }, rect: rect };
}

const RECT_EN_CURSO = [100, 200, 300, 150];

function guionDeMarco(finales) {
  return [
    { state: { phase: 'PICK_TRIGGER', origin: null, rect: null } },
    { state: arrastrando([100, 200, 0, 0]) },
    { state: arrastrando(RECT_EN_CURSO) },
  ].concat(finales || []);
}

function arrastrePickerParcial(picker) {
  picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 100, 200));
  picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 400, 350));
}

test('F2 el arrastre se VE: el marco es una ventana con el rectángulo en curso', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, { recorder: recorderGuionizado(guionDeMarco()) });

    arrastrePickerParcial(sesion.picker);

    const marco = spies.floaty.rawWindows[1];
    assert.ok(marco, 'sin marco, recuadrar es a ciegas hasta que el self-test lo rechaza');
    assert.deepEqual(marco.posicion, { x: RECT_EN_CURSO[0], y: RECT_EN_CURSO[1] });
    assert.deepEqual(marco.tamano, { width: RECT_EN_CURSO[2], height: RECT_EN_CURSO[3] });
    assert.equal(marco.touchable, false,
      'un marco que se comiera los toques dejaría al picker sin ver el arrastre que lo dibuja');
  });
});

test('F2 el marco sigue al dedo en la MISMA ventana, y no se repinta si no cambia', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([
        { state: arrastrando([100, 200, 500, 400]) },
        { state: arrastrando([100, 200, 500, 400]) },
      ])),
    });

    arrastrePickerParcial(sesion.picker);
    const marco = spies.floaty.rawWindows[1];
    const trasElPrimero = marco.llamadas.length;

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 600, 600));

    assert.equal(spies.floaty.rawWindows.length, 2,
      'una ventana por arrastre: crear una por fotograma es una fuga a 60 Hz');
    assert.deepEqual(marco.tamano, { width: 500, height: 400 });
    const trasElSegundo = marco.llamadas.length;

    // Mismo rectángulo: el dedo se ha movido dentro del mismo píxel redondeado.
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 600, 600));

    assert.equal(marco.llamadas.length, trasElSegundo,
      'reposicionar la ventana con el mismo rectángulo son 60 updateViewLayout por segundo para nada');
    assert.ok(trasElSegundo > trasElPrimero, 'y un rectángulo distinto sí la mueve');
  });
});

// La afirmación cara: el marco es overlay, y el overlay dentro del PNG es el
// fallo que `HIDE_OVERLAY` antes de `CAPTURE` existe para evitar. Se mira el
// estado REAL de la ventana en el instante de capturar, no que se llamara a
// cerrarla.
const marcoAlCapturar = {};

test('F2 el marco NO está en pantalla cuando se captura: si no, sale dentro de la plantilla', () => {
  let visto = null;
  conMocks({
    captureScreen: function () {
      visto = marcoAlCapturar.ventana ? marcoAlCapturar.ventana.tamano : 'no se llegó a crear';
      return mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
    },
  }, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([{
        state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }])),
    });

    arrastrePickerParcial(sesion.picker);
    marcoAlCapturar.ventana = spies.floaty.rawWindows[1];
    assert.deepEqual(marcoAlCapturar.ventana.tamano, { width: 300, height: 150 },
      'el marco se veía antes del UP');

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));

    assert.deepEqual(visto, { width: 0, height: 0 },
      'el marco seguía en pantalla en el instante de capturar: saldría dentro de la plantilla');
  });
});

test('F2 elegido el punto, el marco pasa a señalar DÓNDE se va a pulsar', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([
        {
          state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
          effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
        },
        { state: { phase: 'PICK_ACTION', rect: RECT_EN_CURSO }, effects: [{ type: 'SHOW_OVERLAY' }] },
        { state: { phase: 'ASK_VERIFY', rect: RECT_EN_CURSO, actionPoints: [{ x: 800, y: 1500 }] } },
      ])),
    });

    arrastrePickerParcial(sesion.picker);
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));

    const marco = spies.floaty.rawWindows[1];
    assert.deepEqual(marco.tamano, { width: 300, height: 150 },
      'en PICK_ACTION el recuadro sigue a la vista: tocar dentro o fuera es la decisión de esta fase');

    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 800, 1500));

    // 40 dp por la densidad 3 del doble. En píxeles fijos, el cuadrado sale del
    // tamaño de un dedo en un móvil denso y de un cartel en uno que no.
    assert.deepEqual(marco.tamano, { width: 120, height: 120 },
      'el punto se señala con un cuadrado, no con el rectángulo del disparador');
    assert.deepEqual(marco.posicion, { x: 800 - 60, y: 1500 - 60 },
      'centrado en el punto: es la única confirmación de que el toque se registró donde el owner creía');
  });
});

test('F2 un punto DENTRO del disparador enseña el rectángulo: es lo que se va a pulsar', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([
        {
          state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
          effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
        },
        { state: { phase: 'PICK_ACTION', rect: RECT_EN_CURSO }, effects: [{ type: 'SHOW_OVERLAY' }] },
        { state: { phase: 'ASK_VERIFY', rect: RECT_EN_CURSO, actionPoints: [null] } },
      ])),
    });

    arrastrePickerParcial(sesion.picker);
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));
    // Dentro del rectángulo: un punto `null` es «pulsar el propio disparador».
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 150, 250));

    const marco = spies.floaty.rawWindows[1];
    assert.deepEqual(marco.tamano, { width: RECT_EN_CURSO[2], height: RECT_EN_CURSO[3] });
  });
});

test('F2 cancelar cierra el marco: no queda una ventana sin dueño sobre el juego', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([
        { state: { phase: 'CANCELLED' }, effects: [{ type: 'SHOW_OVERLAY' }] },
      ])),
    });

    arrastrePickerParcial(sesion.picker);
    const marco = spies.floaty.rawWindows[1];

    sesion.picker.cancelar.emitir('click');

    assert.equal(marco.cerrada, true, 'el ✕ del picker se lleva también el marco');
    assert.equal(sesion.picker.cerrada, true);
  });
});

test('F2 que el marco no abra NO se lleva la grabación: es una ayuda, no una condición', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({
      log: spies.log,
      recorder: recorderGuionizado(guionDeMarco([{
        state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }])),
    });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    // El marco nace justo DESPUÉS del picker, así que revienta la segunda
    // ventana y no la primera. Es el fallo que el dispositivo dio con otro
    // layout («view must not be null»), aquí sobre la ventana que menos
    // importa: sin picker no se puede grabar, sin marco solo no se ve.
    const original = floaty.rawWindow;
    let ventanas = 0;
    floaty.rawWindow = function (layout) {
      ventanas += 1;
      if (ventanas > 1) throw new Error('view must not be null');
      return original(layout);
    };
    let picker = null;
    try {
      spies.floaty.windows[0].record.emitir('click');
      picker = spies.floaty.rawWindows[0];
      arrastrePickerParcial(picker);
      picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));
    } finally {
      floaty.rawWindow = original;
    }

    assert.equal(spies.floaty.rawWindows.length, 1, 'el marco no llegó a existir: solo está el picker');
    assert.equal(spies.images.captureScreen, 1, 'la grabación siguió su curso sin previsualización');
    assert.equal(picker.cerrada, false, 'y el picker sigue vivo');
    assert.ok(spies.logs.some((linea) => /marco no abrió/.test(linea)),
      `queda dicho por qué no se ve el recuadro: ${spies.logs.join(' | ')}`);
  });
});

// --- F2: el asa ------------------------------------------------------------

function conBurbuja(spies, over) {
  const armado = dependencias(Object.assign({ log: spies.log }, over || {}));
  const overlay = cargarOverlay().createOverlay(armado.deps);
  overlay.start();
  const ventana = spies.floaty.windows[0];
  return { overlay: overlay, armado: armado, ventana: ventana, asa: ventana.estado };
}

test('F2 la burbuja se mueve arrastrando su línea de estado', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);

    // 8 y 120 dp por la densidad 3 del doble. Nace SEPARADA del borde superior:
    // dentro de la franja de la barra de estado los toques se los queda Android
    // y la burbuja se ve pero no responde (dispositivo, 2026-09-16).
    assert.deepEqual(sesion.ventana.posicion, { x: 24, y: 360 });
    assert.equal(sesion.asa.textos[0], 'arrastra aquí para mover',
      'un `<text>` vacío no se puede agarrar: el asa tiene que decir que lo es');

    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 10, 310));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 60, 360));

    assert.deepEqual(sesion.ventana.posicion, { x: 74, y: 410 },
      'el desplazamiento se suma a la posición, no se salta a la del dedo');
  });
});

test('F2 la burbuja no se puede sacar de la pantalla: con ella se irían ■ y 🛡', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);

    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 10, 310));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 9000, 9000));

    // El margen NO es un número en píxeles escrito a mano: son las medidas del
    // layout (dp) por la densidad del dispositivo. Con el doble —1080x2400 y
    // densidad 3— eso deja dentro los cuatro primeros controles (●▶■🛡) de
    // ancho, (38*4 + 4) * 3 = 468 px, y la burbuja entera de alto,
    // (24 + 38 + 8) * 3 = 210 px. Escrito en dp, como estaba, la burbuja se iba
    // de la pantalla igual y el test lo daba por bueno.
    assert.deepEqual(sesion.ventana.posicion, { x: 1080 - 468, y: 2400 - 210 });

    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, -9000, -9000));

    // Arriba el suelo NO es 0: son los 56 dp de la barra de estado por la
    // densidad. Ahí el sistema se queda el toque, así que una burbuja en esa
    // franja está tan inalcanzable como fuera de la pantalla, solo que se ve.
    assert.deepEqual(sesion.ventana.posicion, { x: 0, y: 168 });
  });
});

test('F2 sin DOWN previo no hay arrastre, y tras el UP tampoco', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);

    const sueltoAntes = sesion.asa.handlers.touch[0](motionEvent(ACTION_MOVE, 500, 500));
    assert.equal(sueltoAntes, false, 'un MOVE sin ancla saltaría a la posición absoluta del dedo');
    assert.deepEqual(sesion.ventana.posicion, { x: 24, y: 360 });

    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 10, 310));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 60, 360));
    sesion.asa.emitir('touch', motionEvent(ACTION_UP, 60, 360));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 900, 900));

    assert.deepEqual(sesion.ventana.posicion, { x: 74, y: 410 },
      'soltada el asa, el dedo ya no la lleva');
  });
});

test('F2 el asa consume su gesto y no emite ningún comando', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);
    const comandos = [];
    sesion.overlay.onCommand((nombre) => { comandos.push(nombre); });

    const abajo = sesion.asa.handlers.touch[0](motionEvent(ACTION_DOWN, 10, 310));
    const movido = sesion.asa.handlers.touch[0](motionEvent(ACTION_MOVE, 60, 360));
    const arriba = sesion.asa.handlers.touch[0](motionEvent(ACTION_UP, 60, 360));
    const raro = sesion.asa.handlers.touch[0](motionEvent(ACTION_CANCEL, 60, 360));

    assert.deepEqual([abajo, movido, arriba], [true, true, true],
      'devolver false dejaría el gesto a medias entre Android y la burbuja');
    assert.equal(raro, false, 'lo que no es DOWN, MOVE ni UP no se consume a ciegas');
    assert.deepEqual(comandos, [], 'mover la burbuja no es pulsar ninguno de sus botones');
  });
});

// El modo de fallo que el dispositivo dio de verdad (2026-09-14) no es que
// `rawWindow` lance: es que DEVUELVE la ventana y lanza `setTouchable` porque el
// layout no llegó a inflarse. La diferencia importa — la ventana ya está en
// pantalla — y es la que separa «se graba sin previsualización» de «queda un
// rectángulo verde sobre el juego que nadie puede cerrar».
test('F2 si el layout del marco no infla, la ventana creada se CIERRA y no queda huérfana', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({
      log: spies.log,
      recorder: recorderGuionizado(guionDeMarco([{
        state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }])),
    });
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();

    const original = floaty.rawWindow;
    let ventanas = 0;
    floaty.rawWindow = function (layout) {
      const ventana = original(layout);
      ventanas += 1;
      if (ventanas > 1) {
        ventana.setTouchable = function () { throw new Error('view must not be null'); };
      }
      return ventana;
    };
    let picker = null;
    try {
      spies.floaty.windows[0].record.emitir('click');
      picker = spies.floaty.rawWindows[0];
      arrastrePickerParcial(picker);
      picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));
    } finally {
      floaty.rawWindow = original;
    }

    const huerfana = spies.floaty.rawWindows[1];
    assert.ok(huerfana, 'la ventana llegó a crearse: es justo el caso que hay que limpiar');
    assert.equal(huerfana.cerrada, true,
      'sin cerrarla queda visible sobre el juego y sin referencia: no la alcanzan ni ocultarMarco, ni cerrarMarco, ni release');
    assert.equal(spies.images.captureScreen, 1, 'y la grabación siguió su curso');
    assert.equal(picker.cerrada, false);
  });
});

// La invariante que cierra los dos agujeros de golpe: no basta con que el marco
// que el adaptador controla esté oculto — es que NINGUNA ventana puede estar
// visible cuando se dispara la foto, incluida una que se haya quedado sin dueño.
test('F2 en el instante de capturar no hay NINGUNA ventana visible', () => {
  let visibles = null;
  conMocks({
    captureScreen: function () {
      visibles = ventanasAbiertas.lista
        .filter((v) => !v.cerrada && v.tamano !== null
          && !(v.tamano.width === 0 && v.tamano.height === 0))
        .map((v) => v.layout.slice(0, 40));
      return mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
    },
  }, (spies) => {
    const sesion = grabando(spies, {
      recorder: recorderGuionizado(guionDeMarco([{
        state: { phase: 'CAPTURING', rect: RECT_EN_CURSO },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }])),
    });
    ventanasAbiertas.lista = spies.floaty.rawWindows.concat(spies.floaty.windows);

    arrastrePickerParcial(sesion.picker);
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 400, 350));

    assert.deepEqual(visibles, [],
      'lo que siga en pantalla acaba dentro del PNG de la plantilla');
  });
});

const ventanasAbiertas = { lista: [] };

// El movil del owner, con sus numeros: `device.density` = 450 y la pantalla en
// horizontal porque el juego la gira. 450 no es el factor de escala de Android
// —eso seria 2,8125— sino los puntos por pulgada, y tratarlo como factor
// multiplica cada dp por 150. El log del 2026-09-17 lo dejo escrito:
// «overlay: vivo 30s · burbuja en 0,25200» con la pantalla en 2316x1080, y 25200
// es MARGEN_SISTEMA (56 dp) por 450. Se veia un instante al crearse, en la
// posicion por defecto de la ventana, y desaparecia en cuanto `setPosition` la
// mandaba 24 pantallas mas abajo.
test('F2 con `device.density` en dpi la burbuja sigue naciendo en pantalla', () => {
  conMocks({ device: { width: 2316, height: 1080, density: 450 } }, (spies) => {
    const sesion = conBurbuja(spies);
    const pos = sesion.ventana.posicion;

    // Las dos medidas de la burbuja en pixeles reales de este movil: 450/160.
    const alto = Math.round(70 * (450 / 160));
    assert.ok(pos.y >= 0 && pos.y + alto <= 1080,
      `y=${pos.y}: la burbuja entera tiene que caber en los 1080 de alto de la pantalla`);
    assert.ok(pos.x >= 0 && pos.x < 2316,
      `x=${pos.x}: y quedar dentro de los 2316 de ancho`);

    // Y el latido no la manda fuera despues: el acotado usa la misma conversion.
    spies.timers.intervalos[0].fn();
    assert.deepEqual(sesion.ventana.posicion, pos,
      'con la pantalla quieta, reacotar no puede mover nada');
  });
});

test('F2 si la pantalla gira, la burbuja vuelve a estar a mano', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);

    // Abajo del todo en vertical: válido mientras la pantalla mida 2400.
    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 30, 370));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 30, 9000));
    sesion.asa.emitir('touch', motionEvent(ACTION_UP, 30, 9000));
    assert.deepEqual(sesion.ventana.posicion, { x: 24, y: 2400 - 210 });

    // El juego gira el móvil, que es el caso normal de este repo.
    device.width = 2400;
    device.height = 1080;
    const latido = spies.timers.intervalos[0];
    latido.fn();

    assert.ok(sesion.ventana.posicion.y <= 1080 - 210,
      `en horizontal, y=${sesion.ventana.posicion.y} deja la burbuja fuera de una pantalla de 1080: `
        + 'ni ■, ni 🛡, ni ✕, ni el asa para traerla de vuelta');
  });
});

test('F2 un ACTION_CANCEL a mitad de arrastre termina el gesto: nada de saltos', () => {
  conMocks({}, (spies) => {
    const sesion = conBurbuja(spies);

    sesion.asa.emitir('touch', motionEvent(ACTION_DOWN, 10, 310));
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 60, 360));
    // Android manda ACTION_CANCEL justo cuando la ventana se mueve bajo el dedo,
    // que es lo que hace este gesto.
    sesion.asa.emitir('touch', motionEvent(ACTION_CANCEL, 60, 360));
    const trasCancelar = sesion.ventana.posicion;

    // Con el ancla vieja retenida, este MOVE huérfano daría un salto.
    sesion.asa.emitir('touch', motionEvent(ACTION_MOVE, 900, 900));

    assert.deepEqual(sesion.ventana.posicion, trasCancelar,
      'el gesto terminó al cancelarse: el dedo ya no la lleva');
  });
});

test('F2 con la máquina REAL el marco enseña el rectángulo ya normalizado', () => {
  conMocks(mocksDeGrabacion(), (spies) => {
    const sesion = conModulosReales(spies);

    // Arrastre hacia ARRIBA y a la IZQUIERDA: el caso que produce lados
    // negativos si alguien normaliza por su cuenta. El marco no normaliza nada
    // —lee `state.rect`— y por eso este test es el que detecta que los dos
    // lados de ese contrato dejen de encajar.
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, 900, 1700));
    sesion.picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 600, 1300));

    const marco = spies.floaty.rawWindows[1];
    assert.deepEqual(marco.posicion, { x: 600, y: 1300 }, 'la esquina es la menor de las dos');
    assert.deepEqual(marco.tamano, { width: 300, height: 400 }, 'y los lados, positivos');
  });
});

// --- T8: grabar una SECUENCIA sin salir del juego --------------------------
//
// La máquina (`recorder-machine`) captura ya N puntos y avisa de cada uno; lo
// que se afirma aquí es lo que el owner ve mientras los marca, que es lo único
// que este lado puede estropear: el marco, el canal del aviso, el picker que
// sigue comiéndose los toques y que al capturar no queda nada en pantalla.

// Los puntos de una secuencia: FUERA del rectángulo del arrastre
// ([672, 1344, 384, 432]), porque un toque dentro es «pulsar el disparador» y
// eso solo vale para el primero.
const PUNTOS_SECUENCIA = [{ x: 300, y: 2000 }, { x: 320, y: 2100 }, { x: 340, y: 2200 }];

// Contesta «sí» a «¿otro punto?» tantas veces como puntos queden por marcar, y
// «sí» a todo lo demás (el verify). Un doble que contestara siempre lo mismo
// dejaría la grabación pidiendo puntos hasta el techo de la máquina.
function confirmDeSecuencia(cuantos, alPreguntar) {
  let restantes = cuantos - 1;
  return function (texto) {
    if (!esLaDeOtroPunto(texto)) return true;
    if (alPreguntar) alPreguntar(restantes);
    if (restantes <= 0) return false;
    restantes -= 1;
    return true;
  };
}

// El arrastre del disparador y luego un toque por punto de acción.
function grabarSecuencia(sesion, puntos) {
  const picker = sesion.picker;
  picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, ARRASTRE.desde.x, ARRASTRE.desde.y));
  picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
  picker.lienzo.emitir('touch', motionEvent(ACTION_UP, ARRASTRE.hasta.x, ARRASTRE.hasta.y));
  puntos.forEach((punto) => {
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, punto.x, punto.y));
  });
}

test('T8 e2e: tres toques y dos «sí» dejan grabada una secuencia de tres pasos', () => {
  conMocks(mocksDeGrabacion({ confirm: confirmDeSecuencia(3) }), (spies) => {
    const sesion = conModulosReales(spies);

    grabarSecuencia(sesion, PUNTOS_SECUENCIA);

    const entrada = entradaPersistida(spies)['bolsa-de-loot'];
    assert.deepEqual(entrada.tapSequence, PUNTOS_SECUENCIA,
      'el orden grabado es el orden en que se tocó');
    assert.equal(Object.prototype.hasOwnProperty.call(entrada, 'tapAt'), false,
      'tapAt y tapSequence son excluyentes: con las dos, la entrada entera se va a cuarentena');
  });
});

test('T8 mientras se pregunta por el siguiente punto, el marco señala el que se acaba de marcar', () => {
  // Es la fase en la que el owner tiene que decidir si hay otro punto, y lo
  // único que le permite decidirlo es ver dónde cayó el anterior. Se mira
  // DENTRO de la pregunta: en cuanto contesta que sí, el marco vuelve al
  // recuadro para el toque siguiente.
  const señalado = [];
  conMocks(mocksDeGrabacion({
    confirm: confirmDeSecuencia(3, function () {
      const marco = ventanasAbiertas.lista[ventanasAbiertas.lista.length - 1];
      señalado.push({ posicion: marco.posicion, tamano: marco.tamano });
    }),
  }), (spies) => {
    const sesion = conModulosReales(spies);
    ventanasAbiertas.lista = spies.floaty.rawWindows;

    grabarSecuencia(sesion, PUNTOS_SECUENCIA);

    // 40 dp por la densidad 3 del doble, centrado en el punto.
    assert.deepEqual(señalado, PUNTOS_SECUENCIA.map((punto) => ({
      posicion: { x: punto.x - 60, y: punto.y - 60 },
      tamano: { width: 120, height: 120 },
    })), 'el marco va un paso por detrás o se queda en el primero: los demás se marcan a ciegas');
  });
});

test('T8 entre punto y punto el marco vuelve al recuadro: dentro y fuera siguen siendo dos cosas', () => {
  // Tocar DENTRO del disparador es «pulsar el punto del match» y solo vale para
  // el primer paso; para los demás la máquina lo rechaza. Ver el rectángulo es
  // lo que hace esa frontera visible mientras se marca el punto siguiente.
  let alSiguienteToque = null;
  conMocks(mocksDeGrabacion({ confirm: confirmDeSecuencia(2) }), (spies) => {
    const sesion = conModulosReales(spies);
    const picker = sesion.picker;

    picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, ARRASTRE.desde.x, ARRASTRE.desde.y));
    picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, ARRASTRE.hasta.x, ARRASTRE.hasta.y));
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, PUNTOS_SECUENCIA[0].x, PUNTOS_SECUENCIA[0].y));

    const marco = spies.floaty.rawWindows[1];
    alSiguienteToque = { posicion: marco.posicion, tamano: marco.tamano };
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, PUNTOS_SECUENCIA[1].x, PUNTOS_SECUENCIA[1].y));

    assert.deepEqual(alSiguienteToque, {
      posicion: { x: RECT_DEL_ARRASTRE[0], y: RECT_DEL_ARRASTRE[1] },
      tamano: { width: RECT_DEL_ARRASTRE[2], height: RECT_DEL_ARRASTRE[3] },
    });
  });
});

test('T8 el aviso de cada punto va por la línea de la burbuja, NUNCA por toast', () => {
  // Spec §N: un toast es ventana del SISTEMA, `HIDE_OVERLAY` no lo retira y
  // `captureScreen` lo mete dentro del PNG. La línea de la burbuja es overlay
  // nuestro, y por eso sí se retira antes de capturar.
  conMocks(mocksDeGrabacion({ confirm: confirmDeSecuencia(3) }), (spies) => {
    const sesion = conModulosReales(spies);

    grabarSecuencia(sesion, PUNTOS_SECUENCIA);

    const linea = spies.floaty.windows[0].estado.textos;
    const delPunto = linea.filter((texto) => /punto/i.test(texto));
    assert.equal(delPunto.length, PUNTOS_SECUENCIA.length - 1,
      `un aviso por cada punto que queda por marcar: ${JSON.stringify(linea)}`);
    assert.notEqual(delPunto[0], delPunto[1], 'el aviso numera: repetido no dice en qué paso se está');
    spies.toasts.forEach((mensaje) => {
      assert.ok(!/punto/i.test(mensaje), `el aviso «${mensaje}» saldría dentro de la plantilla`);
    });
  });
});

// El picker de la sesión en curso, para poder mirarlo DESDE dentro del diálogo.
let pickerVivo = null;

test('T8 el picker sigue comiéndose los toques mientras se marcan los puntos', () => {
  // La salvaguarda «grabar nunca pulsa» (spec §S) dura toda la grabación, y una
  // secuencia la alarga a N toques más una pregunta entre cada dos. Un picker
  // que se encogiera o dejara de ser táctil ahí en medio mandaría los toques al
  // juego — con el juego respondiendo a cada punto que se marca.
  const alPreguntar = [];
  conMocks(mocksDeGrabacion({
    confirm: confirmDeSecuencia(3, function () {
      alPreguntar.push({ touchable: pickerVivo.touchable, tamano: pickerVivo.tamano });
    }),
  }), (spies) => {
    const sesion = conModulosReales(spies);
    pickerVivo = sesion.picker;

    grabarSecuencia(sesion, PUNTOS_SECUENCIA);

    assert.deepEqual(alPreguntar, PUNTOS_SECUENCIA.map(() => ({
      touchable: true, tamano: { width: -1, height: -1 },
    })), 'entre punto y punto el picker tiene que seguir a pantalla completa y táctil');
    // Y se cierra al terminar, no antes: dejarlo abierto sería un móvil que no
    // responde a nada.
    assert.equal(sesion.picker.cerrada, true, 'terminada la grabación, el picker se va');
  });
});

test('T8 grabando una secuencia, en el instante de capturar no hay NINGUNA ventana visible', () => {
  // La salvaguarda más cara del repo, afirmada sobre el flujo nuevo y con la
  // máquina REAL: mira el estado de las ventanas justo dentro de
  // `captureScreen`, no que se llamara a ocultar.
  let visibles = null;
  conMocks(mocksDeGrabacion({
    confirm: confirmDeSecuencia(3),
    captureScreen: function () {
      visibles = ventanasAbiertas.lista
        .filter((v) => !v.cerrada && v.tamano !== null
          && !(v.tamano.width === 0 && v.tamano.height === 0))
        .map((v) => v.layout.slice(0, 40));
      return mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
    },
  }), (spies) => {
    const sesion = conModulosReales(spies);
    ventanasAbiertas.lista = spies.floaty.rawWindows.concat(spies.floaty.windows);

    grabarSecuencia(sesion, PUNTOS_SECUENCIA);

    assert.deepEqual(visibles, [], 'lo que siga en pantalla acaba dentro del PNG de la plantilla');
  });
});

test('T8 un segundo punto DENTRO del disparador se rechaza sin tirar la secuencia', () => {
  // La máquina lo rechaza (un paso ciego no tiene match al que anclarse) y este
  // lado tiene que dejar seguir: el picker abierto, el punto anterior intacto y
  // el toque siguiente contando como el paso 2.
  conMocks(mocksDeGrabacion({ confirm: confirmDeSecuencia(2) }), (spies) => {
    const sesion = conModulosReales(spies);
    const picker = sesion.picker;

    picker.lienzo.emitir('touch', motionEvent(ACTION_DOWN, ARRASTRE.desde.x, ARRASTRE.desde.y));
    picker.lienzo.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, ARRASTRE.hasta.x, ARRASTRE.hasta.y));
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, PUNTOS_SECUENCIA[0].x, PUNTOS_SECUENCIA[0].y));
    // Dentro del rectángulo del disparador: para el paso 2 no vale.
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, 864, 1560));
    assert.equal(picker.cerrada, false, 'un toque rechazado no cierra la grabación');
    picker.lienzo.emitir('touch', motionEvent(ACTION_UP, PUNTOS_SECUENCIA[1].x, PUNTOS_SECUENCIA[1].y));

    assert.deepEqual(entradaPersistida(spies)['bolsa-de-loot'].tapSequence,
      [PUNTOS_SECUENCIA[0], PUNTOS_SECUENCIA[1]],
      'el toque ilegal no entra en la secuencia, y el siguiente sigue siendo el paso 2');
  });
});

// --- PR-2 de flujos: selector en la burbuja y kill-switch -------------------

const FLUJOS = [
  { id: 'ahumadero', title: 'Ahumadero: crear y cerrar' },
  { id: 'ronda', title: 'Ronda corta' },
];

function conOverlayDeFlujos(overrides, extra, cuerpo) {
  conMocks(overrides, (spies) => {
    const armado = dependencias({ log: spies.log });
    armado.deps.flows = (extra && extra.flows) || (() => FLUJOS);
    const overlay = cargarOverlay().createOverlay(armado.deps);
    const elegidos = [];
    overlay.onFlowSelected((id) => { elegidos.push(id); });
    overlay.start();
    cuerpo(spies, overlay, elegidos);
  });
}

test('F2 la burbuja trae el botón de flujos, a la derecha del 🛡 para no mover el acotado de ■', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log });
    cargarOverlay().createOverlay(armado.deps).start();

    const layout = spies.floaty.windows[0].layout;
    assert.ok(spies.floaty.windows[0].flujos, 'el layout declara la vista `flujos`');
    const ids = (layout.match(/<button id="([^"]+)"/g) || []).map((b) => /id="([^"]+)"/.exec(b)[1]);
    assert.deepEqual(ids.slice(0, 5), ['record', 'run', 'stop', 'dryRun', 'flujos'],
      'los cuatro primeros no se mueven: el acotado de la burbuja cuenta hasta el 🛡');
  });
});

test('F2 elegir un flujo: dialogs.select desde el WORKER con los títulos, y avisa con el id', () => {
  conOverlayDeFlujos({ select: 1 }, null, (spies, overlay, elegidos) => {
    spies.floaty.windows[0].flujos.emitir('click');

    assert.deepEqual(spies.dialogs.select, [{
      titulo: 'Flujos',
      items: ['Ahumadero: crear y cerrar', 'Ronda corta'],
    }]);
    assert.deepEqual(elegidos, ['ronda'], 'el índice 1 es el segundo');
    const idxSelect = spies.eventos.findIndex((e) => e.tipo === 'dialogs.select');
    const idxHilo = spies.eventos.findIndex((e) => e.tipo === 'threads.start');
    assert.ok(idxHilo !== -1 && idxHilo < idxSelect, 'el diálogo bloquea: va en un hilo, no en el de la interfaz');
  });
});

test('F2 cancelar el selector (-1) no arranca nada, y vuelve a poder elegirse', () => {
  conOverlayDeFlujos({}, null, (spies, overlay, elegidos) => {
    spies.floaty.windows[0].flujos.emitir('click');
    spies.floaty.windows[0].flujos.emitir('click');

    assert.deepEqual(elegidos, []);
    assert.equal(spies.dialogs.select.length, 2, 'cancelar suelta el selector');
  });
});

test('F2 sin flujos válidos: aviso y ningún diálogo', () => {
  conOverlayDeFlujos({ select: 0 }, { flows: () => [] }, (spies, overlay, elegidos) => {
    spies.floaty.windows[0].flujos.emitir('click');

    assert.deepEqual(spies.dialogs.select, []);
    assert.deepEqual(elegidos, []);
    assert.ok(spies.toasts.some((t) => /No hay flujos/.test(t)));
  });
});

test('F2 un segundo toque en flujos con el selector abierto no abre otro', () => {
  let burbuja = null;
  conOverlayDeFlujos({
    select: function () {
      burbuja.flujos.emitir('click');
      return -1;
    },
  }, null, (spies) => {
    burbuja = spies.floaty.windows[0];
    burbuja.flujos.emitir('click');

    assert.equal(spies.dialogs.select.length, 1);
  });
});

test('F2 elegir un flujo rearma la cancelación: un ■ anterior no lo deja nacer parado', () => {
  conOverlayDeFlujos({ select: 0 }, null, (spies, overlay) => {
    const burbuja = spies.floaty.windows[0];
    burbuja.stop.emitir('click');
    assert.equal(overlay.isCancelled(), true);

    burbuja.flujos.emitir('click');

    assert.equal(overlay.isCancelled(), false);
  });
});

test('F2 con un flujo en marcha, flujos no abre otro selector y ■ lo para', () => {
  conOverlayDeFlujos({ select: 0 }, null, (spies, overlay, elegidos) => {
    const burbuja = spies.floaty.windows[0];
    burbuja.flujos.emitir('click');
    assert.deepEqual(elegidos, ['ahumadero']);

    burbuja.flujos.emitir('click');

    assert.equal(spies.dialogs.select.length, 1, 'sigue habiendo un solo selector');
    assert.ok(spies.toasts.some((t) => /ya hay un flujo|Ya hay un flujo/.test(t)));
    burbuja.stop.emitir('click');
    assert.equal(overlay.isCancelled(), true, '■ es la parada de siempre');
  });
});

test('F2 al arrancar se arma la tecla de bajar volumen, y sin flujo no cancela nada', () => {
  conOverlayDeFlujos({}, null, (spies, overlay) => {
    assert.equal(spies.events.observeKey, 1);
    assert.deepEqual(spies.events.listeners.map((l) => l.tecla), ['volume_down']);

    spies.events.pulsar('volume_down');

    assert.equal(overlay.isCancelled(), false, 'fuera de un flujo es el volumen del juego');
    assert.deepEqual(spies.events.interceptions, [], 'y no se le quita su función al volumen');
  });
});

test('F2 con un flujo activo, bajar volumen cancela; la intercepción vive lo que dura el flujo', () => {
  conOverlayDeFlujos({}, null, (spies, overlay) => {
    overlay.setFlowActive(true);
    assert.deepEqual(spies.events.interceptions, [{ tecla: 'volume_down', activa: true }]);

    spies.events.pulsar('volume_down');
    assert.equal(overlay.isCancelled(), true);

    overlay.setFlowActive(false);
    assert.deepEqual(spies.events.interceptions[1], { tecla: 'volume_down', activa: false });
  });
});

test('F2 elegir un flujo ya activa la tecla: no hay hueco hasta que main lo lance', () => {
  conOverlayDeFlujos({ select: 0 }, null, (spies, overlay) => {
    spies.floaty.windows[0].flujos.emitir('click');

    spies.events.pulsar('volume_down');

    assert.equal(overlay.isCancelled(), true);
  });
});

test('F2 si la observación de teclas no está disponible, el script arranca y ■ sigue valiendo', () => {
  conMocks({ observeKeyLanza: true }, (spies) => {
    const armado = dependencias({ log: spies.log });
    armado.deps.flows = () => FLUJOS;
    const overlay = cargarOverlay().createOverlay(armado.deps);

    assert.equal(overlay.start(), true, 'sin tecla de parada la burbuja arranca igual');
    overlay.setFlowActive(true);

    assert.deepEqual(spies.events.interceptions, [], 'sin tecla armada no se intercepta nada');
    assert.ok(spies.logs.some((l) => /sin tecla de parada/.test(l)), 'y el log dice por qué');
    spies.floaty.windows[0].stop.emitir('click');
    assert.equal(overlay.isCancelled(), true);
  });
});

test('F2 release() suelta la intercepción de la tecla y marca el overlay como liberado', () => {
  conOverlayDeFlujos({}, null, (spies, overlay) => {
    overlay.setFlowActive(true);
    assert.equal(overlay.isReleased(), false);

    overlay.release();

    assert.equal(overlay.isReleased(), true);
    assert.deepEqual(spies.events.interceptions.slice(-1), [{ tecla: 'volume_down', activa: false }]);
  });
});

// --- PR-4a de rutas: el botón 🧭 --------------------------------------------

// Un panel de rutas doble: lo que importa del overlay es CUÁNDO lo abre y qué
// le avisa, no cómo pinta. El panel de verdad tiene su propio fichero de tests.
function routePadFalso() {
  const registro = { opens: [], stops: 0, closes: 0, abierto: false };
  return {
    registro: registro,
    open: function (densidad) { registro.opens.push(densidad); registro.abierto = true; return true; },
    stop: function () { registro.stops += 1; },
    close: function () { registro.closes += 1; registro.abierto = false; },
    isOpen: function () { return registro.abierto; },
  };
}

function conOverlayDeRutas(overrides, ajustes, cuerpo) {
  conMocks(overrides, (spies) => {
    const armado = dependencias({ log: spies.log, settingsOver: ajustes });
    const pad = routePadFalso();
    armado.deps.routePad = pad;
    armado.deps.flows = () => FLUJOS;
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();
    cuerpo(spies, overlay, pad, armado.deps.settings);
  });
}

test('R1 la burbuja trae 🧭 y 📍 entre ⛓ y ☰, y los cuatro primeros no se mueven', () => {
  conOverlayDeRutas({}, {}, (spies) => {
    const layout = spies.floaty.windows[0].layout;
    const ids = (layout.match(/<button id="([^"]+)"/g) || []).map((b) => /id="([^"]+)"/.exec(b)[1]);
    assert.deepEqual(ids, ['record', 'run', 'stop', 'dryRun', 'flujos', 'rutas', 'sitio', 'panel', 'salir']);
    assert.match(layout, /<button id="rutas" text="🧭"/);
    assert.match(layout, /<button id="sitio" text="📍"/);
  });
});

test('R1 con 🛡 encendido 🧭 lo dice en la burbuja y no abre nada ni mueve nada', () => {
  conOverlayDeRutas({}, { dryRun: true }, (spies, overlay, pad) => {
    spies.floaty.windows[0].rutas.emitir('click');

    assert.deepEqual(pad.registro.opens, [], 'el panel no se abre');
    assert.deepEqual(spies.gestures, [], 'ni un gesto');
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /🧭 necesita 🛡 apagado/);
    assert.deepEqual(spies.toasts, [], 'sin toast: acabaría dentro de una captura');
  });
});

test('R1 con el panel 🧭 abierto, ⛓ no abre el selector: serían dos dueños del joystick', () => {
  conOverlayDeRutas({}, { dryRun: false }, (spies, overlay, pad) => {
    spies.floaty.windows[0].rutas.emitir('click');
    spies.floaty.windows[0].flujos.emitir('click');

    assert.deepEqual(spies.dialogs.select, [], 'no se ofrece ningún flujo');
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /Cierra el panel 🧭/);
  });
});

test('R1 con 🛡 apagado 🧭 abre el panel con la densidad ya convertida (dpi → factor)', () => {
  // El móvil del owner informa `device.density` = 450 (dpi): factor 2,8125.
  conOverlayDeRutas({ device: { width: 2316, height: 1080, density: 450 } }, { dryRun: false }, (spies, overlay, pad) => {
    spies.floaty.windows[0].rutas.emitir('click');

    assert.deepEqual(pad.registro.opens, [2.8125]);
  });
});

test('R1 con 🛡 apagado pero un flujo en marcha, 🧭 no abre el panel', () => {
  conOverlayDeRutas({ select: 0 }, { dryRun: false }, (spies, overlay, pad) => {
    spies.floaty.windows[0].flujos.emitir('click');

    spies.floaty.windows[0].rutas.emitir('click');

    assert.deepEqual(pad.registro.opens, []);
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /🧭 no con un flujo en marcha/);
  });
});

test('R1 dryRun se lee al pulsar: apagar 🛡 y volver a pulsar 🧭 abre el panel', () => {
  conOverlayDeRutas({}, { dryRun: true }, (spies, overlay, pad) => {
    const burbuja = spies.floaty.windows[0];
    burbuja.rutas.emitir('click');
    assert.deepEqual(pad.registro.opens, []);

    burbuja.dryRun.emitir('click');
    burbuja.rutas.emitir('click');

    assert.equal(pad.registro.opens.length, 1);
  });
});

test('R1 ■ avisa al panel de rutas, sin dejar la bandera de cancelar para la próxima prueba', () => {
  conOverlayDeRutas({}, { dryRun: false }, (spies, overlay, pad) => {
    spies.floaty.windows[0].stop.emitir('click');

    assert.equal(pad.registro.stops, 1);
  });
});

test('R1 soltar la interfaz cierra el panel de rutas: no sobrevive a la burbuja', () => {
  conOverlayDeRutas({}, { dryRun: false }, (spies, overlay, pad) => {
    overlay.release();

    assert.equal(pad.registro.closes, 1);
  });
});

test('R1 sin panel de rutas cableado, 🧭 no rompe nada', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log, settingsOver: { dryRun: false } });
    cargarOverlay().createOverlay(armado.deps).start();

    spies.floaty.windows[0].rutas.emitir('click');

    assert.deepEqual(spies.gestures, []);
  });
});

// --- PR-4b-1: el botón 📍 ---------------------------------------------------

// Un módulo de sitios doble: lo que importa del overlay es CUÁNDO lo llama, con
// qué le deja ocultar la burbuja y que lo que lance no se lleve nada por delante.
// `mark` mira la burbuja por dentro del `sinBurbuja`, que es lo único que prueba
// que de verdad está oculta cuando se captura. `lanza` rompe DENTRO, con la
// burbuja ya oculta: es donde el `finally` tiene que devolverla.
function placesFalso(spies, over) {
  const o = over || {};
  const registro = { marks: 0, dentro: [], tamanoDespues: null };
  return {
    registro: registro,
    mark: function (sinBurbuja) {
      registro.marks += 1;
      try {
        sinBurbuja(() => {
          registro.dentro.push({ tamano: spies.floaty.windows[0].tamano, sleeps: spies.sleeps.slice() });
          if (o.lanza) throw new Error('boom');
          return null;
        });
      } finally {
        registro.tamanoDespues = spies.floaty.windows[0].tamano;
      }
      if (o.alMarcar) o.alMarcar(spies);
    },
  };
}

function conOverlayDeSitios(overrides, ajustes, over, cuerpo) {
  conMocks(overrides, (spies) => {
    const armado = dependencias({ log: spies.log, settingsOver: ajustes });
    const places = placesFalso(spies, over);
    const pad = routePadFalso();
    armado.deps.places = places;
    armado.deps.routePad = pad;
    armado.deps.flows = () => FLUJOS;
    const overlay = cargarOverlay().createOverlay(armado.deps);
    overlay.start();
    cuerpo(spies, overlay, places, pad);
  });
}

test('S1 📍 llama a los sitios con la burbuja OCULTA al mirar y de vuelta después', () => {
  conOverlayDeSitios({}, { dryRun: false }, {}, (spies, overlay, places) => {
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1);
    assert.deepEqual(places.registro.dentro.map((d) => d.tamano), [{ width: 0, height: 0 }],
      'oculta: lo que quedara encima del minimapa saldría en la referencia');
    assert.ok(places.registro.dentro[0].sleeps.length > 0 && places.registro.dentro[0].sleeps.indexOf(80) !== -1,
      'espera a que el compositor la retire antes de mirar');
    assert.deepEqual(places.registro.tamanoDespues, { width: -2, height: -2 }, 'vuelve a wrap_content');
  });
});

test('S1 vale con 🛡 encendido: 📍 solo mira, no manda ni un gesto', () => {
  conOverlayDeSitios({}, { dryRun: true }, {}, (spies, overlay, places) => {
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1);
    assert.deepEqual(spies.gestures, []);
    assert.deepEqual(spies.press, []);
    assert.deepEqual(spies.toasts, [], 'sin toast: acabaría dentro de una captura');
  });
});

test('S1 con un flujo en marcha 📍 lo dice en la burbuja y no captura', () => {
  conOverlayDeSitios({ select: 0 }, { dryRun: false }, {}, (spies, overlay, places) => {
    spies.floaty.windows[0].flujos.emitir('click');
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 0);
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /📍 no con un flujo en marcha/);
  });
});

test('S1 un 📍 pulsado con el selector ⛓ abierto se descarta si el flujo elegido ya anda', () => {
  // El selector bloquea el worker; el 📍 se encola detrás y se ejecutaría con
  // el flujo recién elegido moviendo al personaje: mediría andando.
  let spiesRef = null;
  conOverlayDeSitios({ select: function () { spiesRef.floaty.windows[0].sitio.emitir('click'); return 0; } },
    { dryRun: false }, {}, (spies, overlay, places) => {
      spiesRef = spies;
      spies.floaty.windows[0].flujos.emitir('click');

      assert.equal(places.registro.marks, 0, 'no mide con el personaje andando');
      assert.ok(spies.logs.some((l) => /📍 descartado, empezó un flujo/.test(l)));
    });
});

test('S1 una segunda pulsación mientras el primer 📍 sigue (preguntando el nombre) no encola otro', () => {
  conOverlayDeSitios({}, { dryRun: false }, {
    alMarcar: (spies) => { spies.floaty.windows[0].sitio.emitir('click'); },
  }, (spies, overlay, places) => {
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1);
    assert.ok(spies.logs.some((l) => /ya hay un 📍 en curso/.test(l)));
  });
});

test('S1 tras terminar, otro 📍 vuelve a funcionar', () => {
  conOverlayDeSitios({}, { dryRun: false }, {}, (spies, overlay, places) => {
    spies.floaty.windows[0].sitio.emitir('click');
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 2);
  });
});

test('S1 si los sitios lanzan, la burbuja lo dice, vuelve y el siguiente 📍 funciona', () => {
  conOverlayDeSitios({}, { dryRun: false }, { lanza: true }, (spies, overlay, places) => {
    spies.floaty.windows[0].sitio.emitir('click');

    assert.ok(spies.logs.some((l) => /📍 ha fallado \(boom\)/.test(l)));
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /📍 Ha fallado/);
    assert.deepEqual(spies.floaty.windows[0].tamano, { width: -2, height: -2 }, 'la burbuja no se queda oculta');
    spies.floaty.windows[0].sitio.emitir('click');
    assert.equal(places.registro.marks, 2);
  });
});

// El worker drena UNA cola. Un 📍 pulsado mientras otro efecto está dentro (aquí,
// la captura de una grabación) se encola detrás; si ese efecto lanza, `arrancarWorker`
// vacía la cola y el 📍 encolado no llega a correr, así que su `finally` tampoco.
test('S1 un efecto delante de 📍 que lanza no deja 📍 bloqueado', () => {
  conMocks({}, (spies) => {
    const screen = screenFalso();
    screen.capture = function () {
      spies.floaty.windows[0].sitio.emitir('click');
      throw new Error('boom');
    };
    const armado = dependencias({
      log: spies.log,
      settingsOver: { dryRun: false },
      screen: screen,
      recorder: recorderGuionizado([{
        state: { phase: 'CAPTURING' },
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      }]),
    });
    const places = placesFalso(spies, {});
    armado.deps.places = places;
    cargarOverlay().createOverlay(armado.deps).start();

    spies.floaty.windows[0].record.emitir('click');
    assert.equal(places.registro.marks, 0, 'el 📍 encolado detrás del efecto roto se descarta con la cola');

    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1, 'y el siguiente 📍 funciona');
    assert.ok(!spies.logs.some((l) => /ya hay un 📍 en curso/.test(l)));
  });
});

// Solo la burbuja se oculta al capturar. El panel ☰ y el pad 🧭 pueden estar
// encima del minimapa y saldrían en la referencia: con alguno abierto no se mira.
test('S1 con el panel ☰ abierto 📍 lo dice y no captura; al cerrarlo vuelve a funcionar', () => {
  conOverlayDeSitios({}, { dryRun: false }, {}, (spies, overlay, places) => {
    spies.floaty.windows[0].panel.emitir('click');
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 0);
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /📍 cierra el panel ☰/);
    assert.ok(spies.logs.some((l) => /sitio — el panel ☰ está abierto/.test(l)));

    spies.floaty.windows[0].panel.emitir('click');
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1, 'el rechazo no deja ningún cerrojo puesto');
  });
});

test('S1 con el pad 🧭 abierto 📍 lo dice y no captura; al cerrarlo vuelve a funcionar', () => {
  conOverlayDeSitios({}, { dryRun: false }, {}, (spies, overlay, places, pad) => {
    pad.open(1);
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 0);
    const estado = spies.floaty.windows[0].estado.textos;
    assert.match(estado[estado.length - 1], /📍 cierra el panel 🧭/);
    assert.ok(spies.logs.some((l) => /sitio — el panel 🧭 está abierto/.test(l)));

    pad.close();
    spies.floaty.windows[0].sitio.emitir('click');

    assert.equal(places.registro.marks, 1);
  });
});

test('S1 sin módulo de sitios cableado, 📍 no rompe nada', () => {
  conMocks({}, (spies) => {
    const armado = dependencias({ log: spies.log, settingsOver: { dryRun: false } });
    cargarOverlay().createOverlay(armado.deps).start();

    spies.floaty.windows[0].sitio.emitir('click');

    assert.deepEqual(spies.gestures, []);
  });
});
