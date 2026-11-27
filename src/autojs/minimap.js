'use strict';

// Adaptador del minimapa: captura, recorte y búsqueda de los trozos en la
// referencia. Es quien habla con el motor de imágenes; qué cuenta como posición
// lo decide `locate` (inyectado, `src/core/minimap-locate.js`). En Node solo se
// ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// Las constantes (rect del minimapa, trozos, umbral, nivel) salen de
// `settings.minimap`, medidas en el móvil con `tools/sonda-minimapa.js`: aquí se
// aplican tal cual.
//
// Imágenes: el frame de `captureScreen()` NO se recicla jamás (lo dice la doc de
// AutoJS6). Los recortes son imágenes nuevas y sí se reciclan; el del minimapa
// completo lo recicla quien lo pide (`snapshot`).

// createMinimap(deps) -> {snapshot, current, reference, localize}
// deps: settings, log, capture() -> Image|null, locate(results, tolerancePx).
function createMinimap(deps) {
  const registrar = deps.log;
  const cfg = deps.settings.minimap;

  // snapshot() -> {image} | {error}
  //
  // El interior del minimapa en la pantalla de ahora. La imagen es nueva y de
  // quien la recibe. `error` es una frase corta para la línea de la burbuja.
  // Una pantalla de otra resolución se rechaza: el rect está medido en
  // 2316x1080 y en otra caería en cualquier parte (con un 📍 inicial, esa
  // referencia envenenaría todos los sitios).
  function snapshot() {
    const frame = deps.capture();
    if (!frame) return { error: 'sin captura de pantalla' };
    if (frame.width !== cfg.screen.width || frame.height !== cfg.screen.height) {
      return { error: `pantalla de ${frame.width}x${frame.height}, el minimapa está medido en ${cfg.screen.width}x${cfg.screen.height}` };
    }
    try {
      return { image: images.clip(frame, cfg.rect.x, cfg.rect.y, cfg.rect.w, cfg.rect.h) };
    } catch (error) {
      registrar(`minimapa: no se pudo recortar (${error})`);
      return { error: 'no se pudo recortar el minimapa' };
    }
  }

  function soltar(imagen) {
    try {
      if (imagen) imagen.recycle();
    } catch (error) {
      registrar(`minimapa: no se pudo liberar una imagen (${error})`);
    }
  }

  // La primera captura tras volver al juego puede salir recortada o vieja, y el
  // 📍 corre en un worker nuevo cuya primera captura además vuelve a pedir la
  // proyección (`screen.js`, `trasFallarLaCaptura`). `tools/sonda-minimapa.js`
  // lo resolvía así: descartar una captura y esperar antes de la buena. Esa
  // captura descartada es el frame de `captureScreen()`: no se recicla.
  function asentar() {
    deps.capture();
    sleep(cfg.settleMs);
  }

  // current(yaAsentada) -> {image} | {error}: `snapshot` tras asentar la
  // captura. Es lo que se compara con una referencia que ya existe. Asentar solo
  // hace falta la primera vez en un hilo (o tras volver al juego): «Ir a» toma
  // decenas seguidas en el mismo hilo y pasa `true` desde la segunda, para no
  // esconder la burbuja —y ■ con ella— 500 ms en cada paso.
  function current(yaAsentada) {
    if (yaAsentada !== true) asentar();
    return snapshot();
  }

  // reference() -> {image} | {error}
  //
  // El minimapa que va a ser la REFERENCIA de todos los sitios. Una referencia
  // mala envenena todo lo que se guarde después, así que no se crea con una sola
  // toma: se asienta la captura, se toman DOS (con una pausa, para que no sean el
  // mismo frame) y la segunda se localiza contra la primera con la misma regla de
  // consenso que usa 📍. Hay referencia solo si salen en (0, 0) ±`referenceTolerancePx`.
  // Una toma recortada o vieja no encaja con la siguiente, y quien camina mientras
  // tanto tampoco. Si no, `error` y no se guarda nada. La imagen devuelta es de
  // quien la pide.
  function reference() {
    asentar();
    const primera = snapshot();
    if (primera.error) return primera;
    sleep(cfg.referenceGapMs);
    const segunda = snapshot();
    if (segunda.error) {
      soltar(primera.image);
      return segunda;
    }
    try {
      const veredicto = localize(primera.image, segunda.image);
      if (!veredicto.ok) {
        soltar(primera.image);
        return { error: `dos tomas del minimapa no coinciden (${veredicto.reason}), no creo la referencia` };
      }
      if (Math.abs(veredicto.x) > cfg.referenceTolerancePx || Math.abs(veredicto.y) > cfg.referenceTolerancePx) {
        soltar(primera.image);
        return { error: `el minimapa se movió entre dos tomas (${veredicto.x}, ${veredicto.y}), no creo la referencia` };
      }
      return { image: primera.image };
    } finally {
      soltar(segunda.image);
    }
  }

  // Un trozo del minimapa actual, buscado en la referencia. `donde` es dónde
  // aparece el trozo en la referencia; el personaje se ha desplazado
  // `donde - origen`. Si el personaje sube, el mundo baja en el minimapa y el
  // trozo aparece MÁS ARRIBA en la referencia: y negativa, el sentido de la
  // pantalla (medido en el móvil el 2026-11-27).
  function buscarTrozo(referencia, actual, trozo, numero) {
    let recorte = null;
    try {
      recorte = images.clip(actual, trozo.x, trozo.y, trozo.w, trozo.h);
      const donde = images.findImage(referencia, recorte, { threshold: cfg.findThreshold, level: cfg.findLevel });
      return donde ? { x: donde.x - trozo.x, y: donde.y - trozo.y } : null;
    } catch (error) {
      registrar(`minimapa: no se pudo buscar el trozo ${numero} (${error})`);
      return null;
    } finally {
      // Solo si el recorte es una imagen distinta: reciclar la del minimapa
      // aquí la dejaría inservible para el trozo siguiente.
      if (recorte && recorte !== actual) recorte.recycle();
    }
  }

  function texto(resultado) {
    return resultado ? `(${resultado.x}, ${resultado.y})` : 'null';
  }

  // localize(referencia, actual) -> {ok, x, y, agree} | {ok: false, reason}
  //
  // Cada trozo da su desplazamiento (o `null`) y el consenso decide. Los
  // resultados por trozo van siempre al log: son lo que dice, con un 8 px de
  // discrepancia, qué trozo falló.
  function localize(referencia, actual) {
    const resultados = cfg.patches.map((trozo, k) => buscarTrozo(referencia, actual, trozo, k + 1));
    registrar(`minimapa: trozos ${resultados.map(texto).join(' · ')}`);
    return deps.locate(resultados, cfg.agreeTolerancePx);
  }

  return { snapshot: snapshot, current: current, reference: reference, localize: localize };
}

module.exports = { createMinimap: createMinimap };
