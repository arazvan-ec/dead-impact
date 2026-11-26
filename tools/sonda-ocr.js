'use strict';

// SONDA: ¿qué lee el OCR en una región y cuánto tarda?
//
// Responde a los recuadros Live y Perf de PR-5 (`docs/plans/campamento-flows.md`):
// Live pasa si lee el título de 3 edificios; Perf falla si `ocr.detect` sobre la
// región supera 1500 ms. Se mide primero la BASE (captura + recorte, sin OCR)
// para saber cuánto del tiempo es del OCR.
//
// Se lanza SUELTA desde AutoJS6 con el juego delante (ábrelo, ve al Campamento
// y pon el título de un edificio dentro de la región, o abre el panel del
// edificio). Solo lee: no pulsa nada. Cambia REGION y repite con cada edificio.

// [x, y, ancho, alto] en píxeles del dispositivo (la misma convención que
// `recognize.region` de un flujo). Por defecto, una banda superior de la pantalla.
var REGION = [0, 0, 1200, 300];
var INTENTOS = 5;
var HUECO_MS = 300;
// Con true, cada caja sale con su rectángulo (relativo al recorte).
var VER_CAJAS = true;

console.log('ocr: región [' + REGION.join(', ') + '], ' + INTENTOS + ' intentos');

if (!images.requestScreenCapture({ oneShot: false })) {
  console.log('ocr: permiso de captura denegado — no se puede seguir');
  toast('OCR: sin permiso de captura');
  exit();
}
// La captura es de lo que haya en pantalla: hay que dar tiempo a volver al
// juego con el panel abierto. Con 1 s se medía la pantalla de AutoJS6.
toast('OCR: tienes 8 segundos para volver al juego');
console.log('ocr: 8 s para volver al juego con el panel abierto');
sleep(8000);

// 1) BASE: captura + recorte, sin OCR.
var base = [];
for (var b = 0; b < INTENTOS; b += 1) {
  var t0 = Date.now();
  var frame = images.captureScreen();
  if (frame) {
    var corte = images.clip(frame, REGION[0], REGION[1], REGION[2], REGION[3]);
    if (corte && corte !== frame) corte.recycle();
  }
  base.push(Date.now() - t0);
  sleep(HUECO_MS);
}
console.log('ocr: base (captura + recorte) ' + base.join(' · ') + ' ms');

// 2) OCR sobre el recorte. El frame NO se recicla; el recorte, siempre.
var tiempos = [];
for (var i = 0; i < INTENTOS; i += 1) {
  var captura = images.captureScreen();
  if (!captura) {
    console.log('ocr: #' + (i + 1) + ' sin frame');
    sleep(HUECO_MS);
    continue;
  }
  var recorte = images.clip(captura, REGION[0], REGION[1], REGION[2], REGION[3]);
  var cajas = null;
  var fallo = null;
  var arranque = Date.now();
  try {
    cajas = ocr.detect(recorte);
  } catch (error) {
    fallo = error.message;
  }
  var ms = Date.now() - arranque;
  if (recorte && recorte !== captura) recorte.recycle();

  if (fallo !== null) {
    console.log('ocr: #' + (i + 1) + ' FALLÓ en ' + ms + ' ms: ' + String(fallo).split('\n')[0]);
  } else {
    tiempos.push(ms);
    console.log('ocr: #' + (i + 1) + ' ' + ms + ' ms, ' + cajas.length + ' cajas');
    // Solo el primer intento detalla las cajas: los demás repiten lo mismo.
    if (i === 0) {
      for (var k = 0; k < cajas.length; k += 1) {
        var caja = cajas[k];
        var donde = VER_CAJAS && caja.bounds
          ? ' @ (' + caja.bounds.left + ',' + caja.bounds.top + ')-(' + caja.bounds.right + ',' + caja.bounds.bottom + ')'
          : '';
        console.log('ocr:   «' + caja.label + '» conf ' + caja.confidence + donde);
      }
    }
  }
  sleep(HUECO_MS);
}

if (tiempos.length > 0) {
  var suma = 0;
  var max = 0;
  for (var j = 0; j < tiempos.length; j += 1) {
    suma += tiempos[j];
    if (tiempos[j] > max) max = tiempos[j];
  }
  var media = Math.round(suma / tiempos.length);
  // El primero suele ser el más lento (carga el modelo): se dice aparte.
  console.log('ocr: media ' + media + ' ms, máx ' + max + ' ms, primero ' + tiempos[0] + ' ms');
  console.log('ocr: veredicto Perf = ' + (max <= 1500 ? 'OK (≤ 1500 ms)' : 'FALLA (> 1500 ms)'));
  toast('OCR media ' + media + ' ms');
} else {
  console.log('ocr: ningún intento terminó — no hay veredicto');
  toast('OCR: sin resultados');
}

console.log('ocr: fin');
