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
//
// Hilos: los handlers de las vistas `floaty` corren en el hilo de la interfaz.
// Ahí solo se traduce y se encola; todo lo bloqueante (sleep, captureScreen,
// images.save, files.write, dialogs) corre en el worker, y toda mutación de
// vistas va dentro de `ui.run`. En Node no se nota —los dobles ejecutan
// inline— y por eso este fallo solo aparecería en el dispositivo (Job 7).

// Rojo de «hay taps reales posibles»: `dryRun` apagado y alguna automatización
// en `act`. Es una salvaguarda del spec (§S), no decoración.
const BG_NORMAL = '#cc000000';
const BG_ARMADO = '#ccff0000';

// createOverlay(deps) -> {start, setStatus, onCommand, isRunning, isCancelled, release}
function createOverlay(deps) {
  const registrar = deps.log;
  const settings = deps.settings;
  const store = deps.store;
  const storeFs = deps.storeFs;

  // Capa repo del store. No está en la lista de `deps` del plan y no puede
  // salir de aquí: `src/autojs/` no requiere `src/config/` (CLAUDE.md
  // §Convenciones), así que la inyecta `main.js`. Ausente = solo hay capa
  // device, que es lo que ve un móvil con el repo vacío.
  const repoTargets = deps.repoTargets || {};

  let burbuja = null;
  let deviceTargets = {};
  let ejecutando = false;
  let cancelado = false;
  let ultimoEstado = null;
  const suscriptores = [];

  // --- vistas --------------------------------------------------------------
  //
  // En AutoJS6 los ids del layout cuelgan de la ventana: `ventana.estado`,
  // `ventana.record`. El doble de `floaty` del Job 0 no tiene vistas hijas y
  // modela los handlers PLANOS sobre la ventana (`ventana.on(id, cb)`), así
  // que el adaptador sabe hablar las dos formas. La rama del dispositivo es la
  // primera; la segunda existe solo para que el doble sea utilizable, y se va
  // en cuanto el doble tenga hijas (anotado en el PR para el Job 6).
  function vistaDe(ventana, id) {
    return ventana && ventana[id] ? ventana[id] : null;
  }

  function enlazar(ventana, id, cb) {
    const vista = vistaDe(ventana, id);
    if (vista) vista.on('click', cb);
    else ventana.on(id, cb);
  }

  // Toda mutación de vistas pasa por aquí: un solo sitio que recordar.
  function pintar(fn) {
    ui.run(fn);
  }

  // --- modos: qué automatizaciones podrían pulsar de verdad ----------------
  //
  // El default `act` para un target sin `mode` es el mismo que fija
  // `config-validate.effective`. Se repite aquí porque `src/autojs/` no puede
  // requerir `src/core/` y la burbuja tiene que pintarse antes de que exista
  // ningún `cfg` resuelto. Es la única política duplicada del módulo y está
  // anotada en el PR.
  function modoDe(target) {
    return target && target.mode !== undefined ? target.mode : 'act';
  }

  function algunaEnAct() {
    const todos = store.merge(repoTargets, deviceTargets);
    return Object.keys(todos).some((id) => modoDe(todos[id]) === 'act');
  }

  function refrescarColor() {
    if (!burbuja) return;
    const armado = settings.dryRun === false && algunaEnAct();
    pintar(() => {
      const raiz = vistaDe(burbuja, 'raiz');
      if (raiz) raiz.attr('bg', armado ? BG_ARMADO : BG_NORMAL);
    });
  }

  // --- comandos ------------------------------------------------------------
  //
  // `onCommand` recibe el comando CRUDO. Lo que el overlay hace además por su
  // cuenta es lo que solo él puede hacer: es dueño de las dos llaves que el
  // watcher consulta (`isRunning`/`isCancelled`) y del interruptor maestro.
  function onCommand(cb) {
    suscriptores.push(cb);
  }

  function emitirComando(nombre) {
    registrar(`overlay: comando ${nombre}`);
    manejarComando(nombre);
    suscriptores.forEach((cb) => { cb(nombre); });
  }

  function manejarComando(nombre) {
    if (nombre === 'run') {
      // Rearmar es parte de ▶: si no, el run siguiente nacería ya cancelado y
      // el watcher pararía en su primera vuelta por la regla 1.
      ejecutando = true;
      cancelado = false;
      return;
    }
    if (nombre === 'stop') {
      cancelado = true;
      ejecutando = false;
      return;
    }
    if (nombre === 'dryRun') {
      settings.dryRun = !settings.dryRun;
      registrar(`overlay: dryRun ${settings.dryRun ? 'encendido' : 'APAGADO'}`);
      refrescarColor();
    }
  }

  function isRunning() { return ejecutando; }
  function isCancelled() { return cancelado; }

  // --- estado de la burbuja ------------------------------------------------
  //
  // Descarta el texto igual al último: el watcher publica en cada transición y
  // repintar por frame es trabajo del hilo de interfaz a cambio de nada.
  function setStatus(texto) {
    if (texto === ultimoEstado) return;
    ultimoEstado = texto;
    if (!burbuja) return;
    pintar(() => {
      const vista = vistaDe(burbuja, 'estado');
      if (vista) vista.setText(texto);
    });
  }

  // --- arranque ------------------------------------------------------------
  //
  // `floaty.window` LANZA sin permiso de superposición, así que comprobarlo es
  // condición para crear nada. Denegado: se abren los ajustes UNA vez (es la
  // única vía por la que el permiso puede llegar a concederse) y se sale con
  // `false`. No se vuelve a comprobar: el usuario no ha tenido ocasión de
  // tocar nada todavía, así que un segundo `checkPermission()` solo devolvería
  // lo mismo, y encadenarlos es exactamente el reintento que §S prohíbe.
  function crearBurbuja() {
    burbuja = floaty.window(LAYOUT_BURBUJA);
    burbuja.setPosition(0, 300);
    burbuja.exitOnClose();
    COMANDOS.forEach((nombre) => {
      enlazar(burbuja, nombre, () => { emitirComando(nombre); });
    });
    registrar('overlay: burbuja creada');
  }

  function start() {
    if (burbuja) return true;

    if (!floaty.checkPermission()) {
      floaty.requestPermission();
      toast('Sin permiso de superposición: no puedo mostrar la burbuja');
      registrar('overlay: permiso de superposición denegado, saliendo sin reintento');
      return false;
    }

    // Carga única de la capa device. El store en memoria es la fuente de
    // verdad del run; `store-fs` persiste como efecto y nadie relee el JSON.
    deviceTargets = storeFs.loadDevice(settings.deviceStorePath) || {};

    crearBurbuja();
    refrescarColor();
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
    setStatus: setStatus,
    onCommand: onCommand,
    isRunning: isRunning,
    isCancelled: isCancelled,
    release: release,
  };
}

// Los cinco controles de la burbuja. El id del control ES el comando que
// emite: una sola lista, y el layout no puede desalinearse del dispatch.
const COMANDOS = ['record', 'run', 'stop', 'dryRun', 'panel'];

const LAYOUT_BURBUJA = [
  '<vertical id="raiz" bg="#cc000000" padding="6">',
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
