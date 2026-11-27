'use strict';

// `src/autojs/minimap.js` recorta el minimapa, busca tres trozos en la
// referencia y deja decidir al consenso del core (aquí el REAL, no un doble: lo
// que importa es el conjunto). `images.findImage` es un doble que dice dónde
// «aparece» cada trozo en la referencia, así que el signo y el desacuerdo se
// prueban con números, no con un findImage que lo da todo por bueno.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const { locate } = require('../src/core/minimap-locate');
const ajustes = require('../src/config/settings');

const RUTA = path.join(__dirname, '..', 'src', 'autojs', 'minimap.js');
const PANTALLA = { width: 2316, height: 1080 };

function cargar() {
  delete require.cache[require.resolve(RUTA)];
  return require(RUTA);
}

// Un clip es una imagen NUEVA que sabe de dónde se recortó, para que el doble
// de findImage responda según el trozo.
function clipConOrigen(img, x, y, w, h) {
  const recorte = mocks.crearImagen({ width: w, height: h, nombre: 'recorte' });
  recorte.origen = { x: x, y: y };
  return recorte;
}

function conMinimapa(overrides, cuerpo) {
  const frame = mocks.crearImagen({ width: PANTALLA.width, height: PANTALLA.height, nombre: 'frame' });
  const spies = mocks.install(Object.assign({ captureScreen: () => frame, clip: clipConOrigen }, overrides));
  try {
    const minimapa = cargar().createMinimap({
      settings: ajustes,
      log: spies.log,
      capture: () => images.captureScreen(),
      locate: locate,
    });
    cuerpo({ spies: spies, minimapa: minimapa, frame: frame });
  } finally {
    mocks.uninstall();
  }
}

// La referencia y el minimapa actual de un test de localización.
function referenciaYActual() {
  return {
    referencia: mocks.crearImagen({ width: 277, height: 273, nombre: 'referencia' }),
    actual: mocks.crearImagen({ width: 277, height: 273, nombre: 'actual' }),
  };
}

// Dónde «aparece» cada trozo en la referencia si el personaje se ha desplazado
// (dx, dy): el trozo está en `origen + desplazamiento` (el signo que midió la
// sonda: subir da y negativa).
function aparecen(desplazamientos) {
  let k = 0;
  return (ref, trozo) => {
    const d = desplazamientos[k];
    k += 1;
    return d === null ? null : { x: trozo.origen.x + d.x, y: trozo.origen.y + d.y };
  };
}

test('snapshot: recorta el interior del minimapa del frame y NO recicla el frame', () => {
  conMinimapa({}, ({ spies, minimapa, frame }) => {
    const r = minimapa.snapshot();

    assert.ok(r.image);
    assert.deepEqual(spies.images.clip.map((c) => [c.x, c.y, c.w, c.h]), [[108, 32, 277, 273]]);
    assert.equal(spies.images.clip[0].img, frame);
    assert.equal(frame.recycleCount, 0, 'el frame de captureScreen() no se recicla jamás');
    assert.equal(r.image.recycled, false, 'el recorte es de quien lo pidió');
  });
});

test('snapshot: sin captura, o en otra resolución, da error y no recorta nada', () => {
  conMinimapa({ captureScreen: () => null }, ({ spies, minimapa }) => {
    assert.match(minimapa.snapshot().error, /sin captura/);
    assert.deepEqual(spies.images.clip, []);
  });
  const vertical = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'vertical' });
  conMinimapa({ captureScreen: () => vertical }, ({ spies, minimapa }) => {
    const r = minimapa.snapshot();
    assert.match(r.error, /1080x2400.*2316x1080/);
    assert.equal(r.image, undefined);
    assert.deepEqual(spies.images.clip, [], 'un recorte en otra resolución caería en cualquier parte');
  });
});

test('snapshot: el ancho también cuenta, no solo el alto', () => {
  const ancha = mocks.crearImagen({ width: 1920, height: 1080, nombre: 'ancha' });
  conMinimapa({ captureScreen: () => ancha }, ({ spies, minimapa }) => {
    assert.match(minimapa.snapshot().error, /1920x1080/);
    assert.deepEqual(spies.images.clip, []);
  });
});

test('snapshot: si el recorte lanza, es un error y no una excepción', () => {
  conMinimapa({ clip: () => { throw new Error('fuera de la imagen'); } }, ({ spies, minimapa }) => {
    assert.match(minimapa.snapshot().error, /no se pudo recortar/);
    assert.ok(spies.logs.some((l) => /no se pudo recortar \(Error: fuera de la imagen\)/.test(l)));
  });
});

test('localize: busca cada trozo en la referencia a resolución completa (level 0, umbral 0.7)', () => {
  conMinimapa({ findImage: aparecen([{ x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }]) }, ({ spies, minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    minimapa.localize(referencia, actual);

    assert.equal(spies.images.findImage.length, 3);
    spies.images.findImage.forEach((b) => {
      assert.equal(b.img, referencia, 'se busca DENTRO de la referencia, sea cual sea su tamaño');
      assert.deepEqual(b.options, { threshold: 0.7, level: 0 });
    });
    assert.deepEqual(
      spies.images.clip.map((c) => [c.x, c.y, c.w, c.h]),
      [[30, 60, 80, 80], [150, 150, 80, 80], [100, 30, 80, 80]],
    );
    spies.images.clip.forEach((c) => assert.equal(c.img, actual, 'los trozos salen del minimapa actual'));
  });
});

test('localize: el signo es hallado menos origen: subir 23 da y = -23 y andar a la derecha x positiva', () => {
  const desplazamiento = { x: 30, y: -23 };
  conMinimapa({ findImage: aparecen([desplazamiento, desplazamiento, desplazamiento]) }, ({ minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    assert.deepEqual(minimapa.localize(referencia, actual), { ok: true, x: 30, y: -23, agree: 3 });
  });
});

test('localize: el trozo que discrepa 8 px, como en el móvil, se ignora', () => {
  conMinimapa({ findImage: aparecen([{ x: 23, y: -1 }, { x: 31, y: 4 }, { x: 24, y: -1 }]) }, ({ minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    assert.deepEqual(minimapa.localize(referencia, actual), { ok: true, x: 23.5, y: -1, agree: 2 });
  });
});

test('localize: dos trozos a 8 px y el tercero perdido no dan posición', () => {
  conMinimapa({ findImage: aparecen([{ x: 23, y: -1 }, { x: 31, y: 4 }, null]) }, ({ minimapa, spies }) => {
    const { referencia, actual } = referenciaYActual();
    const r = minimapa.localize(referencia, actual);
    assert.equal(r.ok, false);
    assert.match(r.reason, /no coinciden/);
    assert.ok(spies.logs.some((l) => l === 'minimapa: trozos (23, -1) · (31, 4) · null'), 'el log dice qué dio cada trozo');
  });
});

test('localize: ningún trozo encontrado no da posición', () => {
  conMinimapa({}, ({ minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    const r = minimapa.localize(referencia, actual);
    assert.equal(r.ok, false);
    assert.match(r.reason, /ningún trozo/);
  });
});

test('localize: recicla cada recorte una vez y no toca ni la referencia ni el minimapa actual', () => {
  const recortes = [];
  const clip = (img, x, y, w, h) => { const c = clipConOrigen(img, x, y, w, h); recortes.push(c); return c; };
  conMinimapa({ clip: clip, findImage: aparecen([{ x: 1, y: 1 }, { x: 1, y: 1 }, { x: 1, y: 1 }]) }, ({ minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    minimapa.localize(referencia, actual);

    assert.equal(recortes.length, 3);
    recortes.forEach((c) => assert.equal(c.recycleCount, 1));
    assert.equal(referencia.recycleCount, 0);
    assert.equal(actual.recycleCount, 0);
  });
});

test('localize: un findImage que lanza vale null para ese trozo, se recicla igual y los demás siguen', () => {
  const recortes = [];
  const clip = (img, x, y, w, h) => { const c = clipConOrigen(img, x, y, w, h); recortes.push(c); return c; };
  let n = 0;
  const findImage = (ref, trozo) => {
    n += 1;
    if (n === 2) throw new Error('boom');
    return { x: trozo.origen.x + 5, y: trozo.origen.y - 5 };
  };
  conMinimapa({ clip: clip, findImage: findImage }, ({ minimapa, spies }) => {
    const { referencia, actual } = referenciaYActual();
    assert.deepEqual(minimapa.localize(referencia, actual), { ok: true, x: 5, y: -5, agree: 2 });
    recortes.forEach((c) => assert.equal(c.recycleCount, 1, 'también el del trozo que lanzó'));
    assert.ok(spies.logs.some((l) => /no se pudo buscar el trozo 2/.test(l)));
  });
});

test('localize: si clip devolviera la misma imagen no se recicla el minimapa actual', () => {
  conMinimapa({ clip: (img) => img, findImage: () => null }, ({ minimapa }) => {
    const { referencia, actual } = referenciaYActual();
    minimapa.localize(referencia, actual);
    assert.equal(actual.recycleCount, 0);
  });
});

test('localize: no depende del tamaño de la referencia (un mapa cosido de ~450x455)', () => {
  const desplazamiento = { x: 140, y: 200 };
  conMinimapa({ findImage: aparecen([desplazamiento, desplazamiento, null]) }, ({ minimapa }) => {
    const grande = mocks.crearImagen({ width: 450, height: 455, nombre: 'cosido' });
    const actual = mocks.crearImagen({ width: 277, height: 273, nombre: 'actual' });
    assert.deepEqual(minimapa.localize(grande, actual), { ok: true, x: 140, y: 200, agree: 2 });
  });
});

// --- tomar la referencia y el minimapa de comparación -----------------------
//
// La primera captura tras volver al juego puede salir cortada o vieja, y el 📍
// corre en un worker nuevo: se descarta una y se espera. La referencia, además,
// envenena todos los sitios si sale mal: se toman dos y tienen que localizarse
// entre sí en (0, 0).

const TIPOS_DE_TOMA = ['images.captureScreen', 'sleep', 'images.clip'];

function secuencia(spies) {
  return spies.eventos.filter((e) => TIPOS_DE_TOMA.indexOf(e.tipo) !== -1)
    .map((e) => (e.tipo === 'sleep' ? `sleep ${e.ms}` : e.tipo));
}

// Los recortes que va creando `clip`, en orden: el primero que no mide 80x80 es
// un minimapa.
function recortesRegistrados() {
  const todos = [];
  const clip = (img, x, y, w, h) => { const c = clipConOrigen(img, x, y, w, h); todos.push(c); return c; };
  return { todos: todos, clip: clip, minimapas: () => todos.filter((c) => c.width === 277) };
}

test('current: descarta una captura y espera 500 ms ANTES de recortar el minimapa', () => {
  conMinimapa({}, ({ spies, minimapa, frame }) => {
    const r = minimapa.current();

    assert.ok(r.image);
    assert.deepEqual(secuencia(spies), ['images.captureScreen', 'sleep 500', 'images.captureScreen', 'images.clip']);
    assert.equal(frame.recycleCount, 0, 'la captura descartada tampoco se recicla: es el frame de captureScreen()');
  });
});

test('reference: descarta una captura, espera, toma DOS minimapas con una pausa y localiza uno en el otro', () => {
  const rec = recortesRegistrados();
  const quieto = { x: 0, y: 0 };
  conMinimapa({ clip: rec.clip, findImage: aparecen([quieto, quieto, quieto]) }, ({ spies, minimapa, frame }) => {
    const r = minimapa.reference();

    assert.deepEqual(secuencia(spies).slice(0, 7), [
      'images.captureScreen', 'sleep 500',
      'images.captureScreen', 'images.clip',
      'sleep 150',
      'images.captureScreen', 'images.clip',
    ]);
    const [primera, segunda] = rec.minimapas();
    assert.ok(r.image === primera, 'la referencia es la PRIMERA toma');
    spies.images.findImage.forEach((b) => assert.ok(b.img === primera, 'los trozos de la segunda se buscan en la primera'));
    assert.equal(primera.recycleCount, 0, 'la referencia es de quien la pide');
    assert.equal(segunda.recycleCount, 1, 'la segunda toma ya no sirve');
    assert.equal(frame.recycleCount, 0);
    assert.ok(spies.logs.includes('minimapa: trozos (0, 0) · (0, 0) · (0, 0)'), 'el log por trozo es lo que el owner lee');
  });
});

test('reference: las dos tomas salen a ±1 px: vale; a 2 px: no', () => {
  const casi = { x: 1, y: -1 };
  conMinimapa({ findImage: aparecen([casi, casi, casi]) }, ({ minimapa }) => {
    assert.ok(minimapa.reference().image, '(1, -1) es ruido de redondeo, no movimiento');
  });
  const lejos = { x: 2, y: 0 };
  const rec = recortesRegistrados();
  conMinimapa({ clip: rec.clip, findImage: aparecen([lejos, lejos, lejos]) }, ({ minimapa }) => {
    const r = minimapa.reference();
    assert.ok(!r.image, 'sin referencia');
    assert.match(r.error, /se movió entre dos tomas \(2, 0\).*no creo la referencia/);
    rec.minimapas().forEach((m) => assert.equal(m.recycleCount, 1, 'sin referencia, las dos tomas se liberan'));
  });
});

test('reference: dos tomas que no se localizan entre sí (recortada, vieja) no dan referencia', () => {
  const rec = recortesRegistrados();
  conMinimapa({ clip: rec.clip, findImage: aparecen([{ x: 0, y: 0 }, null, { x: 40, y: 9 }]) }, ({ minimapa, spies }) => {
    const r = minimapa.reference();

    assert.ok(!r.image, 'sin referencia');
    assert.match(r.error, /dos tomas del minimapa no coinciden.*no creo la referencia/);
    rec.minimapas().forEach((m) => assert.equal(m.recycleCount, 1));
    assert.ok(spies.logs.some((l) => /^minimapa: trozos /.test(l)));
  });
});

test('reference: si la segunda toma no se puede hacer, error y la primera se libera', () => {
  const rec = recortesRegistrados();
  let capturas = 0;
  const frame = mocks.crearImagen({ width: 2316, height: 1080, nombre: 'frame' });
  conMinimapa({ clip: rec.clip, captureScreen: () => { capturas += 1; return capturas === 3 ? null : frame; } }, ({ minimapa }) => {
    const r = minimapa.reference();

    assert.match(r.error, /sin captura/);
    assert.equal(rec.minimapas().length, 1);
    assert.equal(rec.minimapas()[0].recycleCount, 1);
  });
});
