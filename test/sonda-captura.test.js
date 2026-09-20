'use strict';

// La sonda de captura decide si este repositorio puede dejar de depender de
// MediaProjection, así que su veredicto se prueba igual que el de la otra. La
// lección de la primera sigue fresca: un instrumento que se equivoca en el
// único dato que existe para dar es peor que no tenerlo.

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-captura.js');

function imagen(ancho, alto) {
  return { getWidth: () => ancho, getHeight: () => alto };
}

// `over` decide qué hace cada candidato: una función que devuelve imagen, que
// devuelve vacío o que lanza.
function correrSonda(over) {
  const o = over || {};
  const lineas = [];
  const originales = {
    log: console.log,
    auto: globalThis.auto,
    images: globalThis.images,
    toast: globalThis.toast,
    sleep: globalThis.sleep,
    currentPackage: globalThis.currentPackage,
  };
  const nada = () => null;
  globalThis.auto = {
    waitFor: () => {},
    takeScreenshot: o.takeScreenshot || nada,
    captureScreen: o.autoCaptureScreen || nada,
  };
  globalThis.images = { captureScreen: o.imagesCaptureScreen || nada };
  globalThis.toast = () => {};
  globalThis.sleep = () => {};
  globalThis.currentPackage = () => 'games.synthez.zombie.survival.multiplayer';
  console.log = (mensaje) => { lineas.push(String(mensaje)); };
  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } finally {
    console.log = originales.log;
    globalThis.auto = originales.auto;
    globalThis.images = originales.images;
    globalThis.toast = originales.toast;
    globalThis.sleep = originales.sleep;
    globalThis.currentPackage = originales.currentPackage;
  }
  return lineas;
}

function veredicto(lineas) {
  const linea = lineas.filter((l) => l.indexOf('veredicto') !== -1)[0];
  return linea === undefined ? '(sin veredicto)' : linea;
}

test('captura: si la accesibilidad sabe capturar, el veredicto lo dice', () => {
  const lineas = correrSonda({ takeScreenshot: () => imagen(2316, 1080) });

  assert.match(veredicto(lineas), /HAY CAPTURA SIN PROYECCIÓN/,
    `es el hallazgo que desbloquearía el repositorio: ${lineas.join(' | ')}`);
  assert.match(veredicto(lineas), /auto\.takeScreenshot \(5\/5\)/,
    'con cuántas de cuántas: una que solo funciona la primera vez no sirve igual');
  assert.ok(lineas.some((l) => /2316x1080/.test(l)), 'y con las dimensiones, que prueban que hay imagen');
});

test('captura: solo `images.captureScreen` NO cuenta como captura sin proyección', () => {
  const lineas = correrSonda({ imagesCaptureScreen: () => imagen(2316, 1080) });

  assert.match(veredicto(lineas), /SOLO MEDIAPROJECTION/,
    'esa es justo la vía que depende de la proyección: contarla sería el falso positivo');
});

test('captura: lo que lanza se cuenta como fallo y no tumba la sonda', () => {
  const lineas = correrSonda({
    takeScreenshot: () => { throw new Error('takeScreenshot is not a function'); },
    autoCaptureScreen: () => { throw new Error('java.lang.SecurityException: no projection\nen otra línea'); },
  });

  assert.match(veredicto(lineas), /SOLO MEDIAPROJECTION/);
  assert.ok(lineas.some((l) => /takeScreenshot is not a function/.test(l)),
    'el motivo importa: «no existe» y «existe y falla» piden cosas distintas');
  assert.ok(lineas.every((l) => l.indexOf('en otra línea') === -1),
    'la traza de Android se recorta: con ella entera el log del móvil no se lee');
});

test('captura: éxito parcial se cuenta como parcial', () => {
  let quedan = 2;
  const lineas = correrSonda({ takeScreenshot: () => (quedan-- > 0 ? imagen(2316, 1080) : null) });

  assert.match(veredicto(lineas), /HAY CAPTURA SIN PROYECCIÓN/);
  assert.match(veredicto(lineas), /\(2\/5\)/,
    'Android limita la captura por accesibilidad: saber el ritmo decide el scanIntervalMs');
});
