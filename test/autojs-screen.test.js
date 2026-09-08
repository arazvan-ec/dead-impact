'use strict';

// `src/autojs/screen.js` toca globals de AutoJS6: en Node solo se ejecuta con
// los globals falsos de `test/mocks/autojs-globals.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const RUTA_SCREEN = path.join(__dirname, '..', 'src', 'autojs', 'screen.js');

function cargarScreen() {
  delete require.cache[require.resolve(RUTA_SCREEN)];
  return require(RUTA_SCREEN);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

const TARGET = { template: 'assets/templates/close-loot-bag@1080x2400.png', threshold: 0.85 };
const REGION = [100, 200, 300, 400];

// --- capture ---------------------------------------------------------------

test('capture devuelve el frame que da AutoJS6', () => {
  const frame = mocks.crearImagen({ width: 8, height: 8, nombre: 'frame' });
  conMocks({ captureScreen: () => frame }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.capture(), frame);
    assert.equal(spies.images.captureScreen, 1);
  });
});

test('capture propaga null: un frame perdido no es un error', () => {
  conMocks({ captureScreen: () => null }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.capture(), null);
  });
});

// --- match -----------------------------------------------------------------

test('match devuelve el mejor candidato del motor, sin aplicar el umbral del target', () => {
  const mejor = { point: { x: 640, y: 1200 }, similarity: 0.62 };
  const peor = { point: { x: 10, y: 20 }, similarity: 0.51 };
  conMocks({
    matchTemplate: () => mocks.crearResultado([peor, mejor]),
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });

    const resultado = screen.match(frame, TARGET, REGION);

    assert.deepEqual(resultado, { point: { x: 640, y: 1200 }, similarity: 0.62 },
      'devuelve el mejor candidato aunque 0.62 < threshold 0.85: el umbral es política de la máquina');
  });
});

test('match pasa la región tal cual y pide un solo candidato con un suelo por debajo de cualquier umbral', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);

    assert.equal(spies.images.matchTemplate.length, 1);
    const opciones = spies.images.matchTemplate[0].options;
    assert.deepEqual(opciones.region, REGION, 'la región llega ya escalada, sin tocar');
    assert.equal(opciones.max, 1, 'solo interesa el mejor candidato');
    assert.ok(opciones.threshold > 0 && opciones.threshold < TARGET.threshold,
      `el suelo del motor (${opciones.threshold}) debe quedar por debajo del umbral del target`);
  });
});

test('match sin candidatos devuelve null', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION), null);
  });
});

test('match sin región no manda el campo region al motor', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, null);
    assert.equal('region' in spies.images.matchTemplate[0].options, false);
  });
});

test('plantilla ausente: error explícito, no un match silencioso', () => {
  conMocks({ read: () => null, matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.throws(
      () => screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION),
      /plantilla ausente/i,
    );
    assert.match(String(spies.images.read[0]), /close-loot-bag@1080x2400\.png$/);
  });
});

test('la plantilla se lee una sola vez por ruta, aunque se busque en cada frame', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    for (let i = 0; i < 5; i += 1) {
      screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);
    }
    assert.deepEqual(spies.images.read, [TARGET.template], 'images.read una vez, no cinco');
    assert.equal(spies.images.matchTemplate.length, 5);
  });
});

test('dos targets con plantillas distintas se cachean por separado', () => {
  const otro = { template: 'assets/templates/otro@1080x2400.png', threshold: 0.9 };
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });
    screen.match(frame, TARGET, REGION);
    screen.match(frame, otro, REGION);
    screen.match(frame, TARGET, REGION);
    assert.deepEqual(spies.images.read, [TARGET.template, otro.template]);
  });
});

// --- release ---------------------------------------------------------------

test('release recicla cada plantilla UNA vez y jamás un frame de captureScreen', () => {
  const plantillas = {};
  const frame = mocks.crearImagen({ width: 8, height: 8, nombre: 'frame' });
  conMocks({
    captureScreen: () => frame,
    read: (ruta) => {
      plantillas[ruta] = mocks.crearImagen({ width: 4, height: 4, nombre: ruta });
      return plantillas[ruta];
    },
    matchTemplate: () => mocks.crearResultado([]),
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.capture();
    screen.match(frame, TARGET, REGION);
    screen.match(frame, TARGET, REGION);

    screen.release();
    screen.release();

    assert.equal(plantillas[TARGET.template].recycleCount, 1, 'la plantilla se recicla exactamente una vez');
    assert.equal(frame.recycleCount, 0, 'un frame de captureScreen NUNCA se recicla');
  });
});

test('tras release, un match vuelve a leer la plantilla en vez de usar una reciclada', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });
    screen.match(frame, TARGET, REGION);
    screen.release();
    screen.match(frame, TARGET, REGION);
    assert.deepEqual(spies.images.read, [TARGET.template, TARGET.template]);
  });
});
