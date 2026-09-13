'use strict';

// Adaptador de overlay: la burbuja (`floaty.window`) y el picker
// (`floaty.rawWindow` a pantalla completa). Es el ÚNICO módulo que puede tocar
// `floaty`, así que en Node solo se ejecuta con `test/mocks/autojs-globals.js`
// instalado.
//
// Reparto de responsabilidades, igual que `screen.js`: aquí no hay política de
// grabación. La máquina (`recorder`, inyectada) decide las fases y emite
// efectos; este módulo los EJECUTA y traduce lo que pasa en la pantalla a
// eventos puros que la máquina pueda ver. Un objeto de Android no entra nunca
// en la máquina: en cuanto se cruza esa frontera, el Stream B deja de ser
// testeable en Node.

// createOverlay(deps) -> {start, setStatus, onCommand, isRunning, isCancelled, release}
function createOverlay(deps) {
  const registrar = deps.log;

  // --- permiso -------------------------------------------------------------
  //
  // `floaty.window` LANZA sin permiso de superposición, así que comprobarlo es
  // condición para crear nada. Denegado: se abren los ajustes UNA vez (es la
  // única vía por la que el permiso puede llegar a concederse) y se sale con
  // `false`. No se vuelve a comprobar: el usuario no ha tenido ocasión de
  // tocar nada todavía, así que un segundo `checkPermission()` solo devolvería
  // lo mismo, y encadenarlos es exactamente el reintento que §S prohíbe.
  let burbuja = null;

  function crearBurbuja() {
    burbuja = floaty.window(LAYOUT_BURBUJA);
    burbuja.setPosition(0, 300);
    burbuja.exitOnClose();
    registrar('overlay: burbuja creada');
    return burbuja;
  }

  function start() {
    if (burbuja) return true;

    if (!floaty.checkPermission()) {
      floaty.requestPermission();
      toast('Sin permiso de superposición: no puedo mostrar la burbuja');
      registrar('overlay: permiso de superposición denegado, saliendo sin reintento');
      return false;
    }

    crearBurbuja();
    return true;
  }

  function release() {
    if (burbuja) {
      burbuja.close();
      burbuja = null;
    }
    registrar('overlay: liberado');
  }

  return {
    start: start,
    release: release,
  };
}

// Layout de la burbuja. Los cinco controles llevan el id del comando que
// emiten, que es también el nombre con el que se registra su handler.
const LAYOUT_BURBUJA = [
  '<vertical bg="#cc000000" padding="6">',
  '<text id="estado" textSize="10sp" textColor="#ffffff"/>',
  '<horizontal>',
  '<button id="record" text="●"/>',
  '<button id="run" text="▶"/>',
  '<button id="stop" text="■"/>',
  '<button id="dryRun" text="🛡"/>',
  '<button id="panel" text="☰"/>',
  '</horizontal>',
  '</vertical>',
].join('');

module.exports = { createOverlay: createOverlay };
