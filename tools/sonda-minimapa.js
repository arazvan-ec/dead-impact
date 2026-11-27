'use strict';

// SONDA: ¿sirve el minimapa para saber dónde está el personaje?
//
// Premisa de PR-4b (`docs/plans/campamento-flows.md`): el minimapa está
// centrado en el personaje y su contenido se mueve al revés de lo que anda, a
// escala ~1:12 (medido en las fotos de `sonda-caminar`). Esta sonda mide en el
// móvil lo que falta antes de construir «ir a un sitio»:
//   1. si buscar un trozo del minimapa actual dentro de uno de referencia da
//      la posición, y con qué precisión;
//   2. cuánto se mueve el minimapa por cada paso de joystick en cada dirección.
//
// Hace un cuadrado (arriba, derecha, abajo, izquierda) y vuelve al punto de
// partida: si la localización es buena, la última posición sale cerca de (0, 0).
//
// Cómo se usa:
//   1. Cierra el script principal («salir» en la burbuja).
//   2. Ponte en el Campamento, en terreno abierto con sitio para andar ~2 s
//      en cada dirección (el punto de aparición vale).
//   3. Ejecuta este fichero desde AutoJS6, acepta la captura y vuelve al juego
//      en menos de 8 s. No toques la pantalla hasta que salga «terminado».
//   4. Pasa a Claude la carpeta Pictures/dead-impact-sonda-minimapa/.
//
// Solo toca el joystick.

var CENTRO = { x: 367, y: 781 };
var RADIO = 130;
var RAMPA_MS = 100;          // medido con sonda-caminar: borde en 100 ms y mantener
var VAIVEN = 2;
var PASO_MS = 800;
var CARPETA = files.join(files.getSdcardPath(), 'Pictures/dead-impact-sonda-minimapa');

// Interior del minimapa en píxeles del móvil (2316x1080), medido en las fotos.
var MINIMAPA = { x: 108, y: 32, w: 277, h: 273 };
// Dos trozos del minimapa actual, lejos del centro (donde está la flecha del
// personaje, que no se mueve y engañaría a la búsqueda). Coordenadas dentro
// del minimapa.
// A ~28 px de minimapa por tramo, los trozos quedan dentro de la referencia
// con margen en todo el cuadrado (la flecha está hacia (138, 136)).
var TROZOS = [
  { x: 30, y: 60, w: 80, h: 80 },
  { x: 150, y: 150, w: 80, h: 80 },
];

var LEGS = [
  { id: 'arriba', dir: { dx: 0, dy: -1 } },
  { id: 'derecha', dir: { dx: 1, dy: 0 } },
  { id: 'abajo', dir: { dx: 0, dy: 1 } },
  { id: 'izquierda', dir: { dx: -1, dy: 0 } },
];

var lineas = [];
function anotar(texto) {
  console.log('minimapa: ' + texto);
  lineas.push(texto);
}

// El mismo trazo que `src/core/joystick-trazo.js` (copiado: una sonda corre
// suelta y no puede requerir fuera de su carpeta). Borde en RAMPA_MS y
// mantener con un vaivén de VAIVEN px, porque `gesture` reparte el tiempo por
// longitud de camino.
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

function recortarMinimapa(frame) {
  return images.clip(frame, MINIMAPA.x, MINIMAPA.y, MINIMAPA.w, MINIMAPA.h);
}

function guardar(imagen, nombre) {
  try {
    images.save(imagen, files.join(CARPETA, nombre), 'jpg', 95);
  } catch (e) {
    anotar('no se pudo guardar ' + nombre + ': ' + e);
  }
}

function liberar(imagen) {
  try { if (imagen) imagen.recycle(); } catch (e) { /* ya liberada */ }
}

// Dónde está el personaje respecto a la referencia, en px de minimapa: cada
// trozo del minimapa actual se busca en el de referencia. Si el personaje sube,
// el mundo baja en el minimapa, así que el trozo aparece MÁS ARRIBA en la
// referencia: `donde - trozo` es el desplazamiento del personaje.
function localizar(referencia, actual) {
  var resultados = [];
  for (var k = 0; k < TROZOS.length; k += 1) {
    var t = TROZOS[k];
    try {
      var trozo = images.clip(actual, t.x, t.y, t.w, t.h);
      // `level: 0`: búsqueda a resolución completa. En automático, con un trozo
      // de 80 px, la búsqueda gruesa trabajaría a ~20 px y los iconos y la
      // niebla podrían perder el sitio bueno; 277x273 entero es barato.
      var donde = images.findImage(referencia, trozo, { threshold: 0.7, level: 0 });
      liberar(trozo);
      if (donde) resultados.push({ x: donde.x - t.x, y: donde.y - t.y, trozo: k + 1 });
    } catch (e) {
      anotar('no se pudo buscar el trozo ' + (k + 1) + ': ' + e);
    }
  }
  return resultados;
}

function texto(resultados) {
  if (resultados.length === 0) return 'no localizado';
  return resultados.map(function (r) { return 'trozo ' + r.trozo + ' → (' + r.x + ', ' + r.y + ')'; }).join(' · ');
}

files.ensureDir(files.join(CARPETA, 'x'));

if (!images.requestScreenCapture({ oneShot: false })) {
  anotar('permiso de captura denegado — no se puede seguir');
  exit();
}
var prueba = capturar();
if (!prueba) {
  images.requestScreenCapture({ oneShot: false });
  prueba = capturar();
}
if (!prueba) {
  anotar('la captura no funciona: cierra el script principal y vuelve a probar');
  files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
  exit();
}
liberar(prueba);

toast('Sonda minimapa: vuelve al juego, 8 s');
anotar('8 s para volver al juego. No toques la pantalla.');
sleep(8000);

// La primera captura tras volver al juego salió cortada en sonda-caminar: se
// descarta una antes de la referencia.
liberar(capturar());
sleep(500);
var frameRef = capturar();
if (!frameRef) {
  anotar('sin captura de referencia');
  files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
  exit();
}
var referencia = recortarMinimapa(frameRef);
guardar(frameRef, '0-referencia-pantalla.jpg');
guardar(referencia, '0-referencia-minimapa.jpg');
anotar('lectura: (x, y) es dónde está el personaje respecto al punto de partida, en px de minimapa y en el sentido de la pantalla: andar hacia arriba da y negativa.');

for (var i = 0; i < LEGS.length; i += 1) {
  var leg = LEGS[i];
  var hecho;
  try {
    hecho = andar(leg.dir, PASO_MS);
  } catch (e) {
    hecho = 'ERROR ' + e;
  }
  sleep(500);
  var frame = capturar();
  if (!frame) {
    anotar((i + 1) + ' ' + leg.id + ' · sin captura');
    continue;
  }
  var mini = recortarMinimapa(frame);
  anotar((i + 1) + ' ' + leg.id + ' ' + PASO_MS + ' ms · gesto ' + hecho + ' · ' + texto(localizar(referencia, mini)));
  guardar(frame, (i + 1) + '-' + leg.id + '-pantalla.jpg');
  guardar(mini, (i + 1) + '-' + leg.id + '-minimapa.jpg');
  liberar(mini);
  liberar(frame);
  sleep(700);
}

files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
anotar('terminado. Capturas y resumen en ' + CARPETA);
toast('Sonda minimapa: terminado');
