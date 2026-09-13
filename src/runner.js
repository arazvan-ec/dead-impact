'use strict';

// Bucle de ejecución de UNA automatización — el camino N=1. Desde
// `overlay-config-mode` ya no tiene bucle propio: envuelve a
// `src/core/watcher.js` con una sola automatización en `act`. No requiere NADA
// (el watcher llega inyectado, como todo lo demás) y sigue sin decidir política.
//
// Por qué envolver y no borrar, y no dejarlo como estaba: tras el cableado de
// `main.js` nada en producción llama aquí, y un módulo con 20 tests que no
// vigilan nada de lo que corre en el móvil parece mantenido sin serlo. Envuelto,
// esos 20 tests pasan a ser lo que el plan dice que son: la red del camino de
// una sola tarea **sobre el bucle real**.
//
// El contrato de ENTRADA y de SALIDA no cambia (`.claude/flywheel/specs/
// close-loot-bag.plan.md` §Runner): mismos `deps`, mismo `{taps, misses, stop,
// elapsedMs}` y mismas entradas de log. Lo que sigue es exactamente la
// traducción entre ese contrato y el del watcher, que es más ancho.

// El ÚNICO `require()` entre directorios fuera de `main.js`, y la excepción
// tiene fecha de caducidad escrita: tras el cableado de F3, `main.js` ya no
// requiere este fichero, así que esta línea no la evalúa nunca Rhino —solo la
// suite, en Node— y la convención de `CLAUDE.md` (la doc de AutoJS6 solo
// garantiza requires al mismo directorio) sigue en pie donde importa. Si algún
// día el camino N=1 vuelve a producción, lo que hay que hacer es inyectar el
// watcher desde el composition root, no mover el fichero.
const watcherModule = require('./core/watcher');

// El id es interno: el watcher lleva contadores y logs por automatización y
// aquí solo hay una, así que nunca sale a la superficie.
const UNICA = 'runner';

function createRunner(deps) {
  const cfg = deps.cfg;

  // Misma comprobación y mismo mensaje que antes: el watcher también falla si
  // falta la plantilla, pero con su texto. Es contrato del runner y tiene test.
  if (!cfg || typeof cfg.template !== 'string') {
    throw new Error('runner: cfg.template ausente — screen.match no tiene plantilla que buscar');
  }

  // El watcher escala el ancla de un tap con la `baseResolution` DE LA
  // AUTOMATIZACIÓN (D4: una grabada trae la del móvil que la grabó). El runner
  // la recibe aparte, como `baseRes`, y es la misma cosa: se le pone dentro.
  const cfgUnica = Object.assign({}, cfg, {
    // `act` porque el runner no conoce los modos: su única automatización
    // siempre trabaja, y lo que decide si el gesto se ejecuta es el `dryRun`
    // global, igual que antes.
    mode: 'act',
    baseResolution: deps.baseRes,
  });

  // Los tres ajustes que el watcher lee y el runner no tenía. Los dos primeros
  // son cotas GLOBALES que aquí tienen que ser inalcanzables: los stops de este
  // bucle son los de la máquina (`cfg.stops`), y adelantárselos cambiaría el
  // motivo de parada que el llamante recibe.
  const settingsUnica = Object.assign({}, deps.settings, {
    stops: { maxRuntimeMs: Infinity },
    // Sin cota, el bucle duerme exactamente lo que pide la máquina —que es lo
    // que hacía el runner— en vez de despertarse a comprobar los stops globales.
    idleIntervalMs: Infinity,
    statusRefreshMs: 0,
  });

  // El watcher etiqueta cada entrada con el id de quién habla y con el motivo
  // de un gesto suprimido, porque vigila N. Aquí N=1: las dos cosas sobran y el
  // contrato del log del runner no las lleva.
  function registrar(entrada) {
    // `all-done` es el motivo del BUCLE cuando ya no queda ninguna
    // automatizacion viva. Con N=1 llega SIEMPRE detras del STOP de la maquina,
    // que es el que dice de verdad por que se ha parado: duplicarlo en el log
    // solo contaria dos veces la misma parada.
    if (entrada && entrada.kind === 'stop' && entrada.reason === 'all-done'
        && entrada.id === undefined) {
      return undefined;
    }
    if (!entrada || entrada.id === undefined) return deps.log(entrada);
    const salida = {};
    Object.keys(entrada).forEach((clave) => {
      if (clave !== 'id' && clave !== 'suppressedBy') salida[clave] = entrada[clave];
    });
    return deps.log(salida);
  }

  const watcher = watcherModule.createWatcher({
    machine: deps.machine,
    toTap: deps.toTap,
    automations: [{ id: UNICA, cfg: cfgUnica, regionDev: deps.regionDev }],
    deviceRes: deps.deviceRes,
    settings: settingsUnica,
    screen: deps.screen,
    tapper: deps.tapper,
    clock: deps.clock,
    sleep: deps.sleep,
    log: registrar,
    rng: deps.rng,
    isCancelled: deps.isCancelled,
    // No hay burbuja que actualizar en el camino N=1.
    publish: function () {},
  });

  function run() {
    const resultado = watcher.run();
    const suya = resultado.byId[UNICA];
    return {
      taps: suya.taps,
      misses: suya.misses,
      // `all-done` es el motivo del BUCLE cuando la única automatización se ha
      // parado; el motivo que el runner promete es el de su máquina.
      stop: { reason: resultado.stop.reason === 'all-done' && suya.stop
        ? suya.stop.reason
        : resultado.stop.reason },
      elapsedMs: resultado.elapsedMs,
    };
  }

  return { run: run };
}

module.exports = { createRunner: createRunner };
