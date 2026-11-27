'use strict';

// SONDA EXPLORADORA: el personaje anda solo por el Campamento y guarda lo que
// ve, para que Claude cosa el mapa sin que el owner grabe vídeos.
//
// Anda en espiral cuadrada desde donde esté (arriba, derecha, abajo, izquierda,
// con tramos cada vez más largos). Tras cada paso guarda el recorte del
// minimapa (lo que se cose) y, cada pocos pasos, la pantalla entera (lo que
// enseña las estaciones). Si un paso no mueve el minimapa, ha chocado con
// algo: deja ese tramo y sigue con el siguiente.
//
// Lo que usa está medido en el móvil: el gesto que anda (`sonda-caminar`:
// borde en 100 ms y mantener) y el minimapa como posición (`sonda-minimapa`).
//
// Cómo se usa:
//   1. Cierra el script principal («salir» en la burbuja).
//   2. Ponte en el Campamento (el punto de aparición vale).
//   3. Ejecuta este fichero desde AutoJS6, acepta la captura y vuelve al juego
//      en menos de 8 s. No toques la pantalla. Para cortarla antes, detén el
//      script en AutoJS6.
//   4. Pasa a Claude la carpeta Pictures/dead-impact-explorar/.
//
// Solo toca el joystick.

var CENTRO = { x: 367, y: 781 };
var RADIO = 130;
var RAMPA_MS = 100;
var VAIVEN = 2;
var PASO_MS = 600;
var MAX_TRAMOS = 16;          // espiral de 1,1,2,2,3,3… pasos: unos 70 pasos
var PANTALLA_CADA = 3;        // una captura de pantalla cada 3 pasos
// Menos avance que esto EN LA DIRECCIÓN del tramo = ha chocado. Un paso libre
// de 600 ms avanza ~17–21 px de minimapa; 5 px deja margen al ruido de ~1 px y
// también pilla el resbalar de lado contra una pared (moverse sin avanzar).
var MIN_AVANCE_PX = 5;
var CARPETA = files.join(files.getSdcardPath(), 'Pictures/dead-impact-explorar');

// Medidos en el móvil (2316x1080) con `sonda-minimapa`.
var MINIMAPA = { x: 108, y: 32, w: 277, h: 273 };
var TROZO = { x: 30, y: 60, w: 80, h: 80 };

var DIRECCIONES = [
  { id: 'arriba', dx: 0, dy: -1 },
  { id: 'derecha', dx: 1, dy: 0 },
  { id: 'abajo', dx: 0, dy: 1 },
  { id: 'izquierda', dx: -1, dy: 0 },
];

var lineas = [];
function anotar(texto) {
  console.log('explorar: ' + texto);
  lineas.push(texto);
}

function escribirResumen() {
  try {
    files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
  } catch (e) {
    console.log('explorar: no se pudo escribir el resumen: ' + e);
  }
}

// El trazo de `src/core/joystick-trazo.js` (copiado: una sonda corre suelta).
function andar(dir, ms) {
  var largo = Math.sqrt(dir.dx * dir.dx + dir.dy * dir.dy);
  var borde = [Math.round(CENTRO.x + (dir.dx / largo) * RADIO), Math.round(CENTRO.y + (dir.dy / largo) * RADIO)];
  var puntos = [[CENTRO.x, CENTRO.y], borde];
  var vaivenes = Math.round(((RADIO / RAMPA_MS) * (ms - RAMPA_MS)) / VAIVEN);
  for (var k = 0; k < vaivenes; k += 1) puntos.push(k % 2 === 0 ? [borde[0] + VAIVEN, borde[1]] : borde);
  return gesture.apply(null, [ms].concat(puntos));
}

function capturar() {
  try {
    var frame = images.captureScreen();
    return frame ? images.copy(frame) : null;
  } catch (e) {
    anotar('captura falló: ' + e);
    return null;
  }
}

function liberar(imagen) {
  try { if (imagen) imagen.recycle(); } catch (e) { /* ya liberada */ }
}

function guardar(imagen, nombre) {
  try {
    images.save(imagen, files.join(CARPETA, nombre), 'jpg', 95);
  } catch (e) {
    anotar('no se pudo guardar ' + nombre + ': ' + e);
  }
}

function minimapaDe(frame) {
  return images.clip(frame, MINIMAPA.x, MINIMAPA.y, MINIMAPA.w, MINIMAPA.h);
}

// Cuánto se ha movido el personaje entre dos minimapas, en px de minimapa, o
// null si no se encuentra el trozo.
function movimiento(anterior, actual) {
  try {
    var trozo = images.clip(actual, TROZO.x, TROZO.y, TROZO.w, TROZO.h);
    var donde = images.findImage(anterior, trozo, { threshold: 0.7, level: 0 });
    liberar(trozo);
    return donde ? { x: donde.x - TROZO.x, y: donde.y - TROZO.y } : null;
  } catch (e) {
    anotar('no se pudo medir: ' + e);
    return null;
  }
}

function numero(n) {
  return n < 10 ? '00' + n : (n < 100 ? '0' + n : '' + n);
}

files.ensureDir(files.join(CARPETA, 'x'));

if (!images.requestScreenCapture({ oneShot: false })) {
  anotar('permiso de captura denegado — no se puede seguir');
  escribirResumen();
  exit();
}
var prueba = capturar();
if (!prueba) {
  images.requestScreenCapture({ oneShot: false });
  prueba = capturar();
}
if (!prueba) {
  anotar('la captura no funciona: cierra el script principal y vuelve a probar');
  escribirResumen();
  exit();
}
liberar(prueba);

toast('Explorar: vuelve al juego, 8 s');
anotar('8 s para volver al juego. No toques la pantalla.');
sleep(8000);

// La primera captura tras volver al juego salió cortada en sonda-caminar.
liberar(capturar());
sleep(500);

var paso = 0;
var frame0 = capturar();
if (!frame0) {
  anotar('sin captura inicial');
  escribirResumen();
  exit();
}
var anterior = minimapaDe(frame0);
guardar(anterior, 'm' + numero(paso) + '.jpg');
guardar(frame0, 'p' + numero(paso) + '.jpg');
liberar(frame0);
anotar('lectura: m<n>.jpg es el minimapa tras el paso n y p<n>.jpg la pantalla; (x, y) es lo que anduvo en px de minimapa (arriba = y negativa).');

for (var t = 0; t < MAX_TRAMOS; t += 1) {
  var dir = DIRECCIONES[t % 4];
  var pasos = Math.floor(t / 2) + 1;
  for (var k = 0; k < pasos; k += 1) {
    var hecho;
    try {
      hecho = andar(dir, PASO_MS);
    } catch (e) {
      hecho = 'ERROR ' + e;
    }
    sleep(300);
    var frame = capturar();
    if (!frame) continue;
    paso += 1;
    var mini = minimapaDe(frame);
    var mov = movimiento(anterior, mini);
    guardar(mini, 'm' + numero(paso) + '.jpg');
    if (paso % PANTALLA_CADA === 0) guardar(frame, 'p' + numero(paso) + '.jpg');
    liberar(frame);
    var avance = mov === null ? null : mov.x * dir.dx + mov.y * dir.dy;
    var chocado = avance !== null && avance < MIN_AVANCE_PX;
    anotar('paso ' + paso + ' · tramo ' + (t + 1) + ' ' + dir.id + ' · gesto ' + hecho + ' · '
      + (mov ? '(' + mov.x + ', ' + mov.y + ')' : 'sin medir') + (chocado ? ' · CHOCADO, siguiente tramo' : ''));
    liberar(anterior);
    anterior = mini;
    if (chocado) break;
  }
}
liberar(anterior);

anotar('terminado: ' + paso + ' pasos. Capturas y resumen en ' + CARPETA);
escribirResumen();
toast('Explorar: terminado');
