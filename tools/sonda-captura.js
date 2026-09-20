'use strict';

// SONDA: ¿se puede capturar la pantalla SIN MediaProjection?
//
// El bloqueo de este repositorio es que `images.captureScreen()` depende de una
// proyección de pantalla, y en este dispositivo esa proyección viene caducada:
// AutoJS6 reutiliza el `resultData` de una concesión anterior y Android 14 lo
// rechaza («Don't re-use the resultData…»). Pedirla otra vez desde el bucle
// tampoco vale: el diálogo lo saca una Activity y AutoJS6 está detrás del juego.
//
// Pero el inventario de la API declara DOS entradas que este repositorio no ha
// usado nunca: `auto.takeScreenshot` y `auto.captureScreen`. Si alguna de las
// dos es la captura del SERVICIO DE ACCESIBILIDAD (Android 11+), entonces no
// hay proyección, no hay diálogo y no hay token que caduque — y da la casualidad
// de que la accesibilidad es lo único que en este móvil lleva funcionando desde
// el primer día.
//
// Esta sonda NO pide la proyección a propósito. Si algo devuelve una imagen
// igualmente, es que no la necesita, y eso es exactamente lo que hay que saber.
//
// Se lanza SUELTA desde AutoJS6, con el juego delante o sin él. Solo lee.

// Intentos por candidato y hueco entre ellos. Android limita la captura por
// accesibilidad a una cada ~1 s: con cinco intentos cada 250 ms se ve si el
// limite existe y donde esta, que decide el `scanIntervalMs` que podria usarse.
var INTENTOS = 5;
var HUECO_MS = 250;

auto.waitFor();

console.log('captura: NO se pide la proyección a propósito — se mira qué funciona sin ella');
console.log('captura: paquete en primer plano = ' + texto(function () { return currentPackage(); }));

var candidatos = [
  { nombre: 'auto.takeScreenshot', fn: function () { return auto.takeScreenshot(); } },
  { nombre: 'auto.captureScreen', fn: function () { return auto.captureScreen(); } },
  { nombre: 'images.captureScreen', fn: function () { return images.captureScreen(); } },
];

var sinProyeccion = [];

for (var c = 0; c < candidatos.length; c += 1) {
  var resultado = medir(candidatos[c]);
  console.log('captura: ' + candidatos[c].nombre + ' → ' + resultado.resumen);
  if (resultado.exitos > 0 && candidatos[c].nombre.indexOf('auto.') === 0) {
    sinProyeccion.push(candidatos[c].nombre + ' (' + resultado.exitos + '/' + INTENTOS + ')');
  }
}

if (sinProyeccion.length > 0) {
  console.log('captura: veredicto = HAY CAPTURA SIN PROYECCIÓN — ' + sinProyeccion.join(', '));
  console.log('captura: el bucle puede dejar de depender de MediaProjection.');
  toast('Captura sin proyección: SÍ');
} else {
  console.log('captura: veredicto = SOLO MEDIAPROJECTION. No hay otra vía en esta versión;');
  console.log('captura: la proyección hay que concederla fresca con AutoJS6 delante.');
  toast('Captura sin proyección: no');
}

console.log('captura: fin');

// Un candidato, N veces. Lo que importa de cada intento es si devuelve imagen y
// cuanto tarda: un metodo que solo funciona la primera vez, o uno que exige un
// segundo entre llamadas, sirve igual pero cambia el ritmo del bucle.
function medir(candidato) {
  var exitos = 0;
  var medidas = [];
  var primerFallo = null;

  for (var i = 0; i < INTENTOS; i += 1) {
    var arranque = Date.now();
    var imagen = null;
    var fallo = null;
    try {
      imagen = candidato.fn();
    } catch (error) {
      fallo = error.message;
    }
    var tardo = Date.now() - arranque;

    if (imagen) {
      exitos += 1;
      medidas.push(dimensiones(imagen) + ' en ' + tardo + 'ms');
    } else {
      if (primerFallo === null) primerFallo = fallo === null ? 'devuelve vacío' : fallo;
      medidas.push('—');
    }
    if (i < INTENTOS - 1) sleep(HUECO_MS);
  }

  var resumen = exitos + '/' + INTENTOS + ' [' + medidas.join(' · ') + ']';
  if (primerFallo !== null) resumen += ' · primer fallo: ' + recortar(primerFallo);
  return { exitos: exitos, resumen: resumen };
}

function dimensiones(imagen) {
  var ancho = texto(function () { return imagen.getWidth(); });
  var alto = texto(function () { return imagen.getHeight(); });
  return ancho + 'x' + alto;
}

// Los mensajes de Android traen la traza entera y el log del movil se vuelve
// ilegible: con la primera linea se sabe de que error se habla.
function recortar(mensaje) {
  var corte = String(mensaje).indexOf('\n');
  var linea = corte === -1 ? String(mensaje) : String(mensaje).slice(0, corte);
  return linea.length > 160 ? linea.slice(0, 160) + '…' : linea;
}

function texto(fn) {
  try {
    var valor = fn();
    return valor === null || valor === undefined ? '(vacío)' : String(valor);
  } catch (error) {
    return '(no disponible)';
  }
}
