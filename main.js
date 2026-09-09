'use strict';

// Entrypoint AutoJS6 y composition root: el ÚNICO fichero que requiere entre
// directorios. La doc de AutoJS6 solo demuestra `require()` al mismo
// directorio, así que los módulos de `src/core/` requieren solo hermanos y
// todo lo demás llega inyectado desde aquí.
//
// Aquí no hay lógica de automatización: se valida la config, se comprueba que
// el dispositivo está listo, se resuelve la configuración efectiva UNA vez y
// se arranca el bucle. Añadir una automatización nueva = otra entrada en
// `targets.js` + su PNG + su fichero en `src/tasks/` + una línea en `TAREAS`.

const settings = require('./src/config/settings');
const targets = require('./src/config/targets');
const configValidate = require('./src/core/config-validate');
const scaling = require('./src/core/scaling');
const targetResolver = require('./src/core/target-resolver');
const taskMachine = require('./src/core/task-machine');
const runnerModule = require('./src/runner');
const env = require('./src/autojs/env');
const screenModule = require('./src/autojs/screen');
const tapper = require('./src/autojs/tapper');

// Registro de tareas. Hoy una; el orden es el de ejecución.
const TAREAS = [
  require('./src/tasks/close-loot-bag'),
  require('./src/tasks/dismiss-ad-banner'),
];

// El runner emite entradas de log como OBJETOS con `kind` ('match', 'tap',
// 'verify', 'stop', 'heartbeat'); los adaptadores de `src/autojs/` emiten
// strings ya formados. Formatear es cosa de este adaptador y de nadie más: la
// forma estructurada es la que permite cambiar el destino del log (consola,
// fichero, telemetría) sin tocar el bucle.
function formatear(entrada) {
  if (typeof entrada === 'string') return entrada;
  if (!entrada || !entrada.kind) return String(entrada);
  const k = entrada.kind;
  if (k === 'match') {
    return `match: similarity ${entrada.similarity} en (${entrada.point.x}, ${entrada.point.y})`;
  }
  if (k === 'tap') {
    const modo = entrada.dryRun ? 'DRY-RUN (no se toca la pantalla)' : 'REAL';
    return `tap ${modo} [${entrada.source}] en (${entrada.tap.point.x}, ${entrada.tap.point.y})`
      + ` durante ${entrada.tap.durationMs}ms`;
  }
  if (k === 'verify') {
    return `verify: ${entrada.verify.ok ? 'ok' : 'ko'} (${entrada.verify.reason})`;
  }
  if (k === 'stop') return `stop: ${entrada.reason}`;
  if (k === 'heartbeat') {
    return `latido: ${entrada.frames} frames, ${entrada.taps} taps, ${entrada.misses} misses seguidos`;
  }
  return JSON.stringify(entrada);
}

function registrar(entrada) {
  console.log(formatear(entrada));
}

function avisar(mensaje) {
  toast(mensaje);
  console.log(mensaje);
}

// Resuelve la configuración efectiva de una tarea. El id entra por `target.id`
// porque `targets.js` está indexado por él y `effective()` tiene que poder
// comprobar que `task.targetId` coincide.
function configDe(task) {
  const target = targets[task.targetId];
  if (!target) {
    throw new Error(`la tarea apunta a un target que no existe en targets.js: '${task.targetId}'`);
  }
  return configValidate.effective(settings, Object.assign({ id: task.targetId }, target), task);
}

function ejecutar(task, deviceRes, screen) {
  const cfg = configDe(task);
  // Se escala UNA vez, aquí: dentro del bucle serían dos multiplicaciones por
  // frame para un valor que no cambia.
  const regionDev = scaling.scaleRect(cfg.region, settings.baseResolution, deviceRes);

  registrar(`tarea '${task.targetId}': region ${regionDev.join(',')} del dispositivo`
    + `, threshold ${cfg.threshold}, fallback ${cfg.fallback.enabled ? 'habilitado' : 'deshabilitado'}`);

  const runner = runnerModule.createRunner({
    machine: taskMachine,
    toTap: targetResolver.toTap,
    cfg: cfg,
    regionDev: regionDev,
    baseRes: settings.baseResolution,
    deviceRes: deviceRes,
    settings: settings,
    screen: screen,
    tapper: tapper,
    clock: { now: function () { return Date.now(); } },
    sleep: sleep,
    log: registrar,
    rng: Math.random,
  });
  return runner.run();
}

function main() {
  // Red de seguridad estática sobre TODO el registro, antes de tocar el
  // dispositivo: una region fuera de la pantalla o un stop a 0 se ven aquí y
  // no a mitad de un bucle de taps.
  const validacion = configValidate.validate(settings, targets);
  if (!validacion.ok) {
    avisar(`Configuración inválida (${validacion.errors.length} errores): no arranco`);
    validacion.errors.forEach((error) => console.log(`  - ${error}`));
    return;
  }

  // Accesibilidad + permiso de captura. null = el usuario denegó la captura:
  // salida limpia, sin reintento.
  const listo = env.ensureReady({ toast: toast, log: registrar });
  if (!listo) return;

  if (settings.dryRun) avisar('dryRun: se registrarán los taps, no se tocará la pantalla');

  const screen = screenModule.createScreen({ log: registrar });
  try {
    TAREAS.forEach((task) => {
      let resumen;
      try {
        resumen = ejecutar(task, listo.deviceRes, screen);
      } catch (error) {
        avisar(`tarea '${task.targetId}': ${error.message}`);
        return;
      }
      avisar(`'${task.targetId}': ${resumen.taps} taps, ${resumen.misses} misses seguidos`
        + `, parada por ${resumen.stop.reason} tras ${Math.round(resumen.elapsedMs / 1000)}s`);
    });
  } finally {
    // Las plantillas de `images.read()` sí se reciclan, y hay que hacerlo pase
    // lo que pase: una excepción a mitad del bucle no debe dejarlas colgando.
    screen.release();
  }
}

main();
