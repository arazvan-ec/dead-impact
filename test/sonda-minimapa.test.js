'use strict';

// La sonda del minimapa decide si «ir a un sitio» (PR-4b) es posible. Se
// prueba que corre de punta a punta en Node, que anda el cuadrado con el
// gesto medido (borde rápido y mantener), y que convierte lo que encuentra en
// la posición del personaje con el signo correcto.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-minimapa.js');
const CLAVES = ['images', 'files', 'toast', 'sleep', 'exit', 'gesture'];

function correrSonda(opciones) {
  const o = opciones || {};
  const reg = { gestos: [], guardadas: [], escrito: null, buscados: 0 };
  const previos = {};
  CLAVES.forEach((k) => { previos[k] = globalThis[k]; });
  const logPrevio = console.log;
  function img() { return { recycle: () => {} }; }
  globalThis.images = {
    requestScreenCapture: (op) => { reg.opciones = op; return true; },
    captureScreen: () => img(),
    copy: () => img(),
    clip: () => img(),
    // Simula que el personaje subió 21 px de minimapa: el trozo (30, 60)
    // aparece en la referencia en (30, 39).
    findImage: (ref, trozo, opciones) => { reg.buscados += 1; reg.opcionesBusqueda = opciones; return o.sinSuelo ? null : { x: 30, y: 39 }; },
    save: (imagen, ruta, formato) => { reg.guardadas.push({ ruta, formato }); return true; },
  };
  globalThis.files = {
    join: (...p) => p.join('/'),
    getSdcardPath: () => '/sdcard',
    ensureDir: () => true,
    write: (ruta, texto) => { reg.escrito = { ruta, texto }; },
  };
  globalThis.toast = () => {};
  globalThis.sleep = () => {};
  globalThis.exit = () => { throw new Error('exit'); };
  globalThis.gesture = (...args) => { reg.gestos.push(args); return true; };
  console.log = () => {};
  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } catch (e) {
    reg.error = e;
  } finally {
    CLAVES.forEach((k) => { if (previos[k] === undefined) delete globalThis[k]; else globalThis[k] = previos[k]; });
    console.log = logPrevio;
  }
  return reg;
}

test('anda el cuadrado: cuatro pasos de 800 ms, cada uno al borde y manteniendo', () => {
  const reg = correrSonda();
  assert.equal(reg.error, undefined);
  assert.deepEqual(reg.opciones, { oneShot: false });
  assert.equal(reg.gestos.length, 4);
  const bordes = reg.gestos.map((g) => g[2]);
  assert.deepEqual(bordes, [[367, 651], [497, 781], [367, 911], [237, 781]]);
  reg.gestos.forEach((g) => {
    assert.equal(g[0], 800);
    assert.ok(g.length > 20, 'sin vaivén en el borde no anda (medido con sonda-caminar)');
  });
});

test('convierte lo encontrado en la posición del personaje: subir es y negativa', () => {
  const reg = correrSonda();
  assert.match(reg.escrito.texto, /1 arriba 800 ms · gesto true · trozo 1 → \(0, -21\)/);
});

test('busca a resolución completa (level 0): la búsqueda gruesa podría perder el sitio', () => {
  const reg = correrSonda();
  assert.deepEqual(reg.opcionesBusqueda, { threshold: 0.7, level: 0 });
});

test('guarda en JPG la referencia y pantalla + minimapa de cada tramo', () => {
  const reg = correrSonda();
  assert.equal(reg.guardadas.length, 2 + 4 * 2);
  assert.ok(reg.guardadas.every((g) => g.formato === 'jpg' && g.ruta.endsWith('.jpg')));
});

test('si no localiza, lo dice en vez de inventar una posición', () => {
  const reg = correrSonda({ sinSuelo: true });
  assert.match(reg.escrito.texto, /no localizado/);
});
