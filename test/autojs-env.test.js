'use strict';

// `src/autojs/env.js` toca globals de AutoJS6, así que en Node solo se ejecuta
// con los globals falsos de `test/mocks/autojs-globals.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const RUTA_ENV = path.join(__dirname, '..', 'src', 'autojs', 'env.js');

// `env.js` lee los globals en cada llamada, no al requerirse, pero el require
// se hace dentro de cada test para que el módulo nunca se cargue sin mocks.
function cargarEnv() {
  delete require.cache[require.resolve(RUTA_ENV)];
  return require(RUTA_ENV);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

test('ensureReady espera al servicio de accesibilidad antes de nada', () => {
  conMocks({}, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.equal(spies.auto.waitFor, 1, 'auto.waitFor() debe invocarse');
  });
});

test('con permiso de captura concedido devuelve la resolución del dispositivo', () => {
  conMocks({ requestScreenCapture: true, device: { width: 1440, height: 3200 } }, (spies) => {
    const resultado = cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.deepEqual(resultado, { deviceRes: { width: 1440, height: 3200 } });
    assert.equal(spies.images.requestScreenCapture, 1);
  });
});

test('con permiso denegado avisa por toast y devuelve null, sin reintentar', () => {
  conMocks({ requestScreenCapture: false }, (spies) => {
    const avisos = [];
    const resultado = cargarEnv().ensureReady({
      toast: (mensaje) => avisos.push(mensaje),
      log: spies.log,
    });
    assert.equal(resultado, null, 'sin permiso de captura no hay entorno utilizable');
    assert.equal(spies.images.requestScreenCapture, 1, 'exactamente un intento, sin reintento');
    assert.equal(avisos.length, 1, 'el usuario tiene que enterarse por toast');
    assert.match(avisos[0], /captura/i);
  });
});

test('el permiso se pide una sola vez por llamada aunque el global mienta con undefined', () => {
  conMocks({ requestScreenCapture: () => undefined }, (spies) => {
    const resultado = cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.equal(resultado, null, 'cualquier valor falsy es denegación');
    assert.equal(spies.images.requestScreenCapture, 1);
  });
});

test('registra por log lo que ha resuelto, para poder depurar el arranque', () => {
  conMocks({ device: { width: 1080, height: 2400 } }, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.ok(spies.logs.length > 0, 'el arranque debe dejar rastro en el log');
    assert.ok(
      spies.logs.some((linea) => /1080/.test(String(linea)) && /2400/.test(String(linea))),
      `el log debe incluir la resolución resuelta; fue: ${JSON.stringify(spies.logs)}`,
    );
  });
});
