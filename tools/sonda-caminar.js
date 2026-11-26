'use strict';

// SONDA: ¿qué gesto mueve de verdad al personaje con el joystick?
//
// El 2026-11-26 el grabador de rutas mandó 43 gestos `WALK REAL` y el personaje
// no se movió. Esta sonda prueba la premisa antes de arreglar nada: hace varios
// gestos distintos sobre el joystick y, para cada uno, guarda una captura antes
// y otra después. Mide cuánto se ha movido la cámara (que sigue al personaje)
// buscando un trozo de suelo de la captura «antes» dentro de la «después».
//
// Cómo se usa:
//   1. Cierra el script principal (botón «salir» de la burbuja): dos scripts
//      se pelean por la captura de pantalla.
//   2. Ponte en el Campamento, en terreno abierto.
//   3. Ejecuta este fichero desde AutoJS6, acepta la captura y vuelve al juego
//      en menos de 8 s. No toques la pantalla hasta que salga «terminado».
//   4. Pasa a Claude la carpeta Pictures/dead-impact-sonda/ (capturas + resumen).
//
// No pulsa ningún botón del juego: solo toca dentro del joystick.

var CENTRO = { x: 367, y: 781 };
var RADIO = 130;
var CARPETA = files.join(files.getSdcardPath(), 'Pictures/dead-impact-sonda');

// Trozo de suelo que se busca entre capturas: lejos del personaje (que está en
// el centro y se mueve con la cámara) y lejos del HUD.
// Dos parches, por si uno cae sobre algo que se mueve solo o sobre suelo
// repetitivo: se usa el primero que se encuentre. Los dos a la izquierda del
// personaje (centro de pantalla) y lejos de los botones de combate de la derecha.
var PARCHES = [
  { x: 700, y: 260, w: 260, h: 220 },
  { x: 700, y: 700, w: 260, h: 220 },
];

function punto(dx, dy, radio) {
  return [CENTRO.x + dx * radio, CENTRO.y + dy * radio];
}

// `gesture` reparte la duración a lo largo del CAMINO a velocidad constante:
// repetir un punto no añade tiempo, así que «mantener el dedo» no se puede
// pedir con puntos repetidos. Se pide alargando el camino donde hay que
// quedarse: un vaivén de 2 px en ese sitio. `recorrido` recibe tramos
// {hasta: [x, y], ms} y fabrica un único camino en el que cada tramo ocupa la
// parte del tiempo que pide, ya sea moverse o quedarse quieto.
var VAIVEN = 2;

function recorrido(desde, tramos) {
  var total = 0;
  var velocidad = 0;
  var actual = desde;
  tramos.forEach(function (t) {
    total += t.ms;
    var d = Math.sqrt(Math.pow(t.hasta[0] - actual[0], 2) + Math.pow(t.hasta[1] - actual[1], 2));
    if (d / t.ms > velocidad) velocidad = d / t.ms;
    actual = t.hasta;
  });
  if (velocidad === 0) velocidad = VAIVEN / 10;
  var puntos = [desde];
  actual = desde;
  tramos.forEach(function (t) {
    var d = Math.sqrt(Math.pow(t.hasta[0] - actual[0], 2) + Math.pow(t.hasta[1] - actual[1], 2));
    if (d > 0) puntos.push(t.hasta);
    var vaivenes = Math.round((velocidad * t.ms - d) / VAIVEN);
    for (var k = 0; k < vaivenes; k += 1) {
      puntos.push(k % 2 === 0 ? [t.hasta[0] + VAIVEN, t.hasta[1]] : t.hasta);
    }
    actual = t.hasta;
  });
  return { ms: total, puntos: puntos };
}

function gestoDe(tramos) {
  var r = recorrido([CENTRO.x, CENTRO.y], tramos);
  return gesture.apply(null, [r.ms].concat(r.puntos));
}

var C = [CENTRO.x, CENTRO.y];

// Cada variante dice qué hace y devuelve lo que devolvió AutoJS6. Se alternan
// arriba y abajo para que el personaje no se aleje mucho.
var VARIANTES = [
  {
    id: 'A-actual',
    que: 'gesture 600 ms arrastrando del centro al borde todo el rato (lo que hace hoy el grabador), arriba',
    hacer: function () { return gesture(600, C, punto(0, -1, RADIO)); },
  },
  {
    id: 'B-borde-y-mantener',
    que: 'al borde en 100 ms y mantener 500 ms, abajo',
    hacer: function () { return gestoDe([{ hasta: punto(0, 1, RADIO), ms: 100 }, { hasta: punto(0, 1, RADIO), ms: 500 }]); },
  },
  {
    id: 'C-pausa-en-el-centro',
    que: 'quieto en el centro 300 ms, al borde en 100 ms y mantener 400 ms, arriba',
    hacer: function () {
      return gestoDe([{ hasta: C, ms: 300 }, { hasta: punto(0, -1, RADIO), ms: 100 }, { hasta: punto(0, -1, RADIO), ms: 400 }]);
    },
  },
  {
    // `swipe` sería igual que A: en AutoJS6 press, swipe y gesture son el mismo
    // camino (GlobalActionAutomator). En su lugar se prueba OTRO punto de
    // apoyo, por si el centro medido sobre el vídeo cae fuera de la zona.
    id: 'D-otro-punto',
    que: 'como B pero apoyando en (480, 860): al borde en 100 ms y mantener 500 ms, abajo',
    hacer: function () {
      var r = recorrido([480, 860], [{ hasta: [480, 860 + RADIO], ms: 100 }, { hasta: [480, 860 + RADIO], ms: 500 }]);
      return gesture.apply(null, [r.ms].concat(r.puntos));
    },
  },
  {
    id: 'E-mantener-largo',
    que: 'al borde en 100 ms y mantener 2400 ms, arriba',
    hacer: function () { return gestoDe([{ hasta: punto(0, -1, RADIO), ms: 100 }, { hasta: punto(0, -1, RADIO), ms: 2400 }]); },
  },
  {
    id: 'F-control-quieto',
    que: 'press 600 ms en el centro sin mover el dedo (control: no debería andar)',
    hacer: function () { return press(CENTRO.x, CENTRO.y, 600); },
  },
];

var lineas = [];
function anotar(texto) {
  console.log('caminar: ' + texto);
  lineas.push(texto);
}

// Copia el frame: el Image de captureScreen no se recicla y puede repetirse si
// se pide muy seguido, así que «antes» y «después» se guardan como copias.
function capturar() {
  try {
    var frame = images.captureScreen();
    return frame ? images.copy(frame) : null;
  } catch (e) {
    anotar('captura falló: ' + e);
    return null;
  }
}

function desplazamiento(antes, despues) {
  try {
    return buscarSuelo(antes, despues);
  } catch (e) {
    anotar('no se pudo medir: ' + e);
    return null;
  }
}

function buscarSuelo(antes, despues) {
  for (var k = 0; k < PARCHES.length; k += 1) {
    var p = PARCHES[k];
    var parche = images.clip(antes, p.x, p.y, p.w, p.h);
    var donde = images.findImage(despues, parche, { threshold: 0.7 });
    parche.recycle();
    if (donde) return { dx: donde.x - p.x, dy: donde.y - p.y, parche: k + 1 };
  }
  return null;
}

// JPG y no PNG: en AutoJS6 6.8.0, `images.save` en PNG con calidad < 100 pide
// el plugin «Image Quantization», que el móvil no tiene, y la sonda moría en la
// primera captura (2026-11-26). Y guardar nunca corta la sonda: si falla, se
// anota y se sigue, porque la medida ya está hecha en memoria.
function guardar(imagen, nombre) {
  try {
    images.save(imagen, files.join(CARPETA, nombre), 'jpg', 90);
  } catch (e) {
    anotar('no se pudo guardar ' + nombre + ': ' + e);
  }
}

files.ensureDir(files.join(CARPETA, 'x'));

if (!images.requestScreenCapture({ oneShot: false })) {
  anotar('permiso de captura denegado — no se puede seguir');
  exit();
}
// Captura de prueba ANTES de la cuenta atrás: en este móvil la proyección ya
// dijo «sí» y después no dio imagen (ver src/autojs/env.js). Un reintento.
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
prueba.recycle();

toast('Sonda caminar: vuelve al juego, 8 s');
anotar('8 s para volver al juego. No toques la pantalla.');
sleep(8000);

anotar('lectura: andar hacia ARRIBA mueve el suelo hacia ABAJO (dy positivo), y al revés.');
anotar('dispositivo ' + device.width + 'x' + device.height + ' · joystick (' + CENTRO.x + ', ' + CENTRO.y + ') radio ' + RADIO);

for (var i = 0; i < VARIANTES.length; i += 1) {
  var v = VARIANTES[i];
  sleep(1200);
  var antes = capturar();
  var t0 = Date.now();
  var devuelto;
  try {
    devuelto = v.hacer();
  } catch (e) {
    devuelto = 'ERROR ' + e;
  }
  var ms = Date.now() - t0;
  sleep(500);
  var despues = capturar();

  var mov = antes && despues ? desplazamiento(antes, despues) : null;
  var texto = mov
    ? 'cámara movida (' + mov.dx + ', ' + mov.dy + ') px (parche ' + mov.parche + '), ' + Math.round(Math.sqrt(mov.dx * mov.dx + mov.dy * mov.dy)) + ' px'
    : 'no se encontró el suelo en la captura «después» (se movió mucho, o no hay captura)';
  anotar(v.id + ' · devolvió ' + devuelto + ' · duró ' + ms + ' ms · ' + texto);
  anotar('   ' + v.que);

  if (antes) {
    guardar(antes, (i + 1) + '-' + v.id + '-antes.jpg');
    try { antes.recycle(); } catch (e) { /* images.save puede haberla liberado ya */ }
  }
  if (despues) {
    guardar(despues, (i + 1) + '-' + v.id + '-despues.jpg');
    try { despues.recycle(); } catch (e) { /* images.save puede haberla liberado ya */ }
  }
}

files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
anotar('terminado. Capturas y resumen en ' + CARPETA);
toast('Sonda caminar: terminado');
