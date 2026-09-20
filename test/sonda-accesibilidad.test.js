'use strict';

// La sonda de `tools/` no es parte del runtime, pero su veredicto SÍ decide el
// diseño del repositorio, así que se prueba como todo lo demás. El 2026-09-20
// dijo «HAY INTERFAZ LEGIBLE» sobre un árbol de seis contenedores vacíos y una
// superficie de Unity: contaba como texto el centinela '(vacío)' que devuelve
// su propio ayudante de lecturas protegidas. Un instrumento que se equivoca en
// el único dato que existe para dar es peor que no tenerlo.

const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-accesibilidad.js');

// El árbol REAL del móvil del owner, tal y como lo imprimió la sonda: siete
// nodos, seis contenedores sin nada y la superficie de Unity con su rótulo
// fijo. Es la fixture que fija el veredicto correcto.
function arbolDeUnity() {
  const superficie = hoja('android.view.SurfaceView', '', 'Game view');
  return caja('android.widget.FrameLayout', [
    caja('android.widget.LinearLayout', [
      caja('android.widget.FrameLayout', [
        caja('android.widget.FrameLayout', [
          caja('android.widget.FrameLayout', [superficie]),
        ]),
      ]),
    ]),
    caja('android.widget.FrameLayout', []),
  ]);
}

function caja(clase, hijos) {
  return nodo(clase, null, null, hijos, false);
}

function hoja(clase, texto, desc) {
  return nodo(clase, texto, desc, [], false);
}

function nodo(clase, texto, desc, hijos, clicable) {
  return {
    className: () => clase,
    text: () => texto,
    desc: () => desc,
    clickable: () => clicable,
    bounds: () => 'Rect(0, 0 - 2316, 1080)',
    childCount: () => hijos.length,
    child: (i) => hijos[i],
  };
}

// La sonda es un SCRIPT, no un módulo: se ejecuta al requerirla. Se le montan
// los globals de AutoJS6 que usa, se le captura la consola y se le tira la
// caché para poder correrla más de una vez.
function correrSonda(raiz) {
  const lineas = [];
  const originales = {
    log: console.log,
    auto: globalThis.auto,
    toast: globalThis.toast,
    sleep: globalThis.sleep,
    currentPackage: globalThis.currentPackage,
    currentActivity: globalThis.currentActivity,
  };
  globalThis.auto = { waitFor: () => {}, root: raiz };
  globalThis.toast = () => {};
  globalThis.sleep = () => {};
  globalThis.currentPackage = () => 'games.synthez.zombie.survival.multiplayer';
  globalThis.currentActivity = () => 'com.unity3d.player.UnityPlayerActivity';
  console.log = (mensaje) => { lineas.push(String(mensaje)); };
  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } finally {
    console.log = originales.log;
    globalThis.auto = originales.auto;
    globalThis.toast = originales.toast;
    globalThis.sleep = originales.sleep;
    globalThis.currentPackage = originales.currentPackage;
    globalThis.currentActivity = originales.currentActivity;
  }
  return lineas;
}

function veredicto(lineas) {
  const linea = lineas.filter((l) => l.indexOf('veredicto') !== -1)[0];
  return linea === undefined ? '(sin veredicto)' : linea;
}

test('sonda: un Unity opaco es SOLO IMAGEN, por mucho contenedor que tenga', () => {
  const lineas = correrSonda(arbolDeUnity());

  assert.match(veredicto(lineas), /SOLO IMAGEN/,
    `el árbol del móvil del owner, que no tiene una sola vista con texto: ${lineas.join(' | ')}`);
  assert.ok(lineas.some((l) => /7 nodos, 0 con texto/.test(l)),
    `siete nodos y NINGUNO con texto — el centinela '(vacío)' contaba como texto: ${lineas.join(' | ')}`);
  assert.ok(lineas.some((l) => /Game view.*no cuenta/.test(l)),
    'la superficie se imprime como evidencia, pero no cuenta: es un rótulo fijo de Unity');
});

test('sonda: una interfaz de verdad SÍ es interfaz legible', () => {
  const lineas = correrSonda(caja('android.widget.FrameLayout', [
    hoja('android.widget.TextView', 'AHUMADERO', null),
    hoja('android.widget.Button', 'Crear', null),
  ]));

  assert.match(veredicto(lineas), /HAY INTERFAZ LEGIBLE/,
    'el caso que cambiaría el diseño entero tiene que seguir detectándose');
  assert.ok(lineas.some((l) => /3 nodos, 2 con texto/.test(l)));
});

test('sonda: sin árbol, el veredicto sigue saliendo', () => {
  const lineas = correrSonda(null);

  assert.match(veredicto(lineas), /SOLO IMAGEN/);
  assert.ok(lineas.some((l) => /NO hay árbol/.test(l)));
});

test('sonda: una rama que lanza al leerla no se lleva el veredicto', () => {
  const rota = {
    className: () => 'android.widget.FrameLayout',
    text: () => { throw new Error('node is not attached'); },
    desc: () => { throw new Error('node is not attached'); },
    clickable: () => { throw new Error('node is not attached'); },
    bounds: () => { throw new Error('node is not attached'); },
    childCount: () => { throw new Error('node is not attached'); },
    child: () => { throw new Error('node is not attached'); },
  };
  const lineas = correrSonda(caja('android.widget.FrameLayout', [rota]));

  assert.match(veredicto(lineas), /SOLO IMAGEN/,
    'un árbol vivo cambia mientras se lee: eso no puede dejar la sonda sin respuesta');
});
