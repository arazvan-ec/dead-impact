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
    assert.equal(spies.floaty.checkPermission, 1, 'el permiso se comprueba ANTES de crear nada');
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
    assert.equal(spies.floaty.checkPermission, 1,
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
    COMANDOS.forEach((id) => { burbuja.emitir(id); });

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

    spies.floaty.windows[0].emitir('panel');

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

    burbuja.emitir('run');
    assert.equal(overlay.isRunning(), true);
    assert.equal(overlay.isCancelled(), false, 'un run nuevo nace sin cancelar');

    burbuja.emitir('stop');
    assert.equal(overlay.isCancelled(), true, '■ es la llave de `isCancelled` del watcher');
    assert.equal(overlay.isRunning(), false);

    burbuja.emitir('run');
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

      assert.deepEqual(estado.textos, ['SCAN 0.81', 'TAP 640,1200'],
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
  spies.floaty.windows[0].emitir('record');
  return { overlay: overlay, armado: armado, picker: spies.floaty.rawWindows[0] };
}

test('D3 ● abre el picker a pantalla completa y táctil, y arranca la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    assert.equal(spies.floaty.rawWindows.length, 1, 'el picker es una floaty.rawWindow');
    assert.deepEqual(sesion.picker.tamano, { width: -1, height: -1 },
      'setSize(-1,-1): a pantalla completa, o el juego recibe los toques de fuera');
    assert.equal(sesion.picker.touchable, true,
      'setTouchable(true) es LA salvaguarda «grabar nunca pulsa»');
    assert.equal(recorder.registro.inits, 1);
    assert.deepEqual(recorder.registro.eventos, [{ type: 'START' }]);
  });
});

test('D3 ● dos veces no abre un segundo picker', () => {
  conMocks({}, (spies) => {
    const sesion = grabando(spies, {});
    spies.floaty.windows[0].emitir('record');
    assert.equal(spies.floaty.rawWindows.length, 1);
  });
});

test('D3 el MotionEvent de Android se traduce a eventos PUROS antes de la máquina', () => {
  conMocks({}, (spies) => {
    const recorder = recorderGuionizado([{ state: { phase: 'PICK_TRIGGER' } }]);
    const sesion = grabando(spies, { recorder: recorder });

    sesion.picker.emitir('touch', motionEvent(ACTION_DOWN, 120, 340));
    sesion.picker.emitir('touch', motionEvent(ACTION_MOVE, 300, 700));
    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 504, 772));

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

    sesion.picker.emitir('touch', { vista: 'lienzo' }, motionEvent(ACTION_DOWN, 10, 20));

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

    sesion.picker.emitir('touch', motionEvent(ACTION_CANCEL, 5, 5));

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

    sesion.picker.emitir('cancelar');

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
    sesion.picker.emitir('cancelar');

    spies.floaty.windows[0].emitir('record');

    assert.equal(spies.floaty.rawWindows.length, 2);
    assert.equal(spies.floaty.rawWindows[1].cerrada, false);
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
  picker.emitir('touch', motionEvent(ACTION_DOWN, 672, 1344));
  picker.emitir('touch', motionEvent(ACTION_MOVE, 900, 1600));
  picker.emitir('touch', motionEvent(ACTION_UP, 1056, 1776));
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
    assert.equal(tipos[0], 'threads.start',
      `lo primero que hace el handler es encolar, no trabajar: ${tipos.join(',')}`);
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

    sesion.picker.emitir('touch', motionEvent(ACTION_DOWN, 1, 1));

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

    sesion.picker.emitir('touch', motionEvent(ACTION_DOWN, 1, 1));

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

    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 2, 2));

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
  sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));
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
      { type: 'NAME_REJECTED', reason: 'repo-conflict' },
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
  sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));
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
    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));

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

    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));

    const temporal = storeFs.registro.plantillas[0].ruta;
    assert.deepEqual(spies.files.moves, [{ origen: temporal, destino: entry.template }],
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

    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));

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

    sesion.picker.emitir('touch', motionEvent(ACTION_UP, 1, 1));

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

      spies.floaty.rawWindows[0].emitir('touch', motionEvent(ACTION_UP, 1, 1));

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
  spies.floaty.windows[0].emitir('panel');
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

test('panel: ☰ dos veces lo oculta', () => {
  conMocks({}, (spies) => {
    const sesion = conPanel(spies, {});
    spies.floaty.windows[0].emitir('panel');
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
