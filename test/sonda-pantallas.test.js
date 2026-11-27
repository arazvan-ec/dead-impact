'use strict';

// La sonda de pantallas corre de fondo mientras el owner juega y guarda cada
// pantalla NUEVA. Lo que decide si sirve es la regla de novedad: guardar un
// panel nuevo, no repetir el mismo, y no tomar al personaje andando por una
// pantalla nueva. Se prueba de punta a punta con la API de AutoJS6 simulada:
// cada fotograma es una rejilla de grises de 64x30, que es lo que la sonda lee
// tras reducir la captura.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-pantallas.js');
const CLAVES = ['images', 'files', 'toast', 'sleep', 'exit', 'java', 'ocr', 'gesture', 'click', 'press', 'swipe', 'tap', 'currentPackage'];
const GW = 64;
const GH = 30;
const INICIO = new Date(2026, 10, 27, 21, 35, 0).getTime();

// --- fotogramas ---------------------------------------------------------
function plano(v) { return new Array(GW * GH).fill(v); }

function aleatoria(semilla) {
  let s = semilla * 7919 + 13;
  return plano(0).map(() => {
    s = (s * 1103515245 + 12345) % 2147483648;
    return Math.floor((s / 2147483648) * 256);
  });
}

// Celdas del centro de la pantalla: dentro de la zona que la sonda ignora.
function conCentroDistinto(grid, semilla) {
  const otra = aleatoria(semilla);
  const copia = grid.slice();
  for (let cy = 8; cy <= 22; cy += 1) {
    for (let cx = 20; cx <= 40; cx += 1) copia[cy * GW + cx] = otra[cy * GW + cx];
  }
  return copia;
}

// Celdas del minimapa (arriba a la izquierda) y del joystick (abajo a la
// izquierda): también se ignoran, el minimapa se desplaza al andar y el pulgar
// mueve el joystick.
function conMinimapaYJoystickDistintos(grid, semilla) {
  const otra = aleatoria(semilla);
  const copia = grid.slice();
  for (let cy = 1; cy <= 8; cy += 1) {
    for (let cx = 3; cx <= 10; cx += 1) copia[cy * GW + cx] = otra[cy * GW + cx];
  }
  for (let cy = 18; cy <= 25; cy += 1) {
    for (let cx = 6; cx <= 14; cx += 1) copia[cy * GW + cx] = otra[cy * GW + cx];
  }
  return copia;
}

// Ruido de compresión: todas las celdas se mueven unos pocos niveles de gris.
function conRuido(grid, semilla) {
  const r = aleatoria(semilla);
  return grid.map((v, i) => Math.max(0, Math.min(255, v + (r[i] % 9) - 4)));
}

// Un trocito de HUD que cambia (barra de vida, un contador): ~2,7 % de lo comparado.
function conHudQueCambia(grid) {
  const copia = grid.slice();
  for (let cx = 0; cx < 30; cx += 1) copia[28 * GW + cx] = (copia[28 * GW + cx] + 128) % 256;
  return copia;
}

function empaquetar(l) {
  return (255 << 24) | (l << 16) | (l << 8) | l;
}

// --- arnés --------------------------------------------------------------
// `capturas` son las que devuelve captureScreen EN ORDEN (rejilla, null o
// 'falla'); la sonda gasta dos antes del bucle (permiso y la que se descarta).
// Al acabarse, captureScreen devuelve null: la sonda acaba sola por fallos.
function correr(capturas, opciones) {
  const o = opciones || {};
  const reg = {
    guardadas: [], escritos: {}, toques: 0, originalesReciclados: 0, copiasRecicladas: 0,
    pixeles: 0, interpolaciones: [], resizes: 0,
  };
  const previos = {};
  CLAVES.forEach((k) => { previos[k] = globalThis[k]; });
  const logPrevio = console.log;
  const ahoraPrevio = Date.now;
  let reloj = INICIO;
  let n = 0;
  const origen = (typeof capturas === 'function') ? capturas : (i) => (i < capturas.length ? capturas[i] : null);

  function imagenDe(grid, tipo) {
    return {
      grid, width: 2316, height: 1080,
      recycle: () => { if (tipo === 'original') reg.originalesReciclados += 1; else reg.copiasRecicladas += 1; },
    };
  }
  let consultas = 0;
  reg.capturasFuera = 0;
  globalThis.currentPackage = () => {
    const p = o.paquete ? o.paquete(consultas) : 'games.synthez.zombie.survival.multiplayer';
    consultas += 1;
    reg.ultimoPaquete = p;
    return p;
  };
  globalThis.images = {
    requestScreenCapture: () => o.sinPermiso !== true,
    captureScreen: () => {
      const c = origen(n);
      n += 1;
      if (c === 'falla') throw new Error('captura caída');
      return c ? imagenDe(c, 'original') : null;
    },
    copy: (img) => imagenDe(img.grid, 'copia'),
    resize: (img, tam, interpolacion) => {
      reg.resizes += 1;
      reg.interpolaciones.push(interpolacion);
      if (o.resizeFalla && o.resizeFalla(reg.resizes)) throw new Error('resize roto');
      assert.deepEqual(tam, [GW, GH]);
      return {
        grid: img.grid,
        recycle: () => {},
        getBitmap: () => {
          if (o.sinBitmap) throw new Error('sin bitmap');
          return {
            getPixels: (buffer, off, stride, x, y, w, h) => {
              assert.equal(stride, GW);
              assert.equal(w * h, buffer.length);
              for (let i = 0; i < buffer.length; i += 1) buffer[i] = empaquetar(Math.round(img.grid[i]));
            },
          };
        },
      };
    },
    pixel: (img, x, y) => { reg.pixeles += 1; return empaquetar(Math.round(img.grid[y * GW + x])); },
    clip: (img, x, y, w, h) => ({ recorte: [x, y, w, h], recycle: () => {} }),
    save: (img, ruta, formato, calidad) => {
      if (o.fallaGuardar) throw new Error('disco lleno');
      reg.guardadas.push({ ruta, formato, calidad });
      return true;
    },
  };
  globalThis.java = { lang: { reflect: { Array: { newInstance: (t, len) => new Array(len).fill(0) } }, Integer: { TYPE: 'int' } } };
  globalThis.ocr = {
    detect: (clip) => {
      if (o.ocrFalla) throw new Error('sin modelo');
      const textos = o.ocr ? o.ocr(clip.recorte) : [];
      return textos.map((label) => ({ label, confidence: 0.9, bounds: {} }));
    },
  };
  globalThis.files = {
    join: (...p) => p.join('/'),
    getSdcardPath: () => '/sdcard',
    ensureDir: () => true,
    write: (ruta, texto) => { reg.escritos[ruta] = texto; },
  };
  globalThis.toast = () => {};
  globalThis.sleep = (ms) => { reloj += ms; };
  globalThis.exit = () => { throw new Error('exit'); };
  ['gesture', 'click', 'press', 'swipe', 'tap'].forEach((k) => { globalThis[k] = () => { reg.toques += 1; return true; }; });
  Date.now = () => reloj;
  console.log = () => {};
  try {
    delete require.cache[require.resolve(RUTA_SONDA)];
    require(RUTA_SONDA);
  } catch (e) {
    reg.error = e;
  } finally {
    CLAVES.forEach((k) => { if (previos[k] === undefined) delete globalThis[k]; else globalThis[k] = previos[k]; });
    console.log = logPrevio;
    Date.now = ahoraPrevio;
  }
  reg.resumen = reg.escritos['/sdcard/Pictures/dead-impact-pantallas/resumen.txt'] || '';
  reg.distancias = reg.escritos['/sdcard/Pictures/dead-impact-pantallas/distancias.txt'] || '';
  reg.nombres = reg.guardadas.map((g) => path.basename(g.ruta));
  return reg;
}

// Las dos capturas que la sonda gasta antes de empezar a mirar.
const ARRANQUE = [plano(0), plano(0)];
function secuencia(...grids) { return ARRANQUE.concat(grids); }

const A = aleatoria(1);
const B = aleatoria(2);
const C = aleatoria(3);

// --- la regla de novedad ----------------------------------------------------
test('guarda cada pantalla nueva como JPG numerado, una vez asentada', () => {
  const reg = correr(secuencia(A, A, B, B, C, C));
  assert.equal(reg.error, undefined);
  assert.deepEqual(reg.nombres, ['p001.jpg', 'p002.jpg', 'p003.jpg']);
  assert.ok(reg.guardadas.every((g) => g.formato === 'jpg'), 'PNG con calidad <100 necesita un plugin que falta');
  assert.equal(reg.guardadas[0].ruta, '/sdcard/Pictures/dead-impact-pantallas/p001.jpg');
});

test('la misma pantalla dos veces, y al volver a ella más tarde, es un solo fichero', () => {
  const reg = correr(secuencia(A, A, A, B, B, B, A, A, B, B));
  assert.deepEqual(reg.nombres, ['p001.jpg', 'p002.jpg']);
});

test('fuera del juego (inicio, notificaciones) no captura ni cataloga, y lo cuenta en el resumen', () => {
  const JUEGO = 'games.synthez.zombie.survival.multiplayer';
  const reg = correr(secuencia(A, A, A, B, B, B), { paquete: (k) => (k >= 2 && k < 7 ? 'com.android.launcher' : JUEGO) });
  assert.deepEqual(reg.nombres, ['p001.jpg', 'p002.jpg'], 'solo las del juego, y las seis capturas siguen llegando');
  const resumen = Object.keys(reg.escritos).filter((k) => /resumen/.test(k)).map((k) => reg.escritos[k]).join('');
  assert.match(resumen, /5 vueltas fuera del juego/);
});

test('un cambio pequeño de HUD (barra de vida, contador) no es pantalla nueva', () => {
  const reg = correr(secuencia(A, A, conHudQueCambia(A), conHudQueCambia(A), A, A));
  assert.deepEqual(reg.nombres, ['p001.jpg']);
});

test('el personaje andando (cambia solo el centro enmascarado) no cuenta como nueva', () => {
  const andando = [];
  for (let k = 0; k < 12; k += 1) andando.push(conCentroDistinto(A, 100 + k));
  const reg = correr(secuencia(...andando));
  assert.equal(reg.nombres.length, 1, 'la pantalla de partida se guarda; andar por ella no añade nada');
});

test('el minimapa y el joystick tampoco cuentan: su cambio no entra en la distancia', () => {
  const reg = correr(secuencia(A, A, conMinimapaYJoystickDistintos(A, 5), conMinimapaYJoystickDistintos(A, 5)));
  assert.equal(reg.nombres.length, 1);
  assert.match(reg.distancias, /dMin=0 vista/, 'el fotograma asentado es idéntico en lo que se compara');
});

test('el ruido de compresión en todas las celdas no es pantalla nueva', () => {
  const reg = correr(secuencia(A, A, conRuido(A, 8), conRuido(A, 8)));
  assert.equal(reg.nombres.length, 1);
});

test('una pantalla nueva vista mientras se anda también se guarda: el centro se ignora, no la pantalla', () => {
  const reg = correr(secuencia(
    conCentroDistinto(A, 1), conCentroDistinto(A, 2), conCentroDistinto(A, 3),
    conCentroDistinto(B, 4), conCentroDistinto(B, 5), conCentroDistinto(B, 6)));
  assert.equal(reg.nombres.length, 2);
});

test('lo que aún cambia (apertura de un panel, andar) no se guarda a medias', () => {
  const reg = correr(secuencia(A, A, aleatoria(10), aleatoria(11), aleatoria(12), aleatoria(13), B, B));
  assert.equal(reg.nombres.length, 2, 'A y B; ninguno de los fotogramas intermedios');
});

test('compara contra TODAS las guardadas, no solo la última', () => {
  const reg = correr(secuencia(A, A, B, B, C, C, A, A, B, B, C, C));
  assert.equal(reg.nombres.length, 3);
});

// --- OCR y resumen ----------------------------------------------------------
test('el texto del OCR de cada zona y la hora acaban en resumen.txt', () => {
  const reg = correr(secuencia(A, A), {
    ocr: (r) => {
      if (r[0] === 40 && r[1] === 0) return ['MOCHILA • NIVEL 3'];
      if (r[0] === 560 && r[1] === 250) return ['¿Salir?', 'Sí'];
      return [];
    },
  });
  assert.match(reg.resumen, /p001\.jpg · \+0:03 · 21:35:11 · distancia 1 · /);
  assert.match(reg.resumen, /título izquierda «MOCHILA • NIVEL 3»/);
  assert.match(reg.resumen, /arriba centro «»/);
  assert.match(reg.resumen, /centro «¿Salir\? \| Sí»/);
});

test('si el OCR falla, la pantalla se guarda igual y el resumen lo dice', () => {
  const reg = correr(secuencia(A, A), { ocrFalla: true });
  assert.deepEqual(reg.nombres, ['p001.jpg']);
  assert.match(reg.resumen, /título izquierda «OCR falló: sin modelo»/);
});

test('el resumen y las distancias se escriben, con el motivo de parar y lo más cerca de ser nueva', () => {
  const reg = correr(secuencia(A, A, A, conHudQueCambia(A), conHudQueCambia(A), B, B));
  assert.match(reg.resumen, /terminado: 40 capturas fallidas seguidas · 2 pantallas/);
  assert.match(reg.resumen, /La pantalla repetida que más se acercó a ser nueva: distancia 0\.0[23]/);
  assert.match(reg.distancias, /dMin=1 NUEVA/);
  assert.match(reg.distancias, /dMin=0 vista/);
  assert.match(reg.distancias, /movimiento/);
});

// --- fallos -----------------------------------------------------------------
test('una captura que falla, una que lanza y un resize roto no matan la sonda', () => {
  const reg = correr(secuencia(null, 'falla', A, A, A, B, B), { resizeFalla: (n) => n === 1 });
  assert.equal(reg.error, undefined);
  assert.deepEqual(reg.nombres, ['p001.jpg', 'p002.jpg']);
  assert.match(reg.resumen, /una captura falló/);
});

test('sin ninguna captura útil se rinde tras 40 intentos y aun así escribe el resumen', () => {
  const reg = correr(() => null);
  assert.equal(reg.error, undefined);
  assert.equal(reg.nombres.length, 0);
  assert.match(reg.resumen, /la captura no funciona/);
});

test('sin permiso de captura no hace nada más que decirlo', () => {
  const reg = correr(secuencia(A, A), { sinPermiso: true });
  assert.equal(reg.error, undefined);
  assert.equal(reg.nombres.length, 0);
  assert.match(reg.resumen, /permiso de captura denegado/);
});

test('si no se puede guardar un fichero sigue con las demás', () => {
  const reg = correr(secuencia(A, A, B, B), { fallaGuardar: true });
  assert.equal(reg.error, undefined);
  assert.match(reg.resumen, /no se pudo guardar p001\.jpg/);
});

test('si getBitmap no sirve lee los grises con images.pixel', () => {
  const reg = correr(secuencia(A, A, B, B), { sinBitmap: true });
  assert.deepEqual(reg.nombres, ['p001.jpg', 'p002.jpg']);
  assert.ok(reg.pixeles >= GW * GH);
  assert.match(reg.resumen, /getPixels no sirve/);
});

// --- topes ------------------------------------------------------------------
test('para a las 120 pantallas', () => {
  const todas = [];
  for (let k = 0; k < 130; k += 1) todas.push(aleatoria(1000 + k), aleatoria(1000 + k));
  const reg = correr(secuencia(...todas));
  assert.equal(reg.nombres.length, 120);
  assert.equal(reg.nombres[119], 'p120.jpg');
  assert.match(reg.resumen, /terminado: tope de 120 pantallas · 120 pantallas/);
});

test('para a los 20 minutos', () => {
  const reg = correr((i) => (i < 2 ? plano(0) : A));
  assert.equal(reg.nombres.length, 1);
  assert.match(reg.resumen, /terminado: pasaron 20 min · 1 pantallas/);
  // 1200 s a 1,5 s por vuelta: nadie capturó de más.
  const vistas = Number(/capturas vistas (\d+)/.exec(reg.resumen)[1]);
  assert.ok(vistas >= 790 && vistas <= 800, `vistas ${vistas}`);
});

// --- contratos con AutoJS6 ----------------------------------------------------
test('nunca toca la pantalla', () => {
  const reg = correr(secuencia(A, A, B, B));
  assert.equal(reg.toques, 0);
});

test('nunca recicla el Image de captureScreen, solo las copias', () => {
  const reg = correr(secuencia(A, A, B, B));
  assert.equal(reg.originalesReciclados, 0);
  assert.ok(reg.copiasRecicladas > 0);
});

test('reduce con AREA, que promedia cada bloque', () => {
  const reg = correr(secuencia(A, A));
  assert.equal(reg.interpolaciones[0], 'AREA');
});
