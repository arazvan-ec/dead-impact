'use strict';

// Adaptador de pantalla: captura, match de plantilla y diferencia de región.
// Es el único sitio que habla con el motor de imágenes de AutoJS6, así que en
// Node solo se ejecuta con `test/mocks/autojs-globals.js` instalado.
//
// Reparto de responsabilidades: aquí NO hay política. `match` devuelve siempre
// el mejor candidato que dé el motor con su similitud; quien decide si eso
// cuenta como acierto (el `threshold` del target) es la máquina de estados.
// Así el log puede enseñar la similitud real de los frames que aún no llegan
// al umbral, que es justo lo que hace falta para tunearlo en el móvil.

// Suelo que se le pide al motor. `images.matchTemplate` exige un `threshold`
// (su default es 0.9) y descarta por debajo, así que un umbral alto aquí
// escondería precisamente los frames que hay que mirar para fijar el del
// target. El suelo tiene que quedar por debajo de cualquier umbral razonable
// sin llegar a 0: por debajo de 0.5 el motor devuelve ruido y cada candidato
// cuesta tiempo de CPU en el bucle de escaneo.
const UMBRAL_SUELO = 0.5;

// createScreen({log}) -> {capture, match, regionDiff, release}
function createScreen(deps) {
  const registrar = deps.log;

  // Plantillas cacheadas por ruta: `images.read()` lee de disco y crea un
  // Image, y hacerlo en cada frame del bucle de escaneo es fuga de memoria
  // asegurada. Estas SÍ se reciclan, en `release()`.
  const plantillas = {};

  function plantillaDe(target) {
    const ruta = target.template;
    if (!plantillas[ruta]) {
      const leida = images.read(ruta);
      if (!leida) throw new Error(`plantilla ausente: ${ruta}`);
      plantillas[ruta] = leida;
      registrar(`screen: plantilla cargada ${ruta}`);
    }
    return plantillas[ruta];
  }

  // capture() -> Image|null. null es un frame perdido, no un error: el runner
  // lo trata como TICK y sigue. El Image de `captureScreen()` NO se recicla
  // nunca (lo dice la doc de AutoJS6) y no se guarda de un frame a otro salvo
  // como `prev` de `regionDiff`, que es responsabilidad del runner.
  function capture() {
    const frame = images.captureScreen();
    return frame ? frame : null;
  }

  // match(img, target, region) -> {point: {x, y}, similarity} | null
  //
  // `region` llega ya escalada a píxeles del dispositivo; el punto que
  // devuelve el motor también es nativo y no se escala en ningún sitio.
  // `best()` es un método del MatchingResult (verificado en docs.autojs6.com).
  function match(img, target, region) {
    const plantilla = plantillaDe(target);

    const opciones = { threshold: UMBRAL_SUELO, max: 1 };
    if (region) opciones.region = region;

    const resultado = images.matchTemplate(img, plantilla, opciones);
    if (!resultado) return null;

    const mejor = resultado.best();
    if (!mejor || !mejor.point) return null;

    return {
      point: { x: mejor.point.x, y: mejor.point.y },
      similarity: mejor.similarity,
    };
  }

  // Recorte efectivo: la región pedida, limitada a lo que existe en las DOS
  // imágenes. `Bitmap.getPixels` lanza si el recorte se sale de los límites, y
  // una región mal escalada no puede tumbar el bucle de escaneo. Devuelve null
  // si no queda nada que observar.
  function recorteComun(prev, img, region) {
    const ancho = Math.min(prev.width, img.width);
    const alto = Math.min(prev.height, img.height);

    // Enteros: `getPixels` no acepta coordenadas fraccionarias.
    const x = Math.max(0, Math.round(region[0]));
    const y = Math.max(0, Math.round(region[1]));
    const w = Math.min(Math.round(region[2]), ancho - x);
    const h = Math.min(Math.round(region[3]), alto - y);

    if (w <= 0 || h <= 0) return null;
    return { x: x, y: y, width: w, height: h };
  }

  // Lee de golpe los píxeles del recorte: UNA llamada Java por imagen.
  //
  // El buffer se reserva como `int[]` de Java a propósito. Sobre Rhino, pasar
  // un array de JavaScript a un método que espera `int[]` convierte una copia,
  // así que lo que `getPixels` escriba (es un parámetro de salida) no volvería
  // al lado JavaScript y el diff saldría siempre 0.
  function leerRegion(img, recorte) {
    const total = recorte.width * recorte.height;
    const buffer = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, total);
    // stride = ancho del recorte: el buffer sale empaquetado fila a fila.
    img.getBitmap().getPixels(buffer, 0, recorte.width, recorte.x, recorte.y, recorte.width, recorte.height);
    return buffer;
  }

  // regionDiff(prev, img, region) -> number|null
  //
  // Fracción [0,1] de píxeles de la región que han cambiado respecto al frame
  // anterior. Es la única señal de «ha pasado algo» cuando el tap va por
  // fallback y no hay plantilla que verificar; el umbral de ruido lo pone la
  // máquina, aquí solo se mide.
  //
  // `null` cuando no hay con qué comparar. Nunca `images.pixel(x, y)` por
  // muestra: son miles de saltos a Java por frame en un bucle que corre cada
  // pocos cientos de ms.
  function regionDiff(prev, img, region) {
    if (!prev || !img || !region) return null;
    // `captureScreen()` puede devolver el mismo Image dos veces seguidas (la
    // doc habla de ~16ms): mismo objeto es «no ha cambiado nada», y no hace
    // falta gastar dos llamadas Java para averiguarlo.
    if (prev === img) return 0;

    const recorte = recorteComun(prev, img, region);
    if (!recorte) return null;

    const anteriores = leerRegion(prev, recorte);
    const actuales = leerRegion(img, recorte);

    let distintos = 0;
    for (let fila = 0; fila < recorte.height; fila += 1) {
      const base = fila * recorte.width;
      for (let columna = 0; columna < recorte.width; columna += 1) {
        if (anteriores[base + columna] !== actuales[base + columna]) distintos += 1;
      }
    }

    return distintos / (recorte.width * recorte.height);
  }

  // release(): recicla cada plantilla UNA vez. Se saca del caché antes de
  // reciclar, así un segundo `release()` no puede reciclar dos veces la misma
  // imagen ni depender de que ImageWrapper exponga un `recycled` fiable.
  function release() {
    Object.keys(plantillas).forEach((ruta) => {
      const plantilla = plantillas[ruta];
      delete plantillas[ruta];
      if (plantilla) plantilla.recycle();
    });
    registrar('screen: plantillas liberadas');
  }

  return {
    capture: capture,
    match: match,
    regionDiff: regionDiff,
    release: release,
  };
}

module.exports = { createScreen: createScreen };
