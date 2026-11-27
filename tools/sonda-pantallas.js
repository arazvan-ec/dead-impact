'use strict';

// SONDA DE PANTALLAS: corre de fondo mientras el owner juega normal y guarda
// cada pantalla NUEVA que ve, con el texto que lee el OCR en sus títulos. Es
// la sonda A3 de `docs/plans/atlas-del-juego.md`: sustituye a los vídeos para
// saber cómo se llama cada pantalla en español y cómo se ve en este móvil.
//
// Cada ~1,5 s captura, reduce la imagen a una rejilla de grises y la compara
// con las pantallas ya guardadas. Solo guarda `pNNN.jpg` si pasa tres filtros:
//
//   1. Se mira SOLO lo que no es mundo 3D en movimiento. Se ignoran el centro
//      de la pantalla (donde anda el personaje y se mueve todo el mundo), el
//      minimapa (se desplaza al andar) y el joystick (el pulgar lo mueve). Lo
//      que queda es el HUD y el marco de los paneles: un panel o un diálogo
//      oscurece o tapa los bordes, andar no.
//   2. La pantalla tiene que estar ASENTADA: casi igual que el fotograma
//      anterior. Una animación de apertura o el personaje andando no lo
//      están, así que no se guardan a medias.
//   3. Es DISTINTA de todas las ya guardadas: más del 15 % de las celdas
//      comparadas cambian de luminosidad. Volver a una pantalla ya vista no
//      guarda nada.
//
// De cada guardada lee por OCR tres zonas (título arriba a la izquierda, arriba
// al centro y centro para diálogos) y las apunta en resumen.txt con la hora.
// Para ajustar los umbrales sin volver a jugar, `distancias.txt` lleva la
// medida de cada fotograma.
//
// Cómo se usa:
//   1. Cierra el script principal («salir» en la burbuja).
//   2. Ejecuta este fichero desde AutoJS6, acepta la captura y vuelve al juego
//      en menos de 8 s. Juega normal y entra en los menús y paneles que
//      quieras catalogar; no hace falta que te pares.
//   3. Para sola a los 20 min o a las 120 pantallas. Para cortarla antes,
//      detén el script en AutoJS6.
//   4. Pasa a Claude la carpeta Pictures/dead-impact-pantallas/.
//
// No toca la pantalla: solo captura y lee.

var ARRANQUE_MS = 8000;
var INTERVALO_MS = 1500;
var MAX_PANTALLAS = 120;
var MAX_MS = 20 * 60 * 1000;
var MAX_FALLOS_SEGUIDOS = 40;   // ~1 min sin una sola captura útil: se rinde
var CARPETA = files.join(files.getSdcardPath(), 'Pictures/dead-impact-pantallas');

// Rejilla de grises. A 64x30 cada celda son ~36 px del móvil (2316x1080): lo
// bastante fina para ver el marco de un panel y lo bastante gruesa para que el
// ruido de compresión y el texto que cambia no cuenten.
var GW = 64;
var GH = 30;
var CELDA_CAMBIA = 28;          // luminosidad (0-255) a partir de la que una celda «cambió»
var NUEVA = 0.15;               // fracción de celdas distintas para ser pantalla nueva
var ASENTADA = 0.05;            // por debajo de esto, dos fotogramas son «la misma imagen»

// Pantalla de referencia (la medida del móvil del owner). Las zonas escalan si
// la captura trae otro tamaño.
var REF = { w: 2316, h: 1080 };

// Lo que NO se compara, en px de la pantalla de referencia. Una celda queda
// fuera si su centro cae dentro de alguno.
var IGNORAR = [
  { x: 560, y: 110, w: 1196, h: 770 },   // mundo 3D: el personaje anda por aquí
  { x: 100, y: 30, w: 290, h: 285 },     // minimapa (108,32,277x273 con margen)
  { x: 210, y: 630, w: 320, h: 300 },    // joystick (centro 367,781 radio 130)
];

// Zonas que se leen por OCR en cada pantalla guardada: [x, y, ancho, alto].
var ZONAS_OCR = [
  { id: 'título izquierda', r: [40, 0, 800, 90] },
  { id: 'arriba centro', r: [800, 0, 716, 110] },
  { id: 'centro', r: [560, 250, 1196, 580] },
];

var lineas = [];
var distancias = [];
var avisados = {};
function anotar(texto) {
  console.log('pantallas: ' + texto);
  lineas.push(texto);
}

// Un fallo que se repite cada fotograma se cuenta una vez.
function avisar(clave, texto) {
  if (avisados[clave]) return;
  avisados[clave] = true;
  anotar(texto);
}

function escribir(nombre, texto) {
  try {
    files.write(files.join(CARPETA, nombre), texto);
  } catch (e) {
    console.log('pantallas: no se pudo escribir ' + nombre + ': ' + e);
  }
}

function escribirResumen() {
  escribir('resumen.txt', lineas.join('\n') + '\n');
}

function escribirDistancias() {
  escribir('distancias.txt', distancias.join('\n') + '\n');
}

function dos(n) {
  return n < 10 ? '0' + n : '' + n;
}

function reloj(ms) {
  var d = new Date(ms);
  return dos(d.getHours()) + ':' + dos(d.getMinutes()) + ':' + dos(d.getSeconds());
}

function transcurrido(ms) {
  var s = Math.round(ms / 1000);
  return '+' + Math.floor(s / 60) + ':' + dos(s % 60);
}

function redondear(x) {
  return Math.round(x * 100) / 100;
}

function numero(n) {
  return n < 10 ? '00' + n : (n < 100 ? '0' + n : '' + n);
}

// El paquete del juego. `currentPackage()` es global de AutoJS6 (servicio de
// accesibilidad); si no responde, se da por bueno para no parar la sonda.
var PAQUETE_JUEGO = 'games.synthez.zombie.survival.multiplayer';
var fueraDelJuego = 0;
function enElJuego() {
  try {
    var actual = currentPackage();
    return !actual || String(actual) === PAQUETE_JUEGO;
  } catch (e) {
    return true;
  }
}

function capturar() {
  try {
    var frame = images.captureScreen();
    return frame ? images.copy(frame) : null;
  } catch (e) {
    return null;
  }
}

// Solo se reciclan las COPIAS y los recortes; el Image de captureScreen no.
function liberar(imagen) {
  try { if (imagen) imagen.recycle(); } catch (e) { /* ya liberada */ }
}

function guardar(imagen, nombre) {
  try {
    images.save(imagen, files.join(CARPETA, nombre), 'jpg', 95);
    return true;
  } catch (e) {
    anotar('no se pudo guardar ' + nombre + ': ' + e);
    return false;
  }
}

// ---------------------------------------------------------------- firma

function reducir(imagen) {
  // AREA promedia cada bloque: con LINEAR, reducir ×36 muestrearía 4 píxeles
  // por celda y el ruido pasaría a la firma.
  return images.resize(imagen, [GW, GH], 'AREA');
}

// Lee la rejilla de una vez (una llamada Java, como `src/autojs/screen.js`,
// medido en el móvil). Si no funciona, píxel a píxel: son solo 1920 sobre una
// imagen diminuta.
function leerGrises(chica) {
  var n = GW * GH;
  var leer;
  try {
    var buffer = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, n);
    chica.getBitmap().getPixels(buffer, 0, GW, 0, 0, GW, GH);
    leer = function (i) { return buffer[i]; };
  } catch (e) {
    avisar('getPixels', 'getPixels no sirve, leo con images.pixel: ' + e);
    leer = function (i) { return images.pixel(chica, i % GW, Math.floor(i / GW)); };
  }
  var grises = [];
  for (var i = 0; i < n; i += 1) {
    var c = leer(i);
    var r = (c >> 16) & 255;
    var g = (c >> 8) & 255;
    var b = c & 255;
    grises.push((r * 299 + g * 587 + b * 114) / 1000);
  }
  return grises;
}

function firmaDe(imagen) {
  var chica = null;
  try {
    chica = reducir(imagen);
    return leerGrises(chica);
  } catch (e) {
    avisar('firma', 'no se pudo calcular la firma: ' + e);
    return null;
  }
  finally {
    liberar(chica);
  }
}

// Índices de las celdas que SÍ se comparan, según el tamaño de la captura.
var comparadas = null;
var comparadasPara = '';
function celdasComparadas(imagen) {
  var w = imagen.width || REF.w;
  var h = imagen.height || REF.h;
  var clave = w + 'x' + h;
  if (comparadasPara === clave) return comparadas;
  var sx = REF.w / w;
  var sy = REF.h / h;
  comparadas = [];
  for (var cy = 0; cy < GH; cy += 1) {
    for (var cx = 0; cx < GW; cx += 1) {
      var px = (cx + 0.5) * (w / GW) * sx;
      var py = (cy + 0.5) * (h / GH) * sy;
      var fuera = false;
      for (var k = 0; k < IGNORAR.length; k += 1) {
        var z = IGNORAR[k];
        if (px >= z.x && px < z.x + z.w && py >= z.y && py < z.y + z.h) fuera = true;
      }
      if (!fuera) comparadas.push(cy * GW + cx);
    }
  }
  comparadasPara = clave;
  return comparadas;
}

// Fracción de celdas comparadas cuya luminosidad cambió más de CELDA_CAMBIA.
function distancia(a, b) {
  var distintas = 0;
  for (var k = 0; k < comparadas.length; k += 1) {
    var i = comparadas[k];
    var d = a[i] - b[i];
    if (d > CELDA_CAMBIA || d < -CELDA_CAMBIA) distintas += 1;
  }
  return distintas / comparadas.length;
}

// ------------------------------------------------------------------ OCR

function zona(r, imagen) {
  var w = imagen.width || REF.w;
  var h = imagen.height || REF.h;
  var x = Math.min(Math.round(r[0] * w / REF.w), w - 1);
  var y = Math.min(Math.round(r[1] * h / REF.h), h - 1);
  return [x, y, Math.min(Math.round(r[2] * w / REF.w), w - x), Math.min(Math.round(r[3] * h / REF.h), h - y)];
}

function leerTexto(imagen, r) {
  var recorte = null;
  try {
    var z = zona(r, imagen);
    recorte = images.clip(imagen, z[0], z[1], z[2], z[3]);
    var cajas = ocr.detect(recorte) || [];
    var textos = [];
    for (var k = 0; k < cajas.length; k += 1) {
      if (cajas[k].label) textos.push(String(cajas[k].label));
    }
    return textos.join(' | ');
  } catch (e) {
    return 'OCR falló: ' + String((e && e.message) || e).split('\n')[0];
  }
  finally {
    liberar(recorte);
  }
}

function leerZonas(imagen) {
  var partes = [];
  for (var k = 0; k < ZONAS_OCR.length; k += 1) {
    var texto = leerTexto(imagen, ZONAS_OCR[k].r);
    partes.push(ZONAS_OCR[k].id + ' «' + texto + '»');
  }
  return partes.join(' · ');
}

// ------------------------------------------------------------ principal

function principal() {
  files.ensureDir(files.join(CARPETA, 'x'));

  if (!images.requestScreenCapture({ oneShot: false })) {
    anotar('permiso de captura denegado — no se puede seguir');
    return 'sin permiso de captura';
  }
  var prueba = capturar();
  if (!prueba) {
    images.requestScreenCapture({ oneShot: false });
    prueba = capturar();
  }
  if (!prueba) {
    anotar('la captura no funciona: cierra el script principal y vuelve a probar');
    return 'la captura no funciona';
  }
  liberar(prueba);

  toast('Pantallas: vuelve al juego, 8 s');
  anotar('8 s para volver al juego. No hace falta tocar nada más: juega normal.');
  sleep(ARRANQUE_MS);
  // La primera captura tras volver al juego salió cortada en sonda-caminar.
  liberar(capturar());
  sleep(500);

  anotar('lectura: pNNN.jpg es una pantalla nueva; entre «» va lo que el OCR leyó en cada zona (vacío = nada legible). La distancia es la fracción de celdas distintas respecto a la guardada más parecida (1 = ninguna guardada aún).');

  var inicio = Date.now();
  var guardadas = [];
  var previa = null;
  var vistas = 0;
  var enMovimiento = 0;
  var repetidas = 0;
  var fallos = 0;
  var seguidos = 0;
  var casiNueva = 0;
  var rachas = 0;
  var volcadoEn = 0;
  var motivo = null;

  while (motivo === null) {
    if (guardadas.length >= MAX_PANTALLAS) {
      motivo = 'tope de ' + MAX_PANTALLAS + ' pantallas';
      break;
    }
    if (Date.now() - inicio >= MAX_MS) {
      motivo = 'pasaron ' + Math.round(MAX_MS / 60000) + ' min';
      break;
    }
    if (vistas > 0 && vistas % 20 === 0 && volcadoEn !== vistas) {
      escribirDistancias();
      volcadoEn = vistas;
    }
    sleep(INTERVALO_MS);

    // Fuera del juego (inicio, notificaciones, AutoJS6) no se cataloga nada:
    // esas pantallas se guardarían como «nuevas» y llenarían el tope.
    if (!enElJuego()) {
      fueraDelJuego += 1;
      continue;
    }

    var frame = capturar();
    var firma = frame ? firmaDe(frame) : null;
    if (!firma) {
      liberar(frame);
      fallos += 1;
      seguidos += 1;
      if (seguidos === 1) {
        rachas += 1;
        if (rachas <= 5) anotar('una captura falló (' + reloj(Date.now()) + '); sigo intentando');
      }
      if (seguidos >= MAX_FALLOS_SEGUIDOS) motivo = MAX_FALLOS_SEGUIDOS + ' capturas fallidas seguidas';
      continue;
    }
    seguidos = 0;
    vistas += 1;
    celdasComparadas(frame);

    var ahora = Date.now();
    var dPrevia = previa ? distancia(previa, firma) : null;
    previa = firma;
    if (dPrevia === null || dPrevia > ASENTADA) {
      enMovimiento += 1;
      distancias.push(transcurrido(ahora - inicio) + ' movimiento dPrev=' + (dPrevia === null ? '-' : redondear(dPrevia)));
      liberar(frame);
      continue;
    }

    var dMin = 1;
    for (var g = 0; g < guardadas.length; g += 1) {
      var d = distancia(guardadas[g], firma);
      if (d < dMin) dMin = d;
    }
    var esNueva = dMin > NUEVA;
    distancias.push(transcurrido(ahora - inicio) + ' dPrev=' + redondear(dPrevia) + ' dMin=' + redondear(dMin) + (esNueva ? ' NUEVA' : ' vista'));

    if (!esNueva) {
      repetidas += 1;
      if (dMin > casiNueva) casiNueva = dMin;
      liberar(frame);
      continue;
    }

    var nombre = 'p' + numero(guardadas.length + 1) + '.jpg';
    if (guardar(frame, nombre)) {
      guardadas.push(firma);
      anotar(nombre + ' · ' + transcurrido(ahora - inicio) + ' · ' + reloj(ahora) + ' · distancia ' + redondear(dMin) + ' · ' + leerZonas(frame));
      escribirResumen();
    }
    liberar(frame);
  }

  anotar('capturas vistas ' + vistas + ': ' + enMovimiento + ' en movimiento (no asentadas), ' + repetidas + ' de pantallas ya guardadas, ' + fallos + ' fallos. La pantalla repetida que más se acercó a ser nueva: distancia ' + redondear(casiNueva) + ' (umbral ' + NUEVA + ').');
  return motivo + ' · ' + guardadas.length + ' pantallas · ' + fueraDelJuego + ' vueltas fuera del juego';
}

var resultado;
try {
  resultado = principal();
} catch (e) {
  resultado = 'error: ' + e;
}
anotar('terminado: ' + resultado + '. Capturas y resumen en ' + CARPETA);
escribirResumen();
escribirDistancias();
toast('Pantallas: terminado');
