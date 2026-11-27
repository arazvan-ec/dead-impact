'use strict';

// Entrypoint AutoJS6 y composition root: el ÚNICO fichero que requiere entre
// directorios. La doc de AutoJS6 solo demuestra `require()` al mismo
// directorio, así que los módulos de `src/core/` requieren solo hermanos y todo
// lo demás llega inyectado desde aquí.
//
// Aquí no hay lógica de automatización. Lo que sí es suyo, y de nadie más, es
// el CABLEADO: fundir las dos capas del store, validar lo fundido, poner en
// cuarentena lo que no pase, resolver la config efectiva una vez por id y
// arrancar el bucle que las vigila a todas.
//
// La interfaz por defecto es la burbuja (`overlay-config-mode`): el script
// arranca, la pinta y se queda esperando. El bucle NO arranca solo — lo arranca
// ▶ — y cuando arranca corre en un worker, porque bloquea durante minutos y el
// hilo de la interfaz tiene que seguir atendiendo a la burbuja. Que el script
// siga vivo después de que `main()` retorne NO es cosa de la ventana `floaty`
// —eso se creía aquí y el dispositivo lo desmintió el 2026-09-14: burbuja
// creada y script terminado en la línea siguiente—: lo sostiene el latido que
// deja `overlay.start()`, y `exitOnClose()` es lo contrario, la vía para que
// cerrar la burbuja mate el script.

const ajustes = require('./src/config/settings');
const targets = require('./src/config/targets');
const configValidate = require('./src/core/config-validate');
const scalingModule = require('./src/core/scaling');
const targetResolver = require('./src/core/target-resolver');
const taskMachine = require('./src/core/task-machine');
const flowMachine = require('./src/core/flow-machine');
const flowValidate = require('./src/core/flow-validate');
const recorderMachine = require('./src/core/recorder-machine');
const routeRecorderModule = require('./src/core/route-recorder');
const navigateModule = require('./src/core/navigate');
const targetStoreModule = require('./src/core/target-store');
const watcherModule = require('./src/core/watcher');
const env = require('./src/autojs/env');
const screenModule = require('./src/autojs/screen');
const tapper = require('./src/autojs/tapper');
const overlayModule = require('./src/autojs/overlay');
const panelModule = require('./src/autojs/panel');
const prompts = require('./src/autojs/prompts');
const storeFsModule = require('./src/autojs/store-fs');
const flowRunnerModule = require('./src/autojs/flow-runner');
const joystickTrazo = require('./src/core/joystick-trazo');
const routePadModule = require('./src/autojs/route-pad');
const minimapLocateModule = require('./src/core/minimap-locate');
const placeModule = require('./src/core/place');
const minimapModule = require('./src/autojs/minimap');
const placesModule = require('./src/autojs/places');
const goToModule = require('./src/autojs/go-to');

// Cada cuánto mira el hilo de flujos si hay uno pedido. Solo es la latencia
// entre elegirlo en la burbuja y que arranque.
const ESPERA_DE_FLUJOS_MS = 250;

// Registro de tareas de la capa REPO. Una automatización grabada en el móvil no
// tiene fichero aquí: lleva su task dentro de la entrada (DATA.md §Schema).
const TAREAS = [
  require('./src/tasks/close-loot-bag'),
  require('./src/tasks/craft-and-close-smoker'),
];

// El watcher emite entradas de log como OBJETOS con `kind` ('match', 'tap',
// 'verify', 'stop', 'heartbeat'); los adaptadores de `src/autojs/` emiten
// strings ya formados. Formatear es cosa de este adaptador y de nadie más: la
// forma estructurada es la que permite cambiar el destino del log (consola,
// fichero, telemetría) sin tocar el bucle.
//
// El `id` va delante en todo lo que es de una automatización: con N a la vez, un
// log sin id no dice de quién habla (nota 5 del PR del Stream C).
function formatear(entrada) {
  if (typeof entrada === 'string') return entrada;
  if (!entrada || !entrada.kind) return String(entrada);
  const k = entrada.kind;
  const quien = entrada.id ? `[${entrada.id}] ` : '';
  if (k === 'match') {
    return `${quien}match: similarity ${entrada.similarity} en (${entrada.point.x}, ${entrada.point.y})`;
  }
  if (k === 'tap') {
    const modo = entrada.dryRun ? `SIMULADO (${entrada.suppressedBy})` : 'REAL';
    return `${quien}tap ${modo} [${entrada.source}] en (${entrada.tap.point.x}, ${entrada.tap.point.y})`
      + ` durante ${entrada.tap.durationMs}ms`;
  }
  if (k === 'verify') {
    return `${quien}verify: ${entrada.verify.ok ? 'ok' : 'ko'} (${entrada.verify.reason})`;
  }
  if (k === 'stop') return `${quien}stop: ${entrada.reason}`;
  // Los flujos (`src/autojs/flow-runner.js`) y la pausa del watcher.
  if (k === 'pause') return `watcher: ${entrada.paused ? 'EN PAUSA, corre un flujo' : 'reanuda'}`;
  if (k === 'flow-node') return `[flujo ${entrada.id}] nodo ${entrada.node} (paso ${entrada.steps})`;
  if (k === 'flow-match') {
    return `[flujo ${entrada.id}] ${entrada.node}: similarity ${entrada.similarity}`
      + ` en (${entrada.point.x}, ${entrada.point.y})`;
  }
  if (k === 'flow-action') {
    return `[flujo ${entrada.id}] ${entrada.action} ${entrada.dryRun ? 'SIMULADO' : 'REAL'}`
      + ` ${JSON.stringify(entrada.detail)}`;
  }
  if (k === 'flow-heartbeat') {
    return `[flujo ${entrada.id}] latido: ${entrada.laps} vueltas, ${entrada.meanLapMs} ms/vuelta de media`;
  }
  if (k === 'flow-stop') {
    const por = entrada.message ? `${entrada.reason} (${entrada.message})` : entrada.reason;
    return `[flujo ${entrada.id}] stop: ${por} tras ${entrada.steps} pasos,`
      + ` ${Math.round(entrada.elapsedMs / 1000)}s, ${entrada.laps} vueltas a ${entrada.meanLapMs} ms/vuelta`;
  }
  if (k === 'heartbeat') {
    // La cuenta de la captura va AQUI y no en una linea propia: es el mismo
    // ritmo y la misma pregunta. «225 frames, 0 taps, 0 misses» no distingue
    // «he mirado 225 veces y no habia nada» de «no he llegado a mirar», y esa
    // ambiguedad se ha llevado dos sesiones enteras. Con la cuenta al lado, la
    // primera linea del latido ya lo dice.
    const c = entrada.captura;
    const capturas = c
      ? ` · capture(): ${c.llamadas} llamadas, ${c.imagenes} imágenes,`
        + ` ${c.vacias} vacías, ${c.fallos} fallos`
      : '';
    return `latido: ${entrada.frames} frames, ${entrada.taps} taps,`
      + ` ${entrada.misses} misses seguidos${capturas}`;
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

// El watcher publica un OBJETO de estado (nota 4 del PR del Stream C) y la
// burbuja solo sabe enseñar texto: traducir es de aquí, igual que `formatear`.
// Cabe una línea corta, así que se escoge lo que cambia: quién, en qué modo y
// el dato del evento.
function resumir(estado) {
  const cabeza = `${estado.name || estado.id} · ${estado.mode}`;
  if (estado.kind === 'tap') {
    const como = estado.suppressedBy ? `simulado (${estado.suppressedBy})` : 'REAL';
    return `${cabeza} · tap ${como} ${estado.taps}`;
  }
  if (estado.kind === 'match') return `${cabeza} · ve ${estado.similarity}`;
  if (estado.kind === 'verify' && estado.verify) {
    return `${cabeza} · verify ${estado.verify.ok ? 'ok' : estado.verify.reason}`;
  }
  if (estado.kind === 'stop') return `${cabeza} · parada: ${estado.reason}`;
  return `${cabeza} · ${estado.phase}`;
}

// La línea de la burbuja para un flujo: el nodo actual mientras corre y el
// motivo cuando para. Es el equivalente de `resumir` para el corredor.
function resumirFlujo(estado) {
  if (estado.kind === 'stop') {
    return `${estado.title} · parada: ${estado.reason}${estado.node ? ` en ${estado.node}` : ''}`;
  }
  return `${estado.title} · nodo ${estado.node} (paso ${estado.steps})`;
}

// Las rutas de `data/routes/` que pasan `validateRoute`, por id. Lo que no pasa
// se descarta POR RUTA con sus errores en el log, como los flujos; un id repetido
// entre ficheros se queda con el primero.
function rutasValidas(storeFs) {
  const validas = {};
  storeFs.loadRoutes(ajustes.routesDir).forEach((entrada) => {
    if (entrada.error) {
      registrar(`ruta ${entrada.file} descartada: ${entrada.error}`);
      return;
    }
    const veredicto = flowValidate.validateRoute(entrada.route);
    if (veredicto.ok !== true) {
      registrar(`ruta ${entrada.file} descartada (${veredicto.errors.length} errores):`);
      veredicto.errors.forEach((error) => { registrar(`  - ${error}`); });
      return;
    }
    if (Object.prototype.hasOwnProperty.call(validas, entrada.route.id)) {
      registrar(`ruta ${entrada.file} descartada: el id '${entrada.route.id}' ya lo tiene otro fichero`);
      return;
    }
    validas[entrada.route.id] = entrada.route;
  });
  return validas;
}

// Los ids que ya ocupan un fichero de `data/routes/`, válido o no: grabar una
// ruta escribe `<id>.json`, y lo que choca es el nombre del fichero.
function idsDeRutas(storeFs) {
  return storeFs.loadRoutes(ajustes.routesDir).map((entrada) => {
    return entrada.file.replace(/^.*\//, '').replace(/\.json$/, '');
  });
}

// Guardar una ruta grabada: pasa `validateRoute` ANTES de tocar el disco. El id
// acaba siendo el nombre del fichero, y el validador solo deja `[a-z0-9-]`.
function guardarRuta(storeFs, ruta) {
  const veredicto = flowValidate.validateRoute(ruta);
  if (veredicto.ok !== true) {
    registrar(`ruta '${ruta.id}' no se guarda: ${veredicto.errors.join('; ')}`);
    return false;
  }
  return storeFs.saveRoute(ajustes.routesDir, ruta);
}

// Lo que ya hay en `data/places/`, válido o no: guardar un sitio escribe
// `<id>.json`, y lo que choca es el nombre del fichero. `ref` es contra qué
// referencia se midió (null si el JSON no lo dice o no es un texto).
function sitiosEnDisco(storeFs) {
  return storeFs.loadPlaces(ajustes.placesDir).map((entrada) => {
    return {
      id: entrada.file.replace(/^.*\//, '').replace(/\.json$/, ''),
      ref: entrada.place && typeof entrada.place.ref === 'string' ? entrada.place.ref : null,
    };
  });
}

// Los sitios de `data/places/` que pasan `validate`, por id. Lo que no pasa se
// descarta POR SITIO con sus errores en el log y los demás siguen, como las rutas.
function sitiosValidos(storeFs) {
  const validos = [];
  storeFs.loadPlaces(ajustes.placesDir).forEach((entrada) => {
    if (entrada.error) {
      registrar(`sitio ${entrada.file} descartado: ${entrada.error}`);
      return;
    }
    const veredicto = placeModule.validate(entrada.place);
    if (veredicto.ok !== true) {
      registrar(`sitio ${entrada.file} descartado: ${veredicto.errors.join('; ')}`);
      return;
    }
    validos.push(entrada.place);
  });
  return validos;
}

// El prefijo del id de las entradas «📍 Ir a <sitio>» del selector ⛓. Los ids
// de flujo son kebab-case y no pueden llevar «:», así que no chocan con ninguno.
const PREFIJO_IR_A = 'ir-a:';

// Guardar un sitio: pasa `validate` ANTES de tocar el disco, como las rutas.
function guardarSitio(storeFs, sitio) {
  const veredicto = placeModule.validate(sitio);
  if (veredicto.ok !== true) {
    registrar(`sitio '${sitio.id}' no se guarda: ${veredicto.errors.join('; ')}`);
    return false;
  }
  return storeFs.savePlace(ajustes.placesDir, sitio);
}

// Una acción `{kind: 'route', route}` pasa a `{kind: 'walks', steps}`: es lo
// único que la máquina camina. Sin mutar el flujo leído. Solo se llama con un
// flujo que ya pasó `validate` contra estas mismas rutas, así que la ruta existe.
function flujoConRutas(flow, rutas) {
  const nodes = {};
  Object.keys(flow.nodes).forEach((id) => {
    const node = flow.nodes[id];
    nodes[id] = node.action.kind === 'route'
      ? Object.assign({}, node, { action: { kind: 'walks', steps: rutas[node.action.route].steps } })
      : node;
  });
  return Object.assign({}, flow, { nodes: nodes });
}

// Los flujos de `data/flows/` que pasan `flow-validate` contra los targets
// conocidos (repo ⊕ device) y las rutas de `data/routes/`. Lo que no pasa se
// descarta POR FLUJO, con sus errores en el log, y los demás siguen: un flujo
// roto no puede dejar al owner sin el selector. Un id repetido entre ficheros se
// queda con el primero, para que elegir por id no sea ambiguo. Lo que sale ya
// lleva sus rutas resueltas a `walks`.
function flujosValidos(storeFs, fundido) {
  const conocidos = Object.keys(fundido);
  const rutas = rutasValidas(storeFs);
  const validos = [];
  const vistos = {};
  storeFs.loadFlows(ajustes.flowsDir).forEach((entrada) => {
    if (entrada.error) {
      registrar(`flujo ${entrada.file} descartado: ${entrada.error}`);
      return;
    }
    const veredicto = flowValidate.validate(entrada.flow, conocidos, Object.keys(rutas));
    if (veredicto.ok !== true) {
      registrar(`flujo ${entrada.file} descartado (${veredicto.errors.length} errores):`);
      veredicto.errors.forEach((error) => { registrar(`  - ${error}`); });
      return;
    }
    if (vistos[entrada.flow.id]) {
      registrar(`flujo ${entrada.file} descartado: el id '${entrada.flow.id}' ya lo tiene ${vistos[entrada.flow.id]}`);
      return;
    }
    vistos[entrada.flow.id] = entrada.file;
    validos.push({ id: entrada.flow.id, title: entrada.flow.title, flow: flujoConRutas(entrada.flow, rutas) });
  });
  // Cada ruta guardada sale también en ⛓ como un flujo de un solo paso que la
  // recorre: sin esto, una ruta recién grabada no se podía probar ni usar sin
  // escribir un flujo a mano (owner, 2026-11-26). Pasa por `validate` como
  // cualquier otro, y si su id choca con un flujo de fichero, gana el fichero.
  Object.keys(rutas).forEach((idRuta) => {
    const flow = flujoDeRuta(rutas[idRuta]);
    if (vistos[flow.id]) {
      registrar(`ruta ${idRuta}: no sale en ⛓, el id '${flow.id}' ya lo tiene ${vistos[flow.id]}`);
      return;
    }
    const veredicto = flowValidate.validate(flow, conocidos, Object.keys(rutas));
    if (veredicto.ok !== true) {
      registrar(`ruta ${idRuta}: no sale en ⛓ (${veredicto.errors.join('; ')})`);
      return;
    }
    vistos[flow.id] = 'data/routes';
    validos.push({ id: flow.id, title: flow.title, flow: flujoConRutas(flow, rutas) });
  });
  return validos;
}

// El flujo que recorre una ruta guardada y para: un nodo `always` con la acción
// `route`. Su tiempo máximo es lo que suman los pasos más un margen holgado.
function flujoDeRuta(ruta) {
  const totalMs = ruta.steps.reduce((suma, paso) => suma + paso.ms, 0);
  return {
    id: 'ruta-' + ruta.id,
    title: '🧭 Ruta: ' + (ruta.title || ruta.id),
    start: 'recorrer',
    limits: { maxRuntimeMs: totalMs + 30000, maxSteps: 2 },
    nodes: {
      recorrer: {
        recognize: { kind: 'always' },
        action: { kind: 'route', route: ruta.id },
        next: [],
        timeoutMs: 1000,
        onTimeout: 'abort',
      },
    },
  };
}

// Lo que el corredor necesita para reconocer cada target que el flujo usa:
// plantilla, umbral y región YA escalada al dispositivo. Sale de `effective`,
// la misma resolución que usa el watcher (un target no tiene dos umbrales según
// quién lo mire), con una task mínima porque aquí no hay tap que verificar.
// Se resuelve una vez por run y por target, como el escalado del watcher.
function reconocedoresDe(flow, fundido, deviceRes) {
  const salida = {};
  Object.keys(flow.nodes).forEach((nodo) => {
    const recognize = flow.nodes[nodo].recognize;
    if (recognize.kind !== 'template' || salida[recognize.target]) return;
    const id = recognize.target;
    const cfg = configValidate.effective(ajustes, Object.assign({ id: id }, fundido[id]),
      { targetId: id, verify: 'none' });
    salida[id] = {
      template: cfg.template,
      threshold: cfg.threshold !== undefined ? cfg.threshold : ajustes.defaultThreshold,
      region: Array.isArray(cfg.region)
        ? scalingModule.scaleRect(cfg.region, cfg.baseResolution, deviceRes)
        : null,
    };
  });
  return salida;
}

// La task de una automatización: fichero propio si es del repo, embebida si la
// grabó el móvil. Son la misma forma (`{targetId, verify, stops?}`), que es lo
// que permite que el resto del cableado no distinga de dónde vino.
function tareaDe(id, target) {
  for (let i = 0; i < TAREAS.length; i += 1) {
    if (TAREAS[i].targetId === id) return TAREAS[i];
  }
  return target && target.task ? target.task : null;
}

// Cuarentena por id: una entrada que no pasa `validate` —o cuyo `effective`
// lanza— se queda FUERA del run y en `off`, y las demás arrancan. Impedir el
// arranque entero dejaría al owner sin la única interfaz desde la que puede
// desactivarla o volver a grabarla, que es justo lo que no puede pasar en un
// móvil.
function componer(fundido, device, deviceRes) {
  const automatizaciones = [];

  const validacion = configValidate.validate(ajustes, fundido, targets);
  // `validate` devuelve `{ok: true}` a secas en verde: en verde no hay nada que
  // poner en cuarentena (nota 1 del PR del Stream A).
  const errores = validacion.byId || {};

  Object.keys(fundido).forEach((id) => {
    const target = fundido[id];

    // `fallback` es un campo de la capa repo y `merge` ya lo descarta de la
    // device, así que a `validate` le llega limpio y no puede verlo. Mirar la
    // capa CRUDA es lo único que convierte ese descarte en un aviso en vez de
    // en un silencio, y sale caro callarse: quien lo escribió a mano estaba
    // intentando encender el tap a ciegas sin calibrar.
    if (device[id] && device[id].fallback !== undefined) {
      cuarentena(fundido, id, 'declara `fallback` en data/targets.json, que es un campo'
        + ' del repositorio: el tap por coordenadas exige haberlas calibrado');
      return;
    }

    if (errores[id]) {
      cuarentena(fundido, id, errores[id].join('; '));
      return;
    }

    const task = tareaDe(id, target);
    if (!task) {
      cuarentena(fundido, id, 'no tiene task: ni fichero en src/tasks/ ni `task` embebida');
      return;
    }

    let cfg;
    try {
      cfg = configValidate.effective(ajustes, Object.assign({ id: id }, target), task);
    } catch (error) {
      cuarentena(fundido, id, error.message);
      return;
    }

    automatizaciones.push({
      id: id,
      cfg: cfg,
      // Se escala UNA vez por id, aquí: dentro del bucle serían dos
      // multiplicaciones por frame para un valor que no cambia. Y desde la
      // baseResolution DE LA AUTOMATIZACIÓN, que en una grabada es la del móvil
      // que la grabó y no tiene por qué ser la de settings (D4).
      regionDev: scalingModule.scaleRect(cfg.region, cfg.baseResolution, deviceRes),
    });
  });

  // Los errores que no son de ningún id son de `settings`, y no hay id que
  // poner en cuarentena: el run sigue con lo que sí es válido. Pero se AVISAN
  // por toast, no solo por consola — en el móvil nadie está mirando el log, y
  // antes de este cableado un settings inválido paraba el arranque entero con
  // su aviso. Degradarlo a `console.log` habría cambiado «no arranco y te digo
  // por qué» por «arranco raro y no te lo digo».
  if (validacion.ok !== true) {
    const deIds = {};
    Object.keys(errores).forEach((id) => {
      errores[id].forEach((error) => { deIds[error] = true; });
    });
    const deSettings = validacion.errors.filter((error) => !deIds[error]);
    if (deSettings.length > 0) {
      avisar(`settings inválidos (${deSettings.length}): arranco igual, revísalos`);
      deSettings.forEach((error) => { console.log(`  - ${error}`); });
    }
  }

  return automatizaciones;
}

function cuarentena(fundido, id, motivo) {
  fundido[id].mode = 'off';
  avisar(`'${id}' en cuarentena: ${motivo}`);
}

// `enCurso` es el array VIVO de automatizaciones del run: lo vacía y lo rellena
// este paso, y quien lo tiene (main) le aplica encima los cambios de modo del
// panel. Devolverlo no serviría: el que escucha se suscribe una sola vez.
function correr(overlay, screen, storeFs, deviceRes, enCurso, corredor) {
  // La capa device se relee en cada arranque: entre un run y el siguiente puede
  // haber una grabación nueva o un modo conmutado desde el panel, y los dos
  // están ya en disco (`store-fs` persiste en el mismo paso).
  const device = storeFs.loadDevice(ajustes.deviceStorePath);
  const fundido = targetStoreModule.merge(targets, device);
  const automatizaciones = componer(fundido, device, deviceRes);

  enCurso.length = 0;
  automatizaciones.forEach((automatizacion) => { enCurso.push(automatizacion); });

  if (automatizaciones.length === 0) {
    avisar('no hay ninguna automatización utilizable: graba una con ●');
    return null;
  }

  // Quién entra en el run y en qué modo. Una `off` no se escanea —ni pide su
  // plantilla, ni cuenta misses—, así que desde fuera es indistinguible de una
  // que escanea y no ve nada nunca: las dos salen del run con cero de todo. El
  // 2026-09-17 esa ambigüedad costó una sesión entera de arqueología sobre un
  // log de 225 frames. Una línea por automatización al arrancar lo resuelve
  // antes de mirar nada más, y de paso dice qué plantilla va a buscar cada una.
  automatizaciones.forEach((automatizacion) => {
    registrar(`[${automatizacion.id}] ${automatizacion.cfg.mode}`
      + ` · ${automatizacion.cfg.template}`
      + ` · region ${JSON.stringify(automatizacion.regionDev)}`);
  });

  const watcher = watcherModule.createWatcher({
    machine: taskMachine,
    toTap: targetResolver.toTap,
    automations: automatizaciones,
    deviceRes: deviceRes,
    settings: ajustes,
    screen: screen,
    tapper: tapper,
    clock: { now: function () { return Date.now(); } },
    sleep: sleep,
    // El latido del watcher sale con lo que la maquina sabe; lo que ha hecho la
    // captura lo sabe `screen`, y quien tiene a los dos delante es este
    // cableado. Juntarlos aqui es exactamente el trabajo del composition root.
    log: function (entrada) {
      if (entrada && entrada.kind === 'heartbeat' && typeof screen.stats === 'function') {
        entrada.captura = screen.stats();
      }
      registrar(entrada);
    },
    rng: Math.random,
    // ■ de la burbuja: el único stop que no es de ninguna máquina.
    isCancelled: overlay.isCancelled,
    // Mientras corre un flujo el watcher no pulsa: dos dueños de los taps a la
    // vez es lo que el plan de flujos prohíbe.
    isPaused: corredor.isActive,
    publish: function (estado) { overlay.setStatus(resumir(estado)); },
  });

  const resumen = watcher.run();
  const ids = Object.keys(resumen.byId);
  avisar(`parada por ${resumen.stop.reason} tras ${Math.round(resumen.elapsedMs / 1000)}s`
    + ` (${ids.length} automatizaciones)`);
  ids.forEach((id) => {
    const suyo = resumen.byId[id];
    registrar(`[${id}] ${suyo.detections} detecciones, ${suyo.taps} taps`
      + `, ${suyo.misses} misses seguidos`);
  });
  return resumen;
}

function main() {
  // Accesibilidad + permiso de captura. null = el usuario denegó la captura:
  // salida limpia, sin reintento.
  env.guardarLogEn(ajustes.logFile);
  const listo = env.ensureReady({ toast: toast, log: registrar });
  if (!listo) return;

  const screen = screenModule.createScreen({ log: registrar });
  const storeFs = storeFsModule.createStoreFs({ log: registrar });

  // Una sola `screen` para todo el proceso: el grabador la usa para capturar y
  // para el self-test, y el bucle para escanear. Sus plantillas se cachean por
  // ruta y se sueltan en `release()`, así que partirla en dos las duplicaría.
  // La capa device se relee en cada llamada: un flujo recién copiado a
  // `data/flows/` aparece al abrir el selector, sin reiniciar el script.
  function flujosDelSelector() {
    const fundido = targetStoreModule.merge(targets, storeFs.loadDevice(ajustes.deviceStorePath));
    const flujos = flujosValidos(storeFs, fundido).map((f) => ({ id: f.id, title: f.title }));
    // Cada sitio guardado sale también en ⛓ como «📍 Ir a <sitio>», igual que cada
    // ruta sale como «🧭 Ruta: …». No es un flujo: `ejecutarFlujo` lo reconoce por
    // el prefijo y lo corre con `go-to`.
    const irA = sitiosValidos(storeFs).map((sitio) => ({ id: PREFIJO_IR_A + sitio.id, title: '📍 Ir a ' + sitio.title }));
    return flujos.concat(irA);
  }

  // El panel de rutas (🧭). Camina por el corredor y escribe su línea de estado
  // en la burbuja, y los dos se crean DESPUÉS (el corredor necesita el overlay y
  // el overlay necesita este panel): por eso lo que necesita de ellos son
  // funciones que los miran al usarse, cuando todo está ya cableado, y no
  // referencias.
  const panelDeRutas = routePadModule.createRoutePad({
    recorder: routeRecorderModule,
    settings: ajustes,
    prompts: prompts,
    log: registrar,
    walk: function (dir, ms) { return corredor.walk(dir, ms); },
    routeIds: function () { return idsDeRutas(storeFs); },
    saveRoute: function (ruta) { return guardarRuta(storeFs, ruta); },
    setStatus: function (texto) { overlay.setStatus(texto); },
  });

  // 📍 (PR-4b-1). Captura en el worker del overlay, con la burbuja oculta, y su
  // línea de estado la escribe en la burbuja: el overlay se crea después, así que
  // `setStatus` lo mira al usarse.
  const minimapa = minimapModule.createMinimap({
    settings: ajustes,
    log: registrar,
    capture: function () { return screen.capture(); },
    locate: minimapLocateModule.locate,
  });
  const sitios = placesModule.createPlaces({
    log: registrar,
    minimap: minimapa,
    nextName: placeModule.nextName,
    fromName: placeModule.fromName,
    placesOnDisk: function () { return sitiosEnDisco(storeFs); },
    referenceName: ajustes.placesReferencePath.replace(/^.*\//, ''),
    refOf: placeModule.refOf,
    readReference: function () { return storeFs.readReference(ajustes.placesReferencePath); },
    saveReference: function (imagen) { return storeFs.saveReference(ajustes.placesReferencePath, imagen); },
    savePlace: function (sitio) { return guardarSitio(storeFs, sitio); },
    setStatus: function (texto) { overlay.setStatus(texto); },
  });

  const overlay = overlayModule.createOverlay({
    recorder: recorderMachine,
    store: targetStoreModule,
    storeFs: storeFs,
    prompts: prompts,
    screen: screen,
    panel: panelModule.createPanel,
    settings: ajustes,
    log: registrar,
    // La capa repo. `src/autojs/` no puede requerir `src/config/`, así que la
    // inyecta el composition root (nota 2 del PR del Stream D).
    repoTargets: targets,
    flows: flujosDelSelector,
    routePad: panelDeRutas,
    places: sitios,
  });

  if (!overlay.start()) return;

  if (ajustes.dryRun) avisar('dryRun: se registrarán los taps, no se tocará la pantalla');

  // El panel puede encender una automatización en mitad del run, y el watcher
  // relee `cfg.mode` en cada vuelta precisamente por eso: este es el canal que
  // une las dos cosas. Sin él, activar la acción desde el panel no haría nada
  // hasta el ▶ siguiente — que es justo el paso 3 del Job 7.
  const enCurso = [];
  overlay.onModeChange((id, modo) => {
    enCurso.forEach((automatizacion) => {
      if (automatizacion.id === id) automatizacion.cfg.mode = modo;
    });
  });

  // El corredor de flujos. Comparte `screen`, `tapper` y el ■ con el watcher; lo
  // único suyo es que, mientras corre, el watcher se pausa (`isActive`).
  const corredor = flowRunnerModule.createFlowRunner({
    machine: flowMachine,
    screen: screen,
    tapper: tapper,
    toTap: targetResolver.toTap,
    isHit: taskMachine.esHit,
    settings: ajustes,
    clock: { now: function () { return Date.now(); } },
    sleep: sleep,
    log: registrar,
    publish: function (estado) { overlay.setStatus(resumirFlujo(estado)); },
    isCancelled: overlay.isCancelled,
    rng: Math.random,
    trazoDeJoystick: joystickTrazo.trazoDeJoystick,
  });

  // «📍 Ir a <sitio>» (PR-4b-2). Camina por el corredor, localiza con el mismo
  // minimapa que 📍 y oculta la burbuja en cada captura con la misma función.
  const irA = goToModule.createGoTo({
    log: registrar,
    setStatus: function (texto) { overlay.setStatus(texto); },
    settings: ajustes,
    navigate: navigateModule,
    minimap: minimapa,
    readReference: function () { return storeFs.readReference(ajustes.placesReferencePath); },
    referenceName: ajustes.placesReferencePath.replace(/^.*\//, ''),
    refOf: placeModule.refOf,
    placeById: function (id) {
      return sitiosValidos(storeFs).filter((sitio) => sitio.id === id)[0] || null;
    },
    walkSession: function (fn) { return corredor.walkSession(fn); },
    sinBurbuja: overlay.withoutBubble,
    blockedBy: function () {
      if (overlay.isPanelOpen()) return 'cierra el panel ☰ antes: tapa el minimapa';
      if (panelDeRutas.isOpen()) return 'cierra el panel 🧭 antes: tapa el minimapa';
      return null;
    },
    isCancelled: overlay.isCancelled,
    sleep: sleep,
    clock: { now: function () { return Date.now(); } },
  });

  // Un solo hilo para TODOS los flujos, que espera a que se pida uno. No es
  // comodidad: la proyección de captura es POR HILO y `screen.capture()` solo
  // admite tres re-peticiones en todo el proceso, así que un hilo por flujo se
  // comería ese cupo en tres ejecuciones y dejaría ciego al watcher y al
  // grabador. El hilo muere con la interfaz (`isReleased`).
  const pendientesDeFlujo = [];
  let hiloDeFlujos = null;

  function ejecutarFlujo(id) {
    try {
      if (id.indexOf(PREFIJO_IR_A) === 0) {
        irA.go(id.slice(PREFIJO_IR_A.length));
        return;
      }
      // Se mide AQUI por lo mismo que en ▶: la pantalla pudo girar desde el arranque.
      const resAhora = env.deviceRes();
      const fundido = targetStoreModule.merge(targets, storeFs.loadDevice(ajustes.deviceStorePath));
      const elegido = flujosValidos(storeFs, fundido).filter((f) => f.id === id)[0];
      if (!elegido) {
        avisar(`el flujo '${id}' ya no es válido: mira el log`);
        return;
      }
      corredor.run({
        flow: elegido.flow,
        recognizers: reconocedoresDe(elegido.flow, fundido, resAhora),
        deviceRes: resAhora,
      });
    } catch (error) {
      avisar(`el flujo '${id}' no ha podido correr: ${error.message}`);
    } finally {
      overlay.setFlowActive(false);
    }
  }

  function servirFlujos() {
    while (!overlay.isReleased()) {
      const id = pendientesDeFlujo.shift();
      if (id === undefined) {
        sleep(ESPERA_DE_FLUJOS_MS);
      } else {
        ejecutarFlujo(id);
      }
    }
  }

  overlay.onFlowSelected((id) => {
    pendientesDeFlujo.push(id);
    if (hiloDeFlujos === null) hiloDeFlujos = threads.start(servirFlujos);
  });

  let corriendo = false;
  overlay.onCommand((nombre) => {
    if (nombre !== 'run' || corriendo) return;
    corriendo = true;
    // El bucle bloquea durante minutos y este handler corre en el hilo de la
    // interfaz: arrancarlo aquí dejaría la burbuja congelada, ■ incluido.
    threads.start(() => {
      try {
        // Se mide AQUI, no al arrancar el script: la resolución cambia con la
        // orientación y `listo.deviceRes` es la de hace minutos, cuando el
        // móvil podía estar en vertical y el juego va en horizontal.
        const resAhora = env.deviceRes();
        if (resAhora.width !== listo.deviceRes.width || resAhora.height !== listo.deviceRes.height) {
          registrar(`main: la pantalla ha cambiado a ${resAhora.width}x${resAhora.height} desde el arranque`);
        }
        correr(overlay, screen, storeFs, resAhora, enCurso, corredor);
      } catch (error) {
        // Un error del bucle no se recupera desde la burbuja: lo que queda es
        // cerrar limpio. Las plantillas cacheadas y las ventanas `floaty` son
        // recursos del sistema, así que se sueltan pase lo que pase.
        avisar(`el bucle se ha parado por un error: ${error.message}`);
        screen.release();
        overlay.release();
      } finally {
        corriendo = false;
      }
    });
  });
}

main();
