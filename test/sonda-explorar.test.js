'use strict';

// La sonda exploradora sustituye a los vídeos del owner: anda sola y guarda el
// minimapa. Se prueba que corre, que anda la espiral con el gesto medido, que
// deja un tramo al chocar y que guarda lo que hace falta para coser el mapa.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-explorar.js');
const CLAVES = ['images', 'files', 'toast', 'sleep', 'exit', 'gesture'];

function correrSonda(opciones) {
  const o = opciones || {};
  const reg = { gestos: [], guardadas: [], escrito: null };
  const previos = {};
  CLAVES.forEach((k) => { previos[k] = globalThis[k]; });
  const logPrevio = console.log;
  let busquedas = 0;
  function img() { return { recycle: () => {} }; }
  globalThis.images = {
    requestScreenCapture: () => true,
    captureScreen: () => img(),
    copy: () => img(),
    clip: () => img(),
    findImage: () => {
      busquedas += 1;
      if (o.choca && o.choca(busquedas)) return { x: 30, y: 60 };     // no se movió
      if (o.resbala && o.resbala(busquedas)) return { x: 30 + 12, y: 60 };  // de lado, sin avanzar
      // Anduvo 17 px en la dirección del último gesto (su punto de borde).
      const g = reg.gestos[reg.gestos.length - 1];
      const dx = Math.sign(g[2][0] - 367);
      const dy = Math.sign(g[2][1] - 781);
      return { x: 30 + dx * 17, y: 60 + dy * 17 };
    },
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

test('anda la espiral entera (1,1,2,2,…,8,8 pasos) con el gesto que anda', () => {
  const reg = correrSonda();
  assert.equal(reg.error, undefined);
  assert.equal(reg.gestos.length, 2 * (1 + 2 + 3 + 4 + 5 + 6 + 7 + 8));
  reg.gestos.forEach((g) => {
    assert.equal(g[0], 600);
    assert.ok(g.length > 20, 'borde y mantener: sin vaivén no anda (sonda-caminar)');
  });
  assert.deepEqual(reg.gestos.slice(0, 4).map((g) => g[2]), [[367, 651], [497, 781], [367, 911], [367, 911]]);
});

test('guarda un minimapa por paso y la pantalla cada tres, en JPG', () => {
  const reg = correrSonda();
  const minis = reg.guardadas.filter((g) => /\/m\d{3}\.jpg$/.test(g.ruta));
  const pantallas = reg.guardadas.filter((g) => /\/p\d{3}\.jpg$/.test(g.ruta));
  assert.equal(minis.length, 1 + 72);
  assert.equal(pantallas.length, 1 + 24);
  assert.ok(reg.guardadas.every((g) => g.formato === 'jpg'));
  assert.match(reg.escrito.texto, /terminado: 72 pasos/);
});

test('si un paso no mueve el minimapa, deja ese tramo y sigue con el siguiente', () => {
  // El paso 3 (tramo 3, abajo, primero de dos) choca: el segundo paso de ese
  // tramo no se da.
  const reg = correrSonda({ choca: (n) => n === 3 });
  assert.equal(reg.gestos.length, 72 - 1);
  assert.match(reg.escrito.texto, /paso 3 · tramo 3 abajo · gesto true · \(0, 0\) · CHOCADO/);
});

test('resbalar de lado contra una pared también es chocar: cuenta el avance en la dirección del tramo', () => {
  // Paso 3: tramo 3, abajo. Se mueve 12 px a la derecha y 0 hacia abajo.
  const reg = correrSonda({ resbala: (n) => n === 3 });
  assert.equal(reg.gestos.length, 72 - 1);
  assert.match(reg.escrito.texto, /paso 3 · tramo 3 abajo · gesto true · \(12, 0\) · CHOCADO/);
});
