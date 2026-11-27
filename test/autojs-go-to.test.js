'use strict';

// `src/autojs/go-to.js` es el bucle de «Ir a <sitio>»: localizar, planificar
// (`navigate`, el REAL), andar y repetir. Lo que se dobla es lo que habla con el
// móvil: el minimapa (que lee la posición de un mundo simulado), la puerta de
// caminar y la burbuja. El reloj avanza solo cuando el bucle duerme o anda.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const navigate = require('../src/core/navigate');
const place = require('../src/core/place');
const { createGoTo } = require(path.join(__dirname, '..', 'src', 'autojs', 'go-to.js'));
const ajustesReales = require('../src/config/settings');

const REF = 'referencia.png@277x273';
const SITIO = { id: 'al', title: 'al', x: 23.5, y: -50, ref: REF };

function imagen(nombre) {
  const i = { nombre: nombre, recycleCount: 0, width: 277, height: 273 };
  i.recycle = function () { i.recycleCount += 1; };
  return i;
}

// `o.inicio`: dónde empieza el personaje. `o.pared(nuevo, viejo)`: bloquea un
// paso. `o.localiza(pos, n)`: sustituye al localizador (n = nº de llamada).
function armar(o) {
  const op = o || {};
  const w = {
    pos: Object.assign({}, op.inicio || { x: 0, y: 0 }),
    reloj: 0, logs: [], estados: [], orden: [], pasos: [], tomas: [], referencia: null,
    localizaciones: 0, sesiones: 0,
  };
  const ajustes = {
    dryRun: op.dryRun === undefined ? false : op.dryRun,
    navigate: Object.assign({}, ajustesReales.navigate, op.navigate || {}),
  };
  w.ajustes = ajustes;
  w.referencia = op.referencia === undefined ? { exists: true, image: imagen('referencia') } : op.referencia;
  w.panel = op.panel || null;
  const deps = {
    log: (t) => { w.logs.push(t); },
    setStatus: (t) => { w.estados.push(t); },
    settings: ajustes,
    navigate: navigate,
    minimap: {
      current: (yaAsentada) => {
        w.orden.push('current');
        w.asentadas = (w.asentadas || []).concat(yaAsentada === true);
        if (op.sinCaptura) return { error: 'sin captura de pantalla' };
        const toma = imagen('toma');
        w.tomas.push(toma);
        return { image: toma };
      },
      localize: (ref, toma) => {
        w.orden.push('localize');
        w.localizaciones += 1;
        if (op.localiza) return op.localiza(w.pos, w.localizaciones);
        return { ok: true, x: Math.round(w.pos.x * 10) / 10, y: Math.round(w.pos.y * 10) / 10, agree: 3 };
      },
    },
    readReference: () => { w.orden.push('readReference'); return w.referencia; },
    referenceName: 'referencia.png',
    refOf: place.refOf,
    placeById: (id) => (id === SITIO.id ? (op.sitio || SITIO) : null),
    walkSession: (fn) => {
      w.sesiones += 1;
      if (op.ocupado) return false;
      w.orden.push('sesion');
      fn((dir, ms) => {
        w.orden.push('anda');
        w.pasos.push({ dir: dir, ms: ms });
        w.reloj += ms;
        if (op.gestoFalla) return false;
        const px = ms / ajustesReales.navigate.msPerPx;
        const nuevo = { x: w.pos.x + dir.dx * px, y: w.pos.y + dir.dy * px };
        if (!(op.pared && op.pared(nuevo, w.pos))) w.pos = nuevo;
        if (op.alAndar) op.alAndar(w, w.pasos.length);
        return true;
      });
      return true;
    },
    sinBurbuja: (fn) => { w.orden.push('oculta'); const r = fn(); w.orden.push('visible'); return r; },
    blockedBy: () => w.panel,
    isCancelled: () => (op.cancelaTras !== undefined ? w.pasos.length >= op.cancelaTras : false),
    sleep: (ms) => { w.orden.push('duerme'); w.reloj += ms; },
    clock: { now: () => w.reloj },
  };
  w.irA = createGoTo(deps);
  return w;
}

test('llega al sitio desde donde esté y lo dice en el log y en la burbuja', () => {
  const w = armar({ inicio: { x: 100, y: 60 } });

  assert.equal(w.irA.go('al'), 'llegado');

  assert.ok(Math.hypot(w.pos.x - SITIO.x, w.pos.y - SITIO.y) <= 2);
  assert.match(w.logs[w.logs.length - 1], /^ir-a: al fin: llegado \(a [\d.]+ px del sitio, en \(/);
  assert.equal(w.estados[w.estados.length - 1], '📍 Llegué a al');
  assert.equal(w.ajustes.dryRun, false);
});

test('cada iteración deja en el log «ir-a: <sitio> desde (x, y) → paso <dir> <ms> ms»', () => {
  const w = armar({ inicio: { x: 23.5, y: 0 } });
  w.irA.go('al');

  assert.ok(w.logs.includes('ir-a: al hacia (23.5, -50)'));
  assert.equal(w.logs.filter((l) => /^ir-a: al desde /.test(l))[0], 'ir-a: al desde (23.5, 0) → paso arriba 600 ms');
  const lineas = w.logs.filter((l) => /^ir-a: al desde /.test(l));
  assert.equal(lineas.length, w.pasos.length, 'una línea por paso andado');
  lineas.forEach((l) => assert.match(l, /^ir-a: al desde \(-?[\d.]+, -?[\d.]+\) → paso [a-z-]+ \d+ ms/));
  assert.ok(w.estados.some((e) => /^📍 Ir a al: paso 1, a 50 px$/.test(e)), 'la burbuja enseña el progreso');
});

test('solo la primera captura del bucle se asienta: las demás no esconden ■ medio segundo', () => {
  const w = armar({ inicio: { x: 100, y: 60 } });
  w.irA.go('al');
  assert.ok(w.asentadas.length > 2);
  assert.deepEqual(w.asentadas.slice(0, 2), [false, true], 'la primera asienta, la segunda ya no');
  assert.ok(w.asentadas.slice(1).every((a) => a === true));
});

test('la burbuja se oculta durante CADA captura, y solo durante ella', () => {
  const w = armar({ inicio: { x: 23.5, y: -30 } });
  w.irA.go('al');

  let oculta = false;
  w.orden.forEach((o) => {
    if (o === 'oculta') oculta = true;
    if (o === 'visible') oculta = false;
    if (o === 'current') assert.equal(oculta, true, 'se captura con la burbuja oculta');
    if (o === 'localize' || o === 'anda') assert.equal(oculta, false, `${o} con la burbuja visible`);
  });
  assert.equal(oculta, false, 'y nunca se queda oculta');
  assert.ok(w.orden.filter((o) => o === 'current').length >= 2);
});

test('con 🛡 encendido no camina, no captura y lo dice: sin bucle simulado', () => {
  const w = armar({ dryRun: true });

  assert.equal(w.irA.go('al'), false);

  assert.equal(w.sesiones, 0, 'ni siquiera pide los gestos');
  assert.deepEqual(w.pasos, []);
  assert.deepEqual(w.orden, []);
  assert.match(w.estados[0], /Ir a al: 🛡 encendido: no camino/);
  assert.ok(w.logs.some((l) => /^ir-a: al no se camina \(🛡 encendido/.test(l)));
});

test('🛡 encendido a mitad del bucle: para en el siguiente paso', () => {
  const w = armar({ inicio: { x: 23.5, y: 0 }, alAndar: (m) => { m.ajustes.dryRun = true; } });

  assert.equal(w.irA.go('al'), 'dryrun');

  assert.equal(w.pasos.length, 1);
  assert.match(w.estados[w.estados.length - 1], /🛡 encendido, no camino/);
});

test('rechaza un sitio medido con otra referencia, sin capturar ni andar', () => {
  const w = armar({ sitio: Object.assign({}, SITIO, { ref: 'referencia.png@450x455' }) });

  assert.equal(w.irA.go('al'), false);

  assert.equal(w.sesiones, 0);
  assert.deepEqual(w.pasos, []);
  assert.ok(!w.orden.includes('current'));
  assert.match(w.estados[0], /se midió con otra referencia \(referencia\.png@450x455\) y la de ahora es referencia\.png@277x273/);
  assert.equal(w.referencia.image.recycleCount, 1, 'y la referencia leída se suelta');
});

test('sin referencia o con una ilegible: se niega y lo dice', () => {
  const sin = armar({ referencia: { exists: false, image: null } });
  assert.equal(sin.irA.go('al'), false);
  assert.match(sin.estados[0], /falta referencia\.png/);

  const rota = armar({ referencia: { exists: true, image: null } });
  assert.equal(rota.irA.go('al'), false);
  assert.match(rota.estados[0], /la referencia no se puede leer/);
  assert.equal(rota.sesiones + sin.sesiones, 0);
});

test('un sitio que ya no existe se dice y no se camina', () => {
  const w = armar();
  assert.equal(w.irA.go('otro'), false);
  assert.match(w.estados[0], /ya no existe/);
  assert.equal(w.sesiones, 0);
});

test('no entra con ☰ o 🧭 abiertos, y si se abre ☰ a mitad, para', () => {
  const antes = armar({ panel: 'cierra el panel ☰ antes: tapa el minimapa' });
  assert.equal(antes.irA.go('al'), false);
  assert.equal(antes.sesiones, 0);
  assert.match(antes.estados[0], /cierra el panel ☰ antes/);

  const mitad = armar({ inicio: { x: 23.5, y: 0 }, alAndar: (m) => { m.panel = 'cierra el panel ☰ antes: tapa el minimapa'; } });
  assert.equal(mitad.irA.go('al'), 'tapado');
  assert.equal(mitad.pasos.length, 1);
});

test('■ (isCancelled) para antes de la siguiente captura y de andar más', () => {
  const w = armar({ inicio: { x: 23.5, y: 0 }, cancelaTras: 2 });

  assert.equal(w.irA.go('al'), 'cancelado');

  assert.equal(w.pasos.length, 2);
  assert.match(w.estados[w.estados.length - 1], /Ir a al: parado con ■/);
  const ultima = w.orden.lastIndexOf('anda');
  assert.ok(!w.orden.slice(ultima).includes('current'), 'tras el último paso ya no captura');

  const antes = armar({ cancelaTras: 0 });
  assert.equal(antes.irA.go('al'), 'cancelado');
  assert.deepEqual(antes.pasos, []);
  assert.ok(!antes.orden.includes('current'), 'cancelado antes de empezar: ni captura');
});

test('atascado: contra un muro para con el motivo, no gira para siempre', () => {
  const w = armar({ inicio: { x: 23.5, y: 0 }, pared: () => true });

  assert.equal(w.irA.go('al'), 'atascado');

  assert.equal(w.pasos.length, 3);
  assert.match(w.estados[w.estados.length - 1], /^📍 Atascado yendo a al: 3 pasos seguidos sin avanzar/);
  assert.ok(w.logs.some((l) => /^ir-a: al desde .* \(de lado, hay algo en medio\)$/.test(l)));
  assert.match(w.logs[w.logs.length - 1], /^ir-a: al fin: atascado /);
});

test('perdido: 3 localizaciones fallidas seguidas, sin andar', () => {
  const w = armar({ localiza: () => ({ ok: false, reason: 'ningún trozo encontrado de 3' }) });

  assert.equal(w.irA.go('al'), 'perdido');

  assert.deepEqual(w.pasos, []);
  assert.equal(w.localizaciones, 3);
  assert.equal(w.logs.filter((l) => /^ir-a: al sin posición \(ningún trozo/.test(l)).length, 3);
  assert.equal(w.estados[w.estados.length - 1], '📍 Perdido yendo a al: no localizo el minimapa');
});

test('sin captura de pantalla cuenta como una localización fallida', () => {
  const w = armar({ sinCaptura: true });
  assert.equal(w.irA.go('al'), 'perdido');
  assert.ok(w.logs.some((l) => /sin posición \(sin captura de pantalla\)/.test(l)));
  assert.equal(w.localizaciones, 0);
});

test('una localización fallida suelta entre buenas no corta el bucle', () => {
  const w = armar({
    inicio: { x: 23.5, y: -20 },
    localiza: (pos, n) => (n === 2 ? { ok: false, reason: 'x' } : { ok: true, x: pos.x, y: pos.y, agree: 2 }),
  });
  assert.equal(w.irA.go('al'), 'llegado');
});

test('límite: lo dice con el motivo y la distancia que quedaba', () => {
  const w = armar({ inicio: { x: 23.5, y: 400 }, navigate: { maxSteps: 3 } });

  assert.equal(w.irA.go('al'), 'limite');

  assert.equal(w.pasos.length, 3);
  assert.match(w.estados[w.estados.length - 1], /^📍 Ir a al: se llegó a 3 pasos, a \d+ px del sitio$/);
});

test('un gesto que Android no completa para el bucle, no lo cuenta como bloqueo', () => {
  const w = armar({ inicio: { x: 23.5, y: 0 }, gestoFalla: true });

  assert.equal(w.irA.go('al'), 'gesto');

  assert.equal(w.pasos.length, 1);
  assert.match(w.logs[w.logs.length - 1], /^ir-a: al fin: gesto \(el gesto no se completó\)$/);
});

test('con otro dueño de los gestos (un flujo en marcha) se niega', () => {
  const w = armar({ ocupado: true });
  assert.equal(w.irA.go('al'), false);
  assert.match(w.estados[w.estados.length - 1], /ya hay algo moviendo al personaje/);
  assert.deepEqual(w.pasos, []);
});

test('recicla cada minimapa y la referencia, también si el bucle lanza; nada más', () => {
  const w = armar({ inicio: { x: 23.5, y: -20 } });
  w.irA.go('al');
  assert.ok(w.tomas.length >= 2);
  w.tomas.forEach((t) => assert.equal(t.recycleCount, 1));
  assert.equal(w.referencia.image.recycleCount, 1);

  const rota = armar({ localiza: () => { throw new Error('boom'); } });
  assert.throws(() => rota.irA.go('al'), /boom/);
  rota.tomas.forEach((t) => assert.equal(t.recycleCount, 1));
  assert.equal(rota.referencia.image.recycleCount, 1);
});

test('un recicle que lanza no tumba el bucle', () => {
  const w = armar({ inicio: { x: 23.5, y: -20 } });
  w.referencia.image.recycle = function () { throw new Error('ya reciclada'); };
  assert.equal(w.irA.go('al'), 'llegado');
  assert.ok(w.logs.some((l) => /no se pudo liberar una imagen/.test(l)));
});

test('usa la referencia leída UNA vez para todo el recorrido', () => {
  const w = armar({ inicio: { x: 23.5, y: -150 } });
  w.irA.go('al');
  assert.equal(w.orden.filter((o) => o === 'readReference').length, 1);
});

test('tras cada paso espera a que el personaje pare antes de volver a capturar', () => {
  const w = armar({ inicio: { x: 23.5, y: -30 } });
  w.irA.go('al');
  const orden = w.orden;
  assert.ok(orden.includes('anda'));
  orden.forEach((o, i) => {
    if (o === 'anda') assert.equal(orden[i + 1], 'duerme');
  });
});
