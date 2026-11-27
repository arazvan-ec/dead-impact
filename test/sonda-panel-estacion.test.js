'use strict';

// La sonda del panel decide si la ronda del Campamento puede fiarse del OCR
// para (1) saber en qué estación está y (2) no pulsar nunca «Acelerar», que
// gasta gemas y está donde «Crear». Se prueba que corre de punta a punta en
// Node con un doble de ocr.detect, que parsea «Se puede crear: N», que solo da
// «Crear» cuando el botón es claramente «Crear», y que no pulsa nada.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RUTA_SONDA = path.join(__dirname, '..', 'tools', 'sonda-panel-estacion.js');
const CLAVES = ['images', 'files', 'toast', 'sleep', 'exit', 'ocr', 'device',
  'press', 'click', 'gesture', 'swipe', 'tap', 'longClick', 'Tap', 'Swipe'];

const R_TITULO = '110,25,500,75';
const R_FILAS = ['280,221,330,50', '280,412,330,50', '280,603,330,50', '280,794,330,50'];
const R_BOTON = '1500,940,610,86';

function caja(label, confidence, l, t, r, b) {
  return { label, confidence, bounds: { left: l, top: t, right: r, bottom: b } };
}

// Escenario de panel: lo que devuelve ocr.detect por región.
function panel(opciones) {
  const o = Object.assign({
    titulo: 'FUNDICIÓN • VII',
    filas: ['Se puede crear: 3', 'Se puede crear: 0', 'Se puede crear: 12', 'Se puede crear: 1'],
    boton: 'Crear',
    confBoton: 0.95,
  }, opciones || {});
  const mapa = {};
  mapa[R_TITULO] = [caja(o.titulo, 0.97, 5, 8, 190, 40)];
  R_FILAS.forEach((r, i) => { mapa[r] = [caja(o.filas[i], 0.9, 2, 4, 300, 30)]; });
  mapa[R_BOTON] = o.boton === null ? [] : [caja(o.boton, o.confBoton, 200, 20, 400, 60)];
  return mapa;
}

// `escenario` puede ser un mapa o una función (lectura 1..3) que devuelve el mapa.
function correrSonda(escenario, opciones) {
  const o = opciones || {};
  const reg = {
    guardadas: [], escrito: null, capturas: 0, clips: [], recortesLiberados: 0,
    framesLiberados: 0, ocrLlamadas: 0, toques: [], salida: false,
  };
  const previos = {};
  CLAVES.forEach((k) => { previos[k] = globalThis[k]; });
  const logPrevio = console.log;
  let lectura = 0;
  globalThis.images = {
    requestScreenCapture: (op) => { reg.opciones = op; return true; },
    captureScreen: () => {
      reg.capturas += 1;
      const id = reg.capturas;
      const tam = o.captura || { width: 2316, height: 1080 };
      return { id, frame: true, width: tam.width, height: tam.height, recycle: () => { reg.framesLiberados += 1; } };
    },
    clip: (frame, x, y, w, h) => {
      reg.clips.push({ frameId: frame.id, region: [x, y, w, h] });
      return { region: [x, y, w, h].join(','), recycle: () => { reg.recortesLiberados += 1; } };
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
  globalThis.sleep = (ms) => { reg.esperas = (reg.esperas || []).concat(ms); };
  globalThis.exit = () => { reg.salida = true; throw new Error('exit'); };
  if (o.sinOcr) {
    delete globalThis.ocr;
  } else {
    globalThis.ocr = {
      detect: (img) => {
        reg.ocrLlamadas += 1;
        if (img.region === R_TITULO) lectura += 1;
        if (o.ocrFalla && img.region === R_BOTON) throw new Error('modelo no cargado\n  at x');
        const mapa = typeof escenario === 'function' ? escenario(lectura) : escenario;
        return mapa[img.region] || [];
      },
    };
  }
  if (o.pantalla) globalThis.device = o.pantalla; else delete globalThis.device;
  ['press', 'click', 'gesture', 'swipe', 'tap', 'longClick', 'Tap', 'Swipe'].forEach((n) => {
    globalThis[n] = (...args) => { reg.toques.push(n); return true; };
  });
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

// Línea «veredicto:» de la lectura 1.
function veredicto(reg) {
  const m = /^ {2}veredicto: (.*)$/m.exec(reg.escrito.texto);
  assert.ok(m, 'sin línea de veredicto:\n' + reg.escrito.texto);
  return m[1];
}

function unPanel(opciones) {
  const reg = correrSonda(panel(opciones));
  assert.equal(reg.error, undefined);
  return reg;
}

test('de punta a punta: lee título, 4 filas y botón en 3 lecturas y da el veredicto', () => {
  const reg = unPanel();
  assert.deepEqual(reg.opciones, { oneShot: false });
  assert.equal(reg.ocrLlamadas, 3 * 6);
  assert.equal(reg.escrito.ruta, '/sdcard/Pictures/dead-impact-sonda-panel/resumen.txt');
  const t = reg.escrito.texto;
  assert.match(t, /lectura 1\/3/);
  assert.match(t, /lectura 3\/3/);
  assert.match(t, /título \[110,25,500,75\]: «FUNDICIÓN • VII» conf 0\.97 · 1 cajas · \d+ ms/);
  assert.match(t, /fila 3 \[280,603,330,50\]: «Se puede crear: 12» conf 0\.90/);
  assert.match(t, /botón \[1500,940,610,86\]: «Crear» conf 0\.95/);
  assert.equal(veredicto(reg), 'estación FUNDICION (nivel VII, conocida) · N por fila = 3, 0, 12, 1 · botón Crear');
  assert.match(t, /estabilidad \(3 lecturas\): veredicto ESTABLE · texto OCR idéntico sí/);
  assert.match(t, /veredicto final: estación FUNDICION/);
});

test('mide la caja del título en píxeles del móvil y sugiere una región con margen', () => {
  const t = unPanel().escrito.texto;
  // región (110,25) + bounds (5,8)-(190,40)
  assert.match(t, /título · caja \(115,33\)-\(300,65\)/);
  assert.match(t, /caja del título medida: \(115,33\)-\(300,65\), 185x32 px; región actual \[110,25,500,75\]/);
  assert.match(t, /región sugerida con margen de 20 px: \[95,13,225,72\]/);
});

test('descarta la primera captura tras volver al juego y no recicla ningún frame', () => {
  const reg = unPanel();
  assert.equal(reg.capturas, 1 + 3);
  assert.ok(reg.clips.every((c) => c.frameId !== 1), 'la captura de descarte no se lee');
  assert.equal(reg.framesLiberados, 0, 'el Image de captureScreen no se recicla');
  assert.equal(reg.recortesLiberados, 3 * 6, 'los recortes sí');
  assert.ok(reg.esperas.indexOf(8000) === 0, 'primero los 8 s para volver al juego');
  assert.equal(reg.esperas.filter((ms) => ms === 1000).length, 2, 'lecturas separadas 1 s');
});

test('guarda pantalla y recortes en JPG en Pictures/dead-impact-sonda-panel, nunca PNG', () => {
  const reg = unPanel();
  assert.equal(reg.guardadas.length, 3 * (1 + 6));
  reg.guardadas.forEach((g) => {
    assert.equal(g.formato, 'jpg');
    assert.match(g.ruta, /^\/sdcard\/Pictures\/dead-impact-sonda-panel\/L[123]-(pantalla|titulo|fila[1-4]|boton)\.jpg$/);
  });
});

test('lee las regiones del documento del panel', () => {
  const reg = unPanel();
  const regiones = reg.clips.filter((c) => c.frameId === 2).map((c) => c.region.join(','));
  assert.deepEqual(regiones, [R_TITULO].concat(R_FILAS, [R_BOTON]));
});

// --- «Se puede crear: N» ------------------------------------------------------

const CASOS_N = [
  ['Se puede crear: 3', '3'],
  ['SE PUEDE CREAR:0', '0'],
  ['se puede crear : 12', '12'],
  ['Sé pùede créar: 7', '7'],
  ['Se puede crear 4', '4'],
  ['SE PUEDE CREAR: 20', '20'],
  ['Se puede crear:', '?'],
  ['No hay materiales', '?'],
  ['', '?'],
];

CASOS_N.forEach(([texto, esperado]) => {
  test('«' + texto + '» da N = ' + esperado, () => {
    const reg = unPanel({ filas: [texto, texto, texto, texto] });
    assert.match(veredicto(reg), new RegExp('N por fila = ' + [esperado, esperado, esperado, esperado].join(', ').replace(/\?/g, '\\?')));
  });
});

test('una fila sin texto no tumba el resto: cada fila lleva su N', () => {
  const reg = unPanel({ filas: ['Se puede crear: 2', 'otra cosa', 'SE PUEDE CREAR:0', 'Se puede crear: 9'] });
  assert.match(veredicto(reg), /N por fila = 2, \?, 0, 9/);
});

// --- Título ------------------------------------------------------------------

[
  ['FUNDICIÓN • VII', 'FUNDICION', 'VII', 'conocida'],
  ['Fundicion • VII', 'FUNDICION', 'VII', 'conocida'],
  ['BANCO DE CARPINTERO • VII', 'BANCO DE CARPINTERO', 'VII', 'conocida'],
  ['BANCO DE CARPINTERO e VII', 'BANCO DE CARPINTERO', 'VII', 'conocida'],
  ['MESA DE COSTURA • VII', 'MESA DE COSTURA', 'VII', 'conocida'],
  ['AHUMADERO', 'AHUMADERO', null, 'conocida'],
].forEach(([titulo, nombre, nivel, conocida]) => {
  test('título «' + titulo + '» da la estación ' + nombre, () => {
    const v = veredicto(unPanel({ titulo }));
    const nivelTxt = nivel === null ? 'sin nivel' : 'nivel ' + nivel;
    assert.ok(v.startsWith('estación ' + nombre + ' (' + nivelTxt + ', ' + conocida + ')'), v);
  });
});

test('un título que no es de una estación conocida no se da por bueno', () => {
  assert.match(veredicto(unPanel({ titulo: 'MEJORA DE ARMA • III' })), /estación MEJORA DE ARMA \(nivel III, NO está en la lista\)/);
});

test('sin texto en el título, la estación es desconocida', () => {
  const mapa = panel();
  mapa[R_TITULO] = [];
  const reg = correrSonda(mapa);
  assert.match(veredicto(reg), /^estación desconocida \(sin nivel, NO está en la lista\)/);
  assert.match(reg.escrito.texto, /caja del título: no se midió/);
});

// --- Botón: solo es Crear si es claramente «Crear» ----------------------------

function botonDe(texto, conf) {
  const v = veredicto(unPanel({ boton: texto, confBoton: conf === undefined ? 0.95 : conf }));
  return /botón (\S+)$/.exec(v)[1];
}

['Crear', 'CREAR', 'crear', 'Créar', ' Crear ', 'Crear 💎'].forEach((texto) => {
  test('«' + texto + '» es Crear', () => {
    assert.equal(botonDe(texto), 'Crear');
  });
});

['Acelerar', 'ACELERAR', 'Acelerar 💎 45', 'Acelerar 25', 'Aceleror', 'Acelcrar', 'Acelerar Crear', 'Crear Acelerar'].forEach((texto) => {
  test('«' + texto + '» es Acelerar', () => {
    assert.equal(botonDe(texto), 'Acelerar');
  });
});

['Crea', 'Creat', 'Creare', 'Crear r', 'Cr ear', 'Cerrar', 'Cancelar', 'Recoger', 'Crear todo', '', '💎 45', '3'].forEach((texto) => {
  test('«' + texto + '» NO es Crear ni Acelerar: desconocido', () => {
    assert.equal(botonDe(texto), 'desconocido');
  });
});

test('«Crear» con poca confianza NO es Crear', () => {
  assert.equal(botonDe('Crear', 0.59), 'desconocido');
  assert.equal(botonDe('Crear', 0.6), 'Crear');
});

test('«Crear» sin dato numérico de confianza NO es Crear: cuenta como confianza 0', () => {
  assert.equal(botonDe('Crear', null), 'desconocido');
});

test('un botón del que el OCR no devuelve cajas es desconocido', () => {
  assert.match(veredicto(unPanel({ boton: null })), /botón desconocido$/);
});

test('nada que no sea «Crear» limpio llega a decir Crear (barrido de lecturas torcidas)', () => {
  const torcidas = ['Acelerar', 'Aceleraar', 'Crear Acelerar', 'Crea', 'Creary', 'Crear2x', 'Crea r', 'xCrear', 'Cear', 'Cerar', 'Acelerar Crear 💎', 'Cancelar', '—', 'Recoger todo'];
  const comoCrear = torcidas.filter((t) => botonDe(t) === 'Crear');
  // «Crear2x» tiene la palabra «crear» y «x» aparte: las cifras y signos separan palabras.
  assert.deepEqual(comoCrear, []);
});

// --- Estabilidad -------------------------------------------------------------

test('si las lecturas discrepan lo dice: INESTABLE y sin veredicto final', () => {
  const reg = correrSonda((lectura) => panel(lectura === 2 ? { filas: ['Se puede crear: 3', 'Se puede crear: 1', 'Se puede crear: 12', 'Se puede crear: 1'] } : {}));
  assert.equal(reg.error, undefined);
  assert.match(reg.escrito.texto, /veredicto INESTABLE · texto OCR idéntico no/);
  assert.doesNotMatch(reg.escrito.texto, /veredicto final/);
});

test('cambia solo el texto pero no el veredicto: estable, con el texto distinto anotado', () => {
  const reg = correrSonda((lectura) => panel(lectura === 3 ? { boton: 'CREAR' } : {}));
  assert.match(reg.escrito.texto, /veredicto ESTABLE · texto OCR idéntico no/);
});

// --- Fallos de entorno -------------------------------------------------------

test('sin ocr.detect en este AutoJS6 lo dice y para antes de capturar', () => {
  const reg = correrSonda(panel(), { sinOcr: true });
  assert.equal(reg.salida, true);
  assert.equal(reg.capturas, 0);
  assert.match(reg.escrito.texto, /no tiene ocr\.detect/);
});

test('si ocr.detect falla en una región lo anota y sigue con las demás', () => {
  const reg = correrSonda(panel(), { ocrFalla: true });
  assert.equal(reg.error, undefined);
  assert.match(reg.escrito.texto, /botón \[1500,940,610,86\]: ERROR Error: modelo no cargado · \d+ ms/);
  assert.match(veredicto(reg), /botón desconocido$/);
  assert.match(veredicto(reg), /estación FUNDICION/);
});

test('avisa si la CAPTURA no es 2316x1080 (no `device`, que sigue a AutoJS6 en vertical)', () => {
  const reg = correrSonda(panel(), { captura: { width: 1080, height: 2316 } });
  assert.match(reg.escrito.texto, /AVISO: captura de 1080x2316/);
  const ok = correrSonda(panel(), { pantalla: { width: 1080, height: 2316 } });
  assert.doesNotMatch(ok.escrito.texto, /AVISO/, 'AutoJS6 en vertical no es motivo de aviso');
});

// --- No pulsa nada -----------------------------------------------------------

test('no llama a press, click, gesture, swipe ni tap en toda la ejecución', () => {
  const reg = unPanel();
  assert.deepEqual(reg.toques, []);
});

test('el código de la sonda no contiene ninguna llamada de toque', () => {
  const fuente = fs.readFileSync(RUTA_SONDA, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '');
  const toque = /\b(press|click|longClick|gesture|gestures|swipe|Swipe|Tap|tap|setText|input|shell|RootAutomator|performAction)\s*\(/;
  assert.doesNotMatch(fuente, toque);
});

test('el panel de la sonda es ES5 para Rhino: sin flechas, let, const ni plantillas', () => {
  const fuente = fs.readFileSync(RUTA_SONDA, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/\/\/.*$/gm, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, "''");
  assert.doesNotMatch(fuente, /=>|\blet\b|\bconst\b|`|\.\.\.|\?\./);
});
