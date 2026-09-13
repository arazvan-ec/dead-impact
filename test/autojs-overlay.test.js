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
