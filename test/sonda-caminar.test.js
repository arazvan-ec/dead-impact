'use strict';

// La sonda de caminar decide cómo se mueve el personaje, así que lo que se
// prueba es que en Node corre de punta a punta, que manda los seis gestos a
// los sitios que dice, y que deja capturas y resumen para que Claude mida.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-caminar.js');
const CLAVES = ['images', 'files', 'device', 'toast', 'sleep', 'exit', 'gesture', 'swipe', 'press'];

function correrSonda(opciones) {
  const o = opciones || {};
  const reg = { gestos: [], guardadas: [], escrito: null, lineas: [], recicladas: 0 };
  const previos = {};
  CLAVES.forEach((k) => { previos[k] = globalThis[k]; });
  const logPrevio = console.log;

  let capturas = 0;
  function img() {
    return { recycle: () => { reg.recicladas += 1; } };
  }
  globalThis.images = {
    requestScreenCapture: (op) => { reg.opciones = op; return o.permiso !== false; },
    captureScreen: () => { capturas += 1; if (o.capturaRota) throw new Error('SecurityException'); return img(); },
    copy: () => img(),
    clip: () => img(),
    findImage: () => { if (o.matcherRompe) throw new Error('findImage'); return o.sinSuelo ? null : { x: 700 + 30, y: 260 + 40 }; },
    save: (imagen, ruta, formato) => { if (o.saveRompe) throw new Error('ImageQuantPluginLoadException'); reg.guardadas.push(ruta); reg.formatos = (reg.formatos || []).concat(formato); return true; },
  };
  globalThis.files = {
    join: (...partes) => partes.join('/'),
    getSdcardPath: () => '/sdcard',
    ensureDir: () => true,
    write: (ruta, texto) => { reg.escrito = { ruta, texto }; },
  };
  globalThis.device = { width: 2316, height: 1080 };
  globalThis.toast = () => {};
  globalThis.sleep = () => {};
  globalThis.exit = () => { throw new Error('exit'); };
  globalThis.gesture = (...args) => { reg.gestos.push({ tipo: 'gesture', args }); return true; };
  globalThis.swipe = (...args) => { reg.gestos.push({ tipo: 'swipe', args }); return true; };
  globalThis.press = (...args) => { reg.gestos.push({ tipo: 'press', args }); return true; };
  console.log = (m) => { reg.lineas.push(String(m)); };

  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } catch (e) {
    reg.error = e;
  } finally {
    CLAVES.forEach((k) => {
      if (previos[k] === undefined) delete globalThis[k];
      else globalThis[k] = previos[k];
    });
    console.log = logPrevio;
  }
  return reg;
}

test('pide la captura en el modo que aguanta varias, y corre las seis variantes', () => {
  const reg = correrSonda();
  assert.equal(reg.error, undefined);
  assert.deepEqual(reg.opciones, { oneShot: false });
  assert.deepEqual(reg.gestos.map((g) => g.tipo), ['gesture', 'gesture', 'gesture', 'gesture', 'gesture', 'press']);
});

test('todos los toques caen dentro del joystick y ninguno fuera de su zona', () => {
  const reg = correrSonda();
  reg.gestos.forEach((g) => {
    const puntos = g.tipo === 'gesture' ? g.args.slice(1)
      : g.tipo === 'swipe' ? [[g.args[0], g.args[1]], [g.args[2], g.args[3]]]
        : [[g.args[0], g.args[1]]];
    puntos.forEach((p) => {
      const d = Math.hypot(p[0] - 367, p[1] - 781);
      assert.ok(d <= 260 + 1, `punto ${p} a ${Math.round(d)} px del centro`);
    });
  });
});

// `gesture` recorre el camino a velocidad constante: la parte del tiempo que
// se pasa en un tramo es su parte de la LONGITUD del camino.
function longitud(puntos) {
  let total = 0;
  for (let k = 1; k < puntos.length; k += 1) {
    total += Math.hypot(puntos[k][0] - puntos[k - 1][0], puntos[k][1] - puntos[k - 1][1]);
  }
  return total;
}

test('B llega al borde en ~100 ms de 600 y se queda allí el resto', () => {
  const b = correrSonda().gestos[1];
  const ms = b.args[0];
  const puntos = b.args.slice(1);
  assert.equal(ms, 600);
  assert.deepEqual(puntos[1], [367, 911]);
  const hastaBorde = longitud(puntos.slice(0, 2)) / longitud(puntos) * ms;
  assert.ok(Math.abs(hastaBorde - 100) < 5, `llega al borde a los ${hastaBorde} ms`);
  puntos.slice(1).forEach((p) => assert.ok(Math.hypot(p[0] - 367, p[1] - 911) <= 2));
});

test('C se queda 300 ms en el centro antes de moverse', () => {
  const c = correrSonda().gestos[2];
  const puntos = c.args.slice(1);
  const primeroFuera = puntos.findIndex((p) => Math.hypot(p[0] - 367, p[1] - 781) > 2);
  const enCentro = longitud(puntos.slice(0, primeroFuera)) / longitud(puntos) * c.args[0];
  assert.equal(c.args[0], 800);
  assert.ok(Math.abs(enCentro - 300) < 5, `quieto ${enCentro} ms`);
});

test('A sigue siendo el arrastre de hoy, para comparar', () => {
  const a = correrSonda().gestos[0];
  assert.deepEqual(a.args, [600, [367, 781], [367, 651]]);
});

test('guarda antes y después de cada variante, y un resumen con el desplazamiento', () => {
  const reg = correrSonda();
  assert.equal(reg.guardadas.length, 12);
  assert.ok(reg.guardadas.every((r) => r.startsWith('/sdcard/Pictures/dead-impact-sonda/')));
  assert.match(reg.escrito.ruta, /resumen\.txt$/);
  assert.match(reg.escrito.texto, /A-actual · devolvió true .* cámara movida \(30, 40\) px \(parche 1\), 50 px/);
});

test('guarda en JPG: el PNG pide un plugin que el móvil no tiene', () => {
  const reg = correrSonda();
  assert.ok(reg.formatos.every((f) => f === 'jpg'));
  assert.ok(reg.guardadas.every((r) => r.endsWith('.jpg')));
});

test('si guardar falla, la sonda sigue y termina las seis variantes', () => {
  const reg = correrSonda({ saveRompe: true });
  assert.equal(reg.error, undefined);
  assert.equal(reg.gestos.length, 6);
  assert.match(reg.escrito.texto, /no se pudo guardar/);
  assert.match(reg.escrito.texto, /F-control-quieto/);
});

test('si el buscador de suelo lanza, la sonda sigue con las demás variantes', () => {
  const reg = correrSonda({ matcherRompe: true });
  assert.equal(reg.error, undefined);
  assert.equal(reg.gestos.length, 6);
  assert.match(reg.escrito.texto, /no se pudo medir/);
});

test('si no encuentra el suelo lo dice en vez de inventar un número', () => {
  const reg = correrSonda({ sinSuelo: true });
  assert.match(reg.escrito.texto, /no se encontró el suelo/);
});

test('si la captura de prueba falla dos veces, sale antes de tocar nada', () => {
  const reg = correrSonda({ capturaRota: true });
  assert.equal(reg.gestos.length, 0);
  assert.match(reg.escrito.texto, /la captura no funciona/);
});

test('sin permiso de captura sale sin tocar nada', () => {
  const reg = correrSonda({ permiso: false });
  assert.equal(reg.gestos.length, 0);
});
