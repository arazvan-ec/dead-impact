'use strict';

// `src/autojs/store-fs.js` toca globals de AutoJS6 (`files`, `images`): en Node
// solo se ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// El FS del doble se comporta como el del móvil en lo que aquí importa:
// `files.read` de un fichero ausente LANZA, y una ruta relativa y la misma bajo
// `files.cwd()` son EL MISMO fichero. Las dos cosas están cubiertas abajo
// porque son justo las que hacen fácil implementar mal `loadDevice`.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const fixtures = require('./fixtures.js');

const RUTA_STORE_FS = path.join(__dirname, '..', 'src', 'autojs', 'store-fs.js');

function cargarStoreFs() {
  delete require.cache[require.resolve(RUTA_STORE_FS)];
  return require(RUTA_STORE_FS);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

// La ruta de la capa device tal y como la declara `settings.deviceStorePath`:
// relativa, que es la forma en la que la recibirá el adaptador en el móvil.
const RUTA = 'data/targets.json';

// --- loadDevice: el fichero no existe --------------------------------------

test('loadDevice: un fichero que no existe es un store vacío, no un error', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), {});
  });
});

test('loadDevice: el fichero ausente se detecta sin dejar que `files.read` lance', () => {
  // El doble lanza en `read` si el fichero no está, igual que el móvil. Que
  // este caso no lance es la mitad del contrato; la otra mitad es que no se
  // llegue a leer a ciegas, que es lo que lo hace robusto y no casual.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.doesNotThrow(() => store.loadDevice(RUTA));
    assert.deepEqual(spies.files.exists, [RUTA], 'tiene que preguntar por exists');
  });
});

// --- loadDevice: contenido que no sirve ------------------------------------

test('loadDevice: JSON inválido devuelve {} y lo registra, sin lanzar', () => {
  const roto = '{"bolsa-de-loot": {"mode": "detect"';
  conMocks({ files: { 'data/targets.json': roto } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    let cargado;
    assert.doesNotThrow(() => { cargado = store.loadDevice(RUTA); });
    assert.deepEqual(cargado, {});
    assert.equal(spies.logs.length, 1, 'un JSON roto tiene que dejar rastro');
    assert.match(spies.logs[0], /data\/targets\.json/);
  });
});

test('loadDevice: un texto que NO es un objeto devuelve {} y lo registra', () => {
  // `JSON.parse` acepta estos cuatro sin rechistar, y los cuatro dejarían al
  // resto del sistema iterando sobre algo que no es un mapa de targets.
  const noObjetos = ['null', '[]', '42', '"bolsa-de-loot"', 'true'];

  noObjetos.forEach((texto) => {
    conMocks({ files: { 'data/targets.json': texto } }, (spies) => {
      const store = cargarStoreFs().createStoreFs({ log: spies.log });

      let cargado;
      assert.doesNotThrow(() => { cargado = store.loadDevice(RUTA); }, `no debe lanzar con ${texto}`);
      assert.deepEqual(cargado, {}, `${texto} no es un mapa de targets`);
      assert.equal(spies.logs.length, 1, `${texto} tiene que dejar rastro`);
    });
  });
});

test('loadDevice: un fichero vacío no lanza y devuelve {}', () => {
  conMocks({ files: { 'data/targets.json': '' } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), {});
  });
});

// --- loadDevice: el camino bueno -------------------------------------------

test('loadDevice: un store válido se devuelve entero, con todos sus campos', () => {
  const entrada = fixtures.entradaGrabada();
  const contenido = JSON.stringify({ 'bolsa-de-loot': entrada }, null, 2);

  conMocks({ files: { 'data/targets.json': contenido } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), { 'bolsa-de-loot': entrada });
    assert.deepEqual(spies.logs, [], 'el camino bueno no registra nada');
  });
});

test('loadDevice: la ruta relativa y la misma bajo `cwd()` son el mismo store', () => {
  // El móvil resuelve lo relativo contra `files.cwd()`. Que el adaptador no
  // normalice por su cuenta es lo que hace que `settings.deviceStorePath` y una
  // ruta absoluta apunten a la misma entrada, y no a dos stores distintos.
  const entrada = fixtures.entradaGrabada();
  const contenido = JSON.stringify({ 'bolsa-de-loot': entrada }, null, 2);

  conMocks({ cwd: '/sdcard/dead-impact', files: { 'data/targets.json': contenido } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(
      store.loadDevice('/sdcard/dead-impact/data/targets.json'),
      store.loadDevice(RUTA),
    );
  });
});
