'use strict';

// La tercera sonda busca lo que desbloquearía el repositorio entero: una forma
// de capturar más de una vez por concesión. Su valor está en distinguir la
// variante que lo arregla de las que no, así que eso es lo que se prueba.

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-oneshot.js');

function imagen() {
  return { getWidth: () => 2316, getHeight: () => 1080 };
}

// `arreglaOneShot` dice qué variante, si alguna, hace que la captura repetida
// funcione: 'setOneShot', 'opciones' o null (ninguna, como el móvil de hoy).
function correrSonda(arreglaOneShot, extras) {
  const o = extras || {};
  const lineas = [];
  const originales = {
    log: console.log, auto: globalThis.auto, images: globalThis.images,
    device: globalThis.device, sleep: globalThis.sleep,
  };

  // El doble modela lo que hace Android 14, que es lo único que importa: con el
  // modo «una captura por montaje» encendido, la SEGUNDA captura sobre la misma
  // proyección lanza. Pedir la proyección otra vez empieza una nueva y vuelve a
  // permitir una.
  let montaYDesmonta = true;
  let capturasDeEstaProyeccion = 0;
  const api = {
    oneShot: true,
    requestScreenCapture: function (opciones) {
      if (arreglaOneShot === 'opciones' && opciones && opciones.oneShot === false) montaYDesmonta = false;
      capturasDeEstaProyeccion = 0;
      return true;
    },
    captureScreen: function () {
      if (montaYDesmonta && capturasDeEstaProyeccion >= 1) {
        throw new Error('Don\'t take multiple captures by invoking'
          + ' MediaProjection#createVirtualDisplay multiple times on the same instance.\ntraza');
      }
      capturasDeEstaProyeccion += 1;
      return imagen();
    },
  };
  if (o.conSetOneShot !== false) {
    api.setOneShot = function (valor) {
      if (arreglaOneShot === 'setOneShot' && valor === false) montaYDesmonta = false;
      return true;
    };
  }

  globalThis.auto = { waitFor: () => {}, service: o.service === undefined ? {} : o.service };
  globalThis.device = { release: '14', sdkInt: 34 };
  globalThis.sleep = () => {};
  globalThis.images = api;
  console.log = (mensaje) => { lineas.push(String(mensaje)); };
  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } finally {
    console.log = originales.log;
    globalThis.auto = originales.auto;
    globalThis.images = originales.images;
    globalThis.device = originales.device;
    globalThis.sleep = originales.sleep;
  }
  return lineas;
}

function variante(lineas, etiqueta) {
  const linea = lineas.filter((l) => l.indexOf('[' + etiqueta + ']') !== -1)[0];
  return linea === undefined ? '(no medida)' : linea;
}

test('oneshot: si `setOneShot(false)` arregla la captura repetida, se ve en el reparto', () => {
  const lineas = correrSonda('setOneShot');

  assert.match(variante(lineas, 'tal cual, sin tocar nada'), /1\/5/,
    'el modo que monta y desmonta por captura: exactamente lo medido en el móvil');
  assert.match(variante(lineas, 'con setOneShot(false)'), /5\/5/,
    'y la variante que lo arregla se distingue sola, que es para lo que existe la sonda');
});

test('oneshot: si no lo arregla nada, ninguna variante pasa de una', () => {
  const lineas = correrSonda(null);

  assert.match(variante(lineas, 'tal cual, sin tocar nada'), /1\/5/,
    'la concesión da una y se acabó');
  assert.match(variante(lineas, 'con setOneShot(false)'), /0\/5/,
    'esa variante no vuelve a pedir la proyección: sobre la ya gastada no cabe ninguna');
  assert.match(variante(lineas, 'tras pedirla con {oneShot:false}'), /1\/5/,
    'esta sí la re-pide, así que vuelve a caber exactamente una');
});

test('oneshot: sin `setOneShot` en esta versión, se dice y se sigue', () => {
  const lineas = correrSonda('opciones', { conSetOneShot: false });

  assert.ok(lineas.some((l) => /no hay `setOneShot` que llamar/.test(l)),
    'que una vía no exista es un dato, no un motivo para no medir las otras');
  assert.match(variante(lineas, 'tras pedirla con {oneShot:false}'), /5\/5/);
});

test('oneshot: informa de la vía cruda del servicio de accesibilidad', () => {
  const conTake = correrSonda(null, { service: { takeScreenshot: () => {} } });
  assert.ok(conTake.some((l) => /auto\.service\.takeScreenshot = function/.test(l)),
    'si el servicio crudo la expone, hay una vía sin proyección que explorar');

  const sinTake = correrSonda(null);
  assert.ok(sinTake.some((l) => /auto\.service\.takeScreenshot = \(no existe\)/.test(l)));
});
