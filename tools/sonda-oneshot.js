'use strict';

// SONDA: ¿hay forma de capturar MÁS DE UNA VEZ por concesión?
//
// Lo medido el 2026-09-20: `images.captureScreen()` devuelve imagen la primera
// vez y falla de la segunda en adelante con «don't take multiple captures by
// invoking MediaProjection#createVirtualDisplay multiple times on the same
// instance». Ese error de Android 14 no dice «no puedes capturar»: dice que
// NADIE debe crear un VirtualDisplay nuevo por cada captura. Un grabador de
// pantalla crea uno y lee muchos frames de él.
//
// O sea que el problema puede no ser el permiso, sino el MODO: el inventario de
// la API declara `images.oneShot` y `images.setOneShot`, y «one shot» es
// exactamente «monta y desmonta por cada captura». Si ese modo está encendido y
// se puede apagar, el bucle entero vuelve a ser posible.
//
// Esta sonda prueba, en orden, lo que puede cambiar ese comportamiento, y mide
// cada variante con cinco capturas seguidas. Pide la proyección UNA vez al
// principio, con AutoJS6 en primer plano, que es cuando Android la concede.
//
// Se lanza SUELTA y con AutoJS6 DELANTE (no hace falta el juego: lo que se mide
// es cuántas capturas seguidas aguanta, no qué hay en ellas).

var INTENTOS = 5;
var HUECO_MS = 200;

auto.waitFor();

console.log('oneshot: Android ' + texto(function () { return device.release; })
  + ' (SDK ' + texto(function () { return device.sdkInt; }) + ')');
console.log('oneshot: images.setOneShot = ' + tipoDe(function () { return images.setOneShot; }));
console.log('oneshot: images.oneShot = ' + texto(function () { return images.oneShot; }));
console.log('oneshot: auto.service = ' + tipoDe(function () { return auto.service; }));
console.log('oneshot: auto.service.takeScreenshot = '
  + tipoDe(function () { return auto.service.takeScreenshot; }));

// Concesión única, con la app delante. Lo que se mide después es cuántas
// capturas aguanta ESTA concesión en cada variante.
console.log('oneshot: pidiendo la proyección (concede el diálogo si sale)…');
console.log('oneshot: requestScreenCapture() = ' + texto(function () { return images.requestScreenCapture(); }));
sleep(500);

medir('tal cual, sin tocar nada');

if (tipoDe(function () { return images.setOneShot; }) === 'function') {
  console.log('oneshot: llamando a images.setOneShot(false)…');
  console.log('oneshot: setOneShot(false) = ' + texto(function () { return images.setOneShot(false); }));
  medir('con setOneShot(false)');
} else {
  console.log('oneshot: no hay `setOneShot` que llamar en esta versión');
}

// La forma con opciones: si `requestScreenCapture` acepta un objeto, puede que
// el modo se elija AL PEDIRLA y no después.
console.log('oneshot: requestScreenCapture({oneShot:false}) = '
  + texto(function () { return images.requestScreenCapture({ oneShot: false }); }));
sleep(500);
medir('tras pedirla con {oneShot:false}');

console.log('oneshot: fin — la variante con más aciertos es la que desbloquea el bucle');

// Cinco capturas seguidas. Lo que importa es el REPARTO: 1/5 es el modo que
// monta y desmonta, 5/5 es el que reutiliza el display.
function medir(etiqueta) {
  var exitos = 0;
  var detalle = [];
  var primerFallo = null;

  for (var i = 0; i < INTENTOS; i += 1) {
    var imagen = null;
    var fallo = null;
    try {
      imagen = images.captureScreen();
    } catch (error) {
      fallo = error.message;
    }
    if (imagen) {
      exitos += 1;
      detalle.push(texto(function () { return imagen.getWidth(); })
        + 'x' + texto(function () { return imagen.getHeight(); }));
    } else {
      if (primerFallo === null) primerFallo = fallo === null ? 'devuelve vacío' : fallo;
      detalle.push('—');
    }
    if (i < INTENTOS - 1) sleep(HUECO_MS);
  }

  var linea = 'oneshot: [' + etiqueta + '] ' + exitos + '/' + INTENTOS
    + ' [' + detalle.join(' · ') + ']';
  if (primerFallo !== null) linea += ' · primer fallo: ' + recortar(primerFallo);
  console.log(linea);
}

function tipoDe(fn) {
  try {
    var valor = fn();
    return valor === null || valor === undefined ? '(no existe)' : typeof valor;
  } catch (error) {
    return '(no accesible)';
  }
}

function texto(fn) {
  try {
    var valor = fn();
    return valor === null || valor === undefined ? '(vacío)' : String(valor);
  } catch (error) {
    return '(error: ' + recortar(error.message) + ')';
  }
}

function recortar(mensaje) {
  var corte = String(mensaje).indexOf('\n');
  var linea = corte === -1 ? String(mensaje) : String(mensaje).slice(0, corte);
  return linea.length > 150 ? linea.slice(0, 150) + '…' : linea;
}
