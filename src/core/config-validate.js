'use strict';

// Validación de configuración: JS puro, sin globals de AutoJS6 y sin requires
// fuera de este directorio.
//
// `validate` comprueba **formas estáticas** sobre `settings` + el registro
// entero de `targets`: es la red que se pasa una vez al arrancar. `effective`
// (capa siguiente) mezcla settings ⊕ target ⊕ task y comprueba las invariantes
// que dependen de los valores ya resueltos.

// `sourceOf` es quien decide de qué capa viene un id, y es el mismo predicado
// que usa el store: dos definiciones de «esto es del repo» se separarían en
// cuanto una de las dos aprendiera algo (hoy, que una clave heredada del
// prototipo no cuenta).
const targetStore = require('./target-store');

const SUFIJO_TEMPLATE = /@[0-9]+x[0-9]+\.png$/;
const NOMBRES_STOPS = ['maxRuntimeMs', 'maxTaps', 'maxConsecutiveMisses'];
// Límites duros de una secuencia (spec §S): una secuencia larga a ciegas es
// exactamente el dedo fantasma que el repo evita, y una espera fuera de rango
// convierte la secuencia en otra cosa —por abajo, una ráfaga que el bucle no
// puede cortar; por arriba, dos automatizaciones sueltas con un hueco enorme.
const PASOS_MIN = 2;
const PASOS_MAX = 8;
const ESPERA_PASO_MIN = 100;
const ESPERA_PASO_MAX = 5000;
// Los modos y su default los define `target-store`, que es quien gobierna la
// transición: aquí se importan en vez de copiarse.
const MODOS_STORE = targetStore.MODOS;
const MODO_POR_DEFECTO_STORE = targetStore.MODO_POR_DEFECTO;

function esNumero(valor) {
  return typeof valor === 'number' && isFinite(valor);
}

function objetoOCfg(valor) {
  return valor && typeof valor === 'object' ? valor : {};
}

function esNumeroPositivo(valor) {
  return esNumero(valor) && valor > 0;
}

function validarStops(stops, errors) {
  if (!stops || typeof stops !== 'object') {
    errors.push('settings.stops debe ser un objeto con ' + NOMBRES_STOPS.join(', '));
    return;
  }
  NOMBRES_STOPS.forEach((nombre) => {
    if (!esNumeroPositivo(stops[nombre])) {
      errors.push('settings.stops.' + nombre + ' debe ser un número > 0');
    }
  });
}

// `true` si las dos dimensiones sirven para comprobar límites; los errores
// propios quedan registrados con el prefijo de la capa que la declara.
function validarDimensiones(prefijo, base, errors) {
  if (!base || typeof base !== 'object') {
    errors.push(prefijo + 'baseResolution debe ser un objeto {width, height}');
    return false;
  }
  let usable = true;
  ['width', 'height'].forEach((dimension) => {
    if (!esNumeroPositivo(base[dimension])) {
      errors.push(prefijo + 'baseResolution.' + dimension + ' debe ser un número > 0');
      usable = false;
    }
  });
  return usable;
}

// baseResolutionDe(settings, target) → {width, height}
// La resolución en la que están expresadas las coordenadas de ESTE target: la
// de settings con la del target encima, clave a clave. Con D4 cada
// automatización trae la suya, y validar todas contra la de settings
// rechazaría una grabación legítima hecha en un móvil de otra altura.
//
// Helper compartido a propósito: `validate` y `effective` tienen que resolverla
// IGUAL. Dos copias de «cómo se combinan las capas» es la misma clase de
// defecto que el merge por capas de `effective` ya vino a arreglar una vez —
// una se queda atrás en silencio.
function baseResolutionDe(settings, target) {
  return Object.assign(
    {},
    objetoOCfg(objetoOCfg(settings).baseResolution),
    objetoOCfg(objetoOCfg(target).baseResolution)
  );
}

function dimensionesUsables(base) {
  return esNumeroPositivo(base.width) && esNumeroPositivo(base.height);
}

function validarRegion(prefijo, region, base, errors) {
  const bienFormada = Array.isArray(region)
    && region.length === 4
    && region.every((valor) => esNumero(valor) && valor >= 0);
  if (!bienFormada) {
    errors.push(prefijo + 'region debe ser [x, y, w, h] con 4 números ≥ 0');
    return;
  }
  if (!base) return;
  if (region[0] + region[2] > base.width || region[1] + region[3] > base.height) {
    errors.push(prefijo + 'region se sale de baseResolution (' + base.width + 'x' + base.height + ')');
  }
}

function validarFallback(prefijo, fallback, errors) {
  if (!fallback || typeof fallback !== 'object') {
    errors.push(prefijo + 'fallback debe ser un objeto {x, y, enabled}');
    return;
  }
  ['x', 'y'].forEach((eje) => {
    if (!esNumero(fallback[eje])) errors.push(prefijo + 'fallback.' + eje + ' debe ser un número');
  });
  if (typeof fallback.enabled !== 'boolean') {
    errors.push(prefijo + 'fallback.enabled debe ser boolean');
  }
}

// `cooldownMs` y `fallbackAfterMisses` son overrides opcionales del target: no
// estar es válido (se hereda el default de settings), estar mal no lo es.
function validarOverrideOpcional(prefijo, nombre, valor, errors) {
  if (valor === undefined) return;
  if (!esNumeroPositivo(valor)) {
    errors.push(prefijo + nombre + ' debe ser un número > 0 si está presente');
  }
}

// `null` = pulsar el punto del match; ausente es lo mismo. Un punto grabado se
// mide contra la baseResolution del propio target, igual que la region.
function validarTapAt(prefijo, tapAt, base, errors) {
  if (tapAt === undefined || tapAt === null) return;
  if (typeof tapAt !== 'object') {
    errors.push(prefijo + 'tapAt debe ser null o {x, y}');
    return;
  }
  let bienFormado = true;
  ['x', 'y'].forEach((eje) => {
    if (!esNumero(tapAt[eje]) || tapAt[eje] < 0) {
      errors.push(prefijo + 'tapAt.' + eje + ' debe ser un número ≥ 0');
      bienFormado = false;
    }
  });
  if (!bienFormado || !base) return;
  if (tapAt.x > base.width || tapAt.y > base.height) {
    errors.push(prefijo + 'tapAt se sale de baseResolution (' + base.width + 'x' + base.height + ')');
  }
}

// Un paso de la secuencia mide sus coordenadas contra la MISMA baseResolution
// que `tapAt`: la de la entrada, que es la del móvil que la grabó (D4).
function validarPuntoDePaso(prefijo, punto, base, errors) {
  let bienFormado = true;
  ['x', 'y'].forEach((eje) => {
    if (!esNumero(punto[eje]) || punto[eje] < 0) {
      errors.push(prefijo + '.' + eje + ' debe ser un número ≥ 0');
      bienFormado = false;
    }
  });
  if (!bienFormado || !base) return;
  if (punto.x > base.width || punto.y > base.height) {
    errors.push(prefijo + ' se sale de baseResolution (' + base.width + 'x' + base.height + ')');
  }
}

// La tabla de rechazos de una secuencia, sobre el fundido repo⊕device. La otra
// mitad —la capa task, que aquí no se ve— la cubre `effective`.
function validarTapSequence(prefijo, target, base, errors) {
  const secuencia = target.tapSequence;
  if (secuencia === undefined) return;
  // La exclusión, en la capa que `validate` SÍ ve. `!== undefined` y no el
  // valor: `tapAt: null` declara «pulsa el punto del match», que es un primer
  // paso, no una ausencia.
  if (target.tapAt !== undefined) {
    errors.push(prefijo + 'tapAt y tapSequence son excluyentes: una entrada declara '
      + 'UN punto o una secuencia, no las dos');
  }
  if (!Array.isArray(secuencia)) {
    errors.push(prefijo + 'tapSequence debe ser una lista de pasos');
    return;
  }
  erroresDeLosPasos(prefijo, secuencia, base, errors);
}

// Los límites de una secuencia YA sabida lista: cuántos pasos y cómo es cada
// uno. Vive aparte de `validarTapSequence` porque la capa task no pasa por
// `validate` —`main.js` le da el fundido repo⊕device— y sin esto una
// `tapSequence` escrita a mano dentro de una task embebida se saltaba la tabla
// entera: 50 pasos, un `waitMs` de una hora o un `null` en mitad de la lista
// entraban sin que nada los mirase. Es el mismo agujero que `fallback.enabled`
// un escalón más abajo, y lo dejó anotado el job que no podía cerrarlo desde su
// lado.
function erroresDeLosPasos(prefijo, secuencia, base, errors) {
  if (secuencia.length < PASOS_MIN || secuencia.length > PASOS_MAX) {
    errors.push(prefijo + 'tapSequence debe tener entre ' + PASOS_MIN + ' y ' + PASOS_MAX
      + ' pasos (tiene ' + secuencia.length + '): con uno solo eso es un tapAt, '
      + 'y una secuencia larga a ciegas es un dedo fantasma');
  }
  secuencia.forEach((paso, indice) => {
    const suyo = prefijo + 'tapSequence[' + indice + ']';
    if (paso === null) {
      // Solo el PRIMERO: los siguientes son ciegos por definición y no tienen
      // match al que anclarse, así que un null ahí no significa nada.
      if (indice !== 0) {
        errors.push(suyo + ' no puede ser null: solo el primer paso puede pulsar '
          + 'el punto del match, los siguientes son ciegos');
      }
      return;
    }
    if (!paso || typeof paso !== 'object') {
      errors.push(suyo + ' debe ser {x, y, waitMs?}' + (indice === 0 ? ' o null' : ''));
      return;
    }
    validarPuntoDePaso(suyo, paso, base, errors);
    if (paso.waitMs !== undefined
        && (!esNumero(paso.waitMs) || paso.waitMs < ESPERA_PASO_MIN || paso.waitMs > ESPERA_PASO_MAX)) {
      errors.push(suyo + '.waitMs debe ser un número entre ' + ESPERA_PASO_MIN
        + ' y ' + ESPERA_PASO_MAX + ' si está presente');
    }
  });
}


// `fallback` es un campo de la capa REPO: obligatorio allí y PROHIBIDO en la
// capa device. La asimetría es el contrato entero, y las dos mitades sostienen
// salvaguardas distintas:
//
// - Prohibirlo en device devuelve a «por construcción» la salvaguarda mayor del
//   spec. `merge` funde la capa device DENTRO de la capa target, así que para
//   `effective` un registro device ya ES el target: sin esta prohibición, una
//   grabación del móvil encendería el tap a ciegas por coordenadas sin tocar
//   `targets.js` ni pasar por la calibración, y la salvaguarda pasaría a
//   sostenerse por que nadie escriba eso a mano.
// - Exigirlo en repo evita el aflojamiento contrario: un `falback:` mal escrito
//   en `targets.js` pasando en silencio como «deshabilitado» dejaría sin
//   fallback a una automatización ya calibrada.
//
// Se prohíbe el campo entero, no solo `enabled`: admitir el objeto con
// `enabled: false` dejaría la puerta a medio cerrar.
function validarFallbackPorCapa(prefijo, id, target, repoTargets, errors) {
  const esDeRepo = repoTargets === undefined
    || targetStore.sourceOf(id, repoTargets) === 'repo';
  if (esDeRepo) {
    validarFallback(prefijo, target.fallback, errors);
    return;
  }
  if (target.fallback !== undefined) {
    errors.push(prefijo + 'fallback es un campo de la capa repo y no puede declararse '
      + 'en la capa device: habilitar el tap por coordenadas exige haberlas calibrado');
  }
}

function validarTarget(id, target, settings, repoTargets, errors) {
  const prefijo = "target '" + id + "': ";
  if (!target || typeof target !== 'object') {
    errors.push(prefijo + 'debe ser un objeto');
    return;
  }
  if (typeof target.template !== 'string' || !SUFIJO_TEMPLATE.test(target.template)) {
    errors.push(prefijo + "template debe ser una ruta terminada en '@<W>x<H>.png'");
  }
  if (!esNumero(target.threshold) || target.threshold <= 0 || target.threshold > 1) {
    errors.push(prefijo + 'threshold debe ser un número en (0, 1]');
  }
  if (target.mode !== undefined && MODOS_STORE.indexOf(target.mode) === -1) {
    errors.push(prefijo + "mode debe ser 'off', 'detect' o 'act' si está presente");
  }
  // Si el target declara su propia baseResolution, la declara ENTERA: media
  // resolución dejaría que la de settings tapase el hueco y la grabación se
  // validaría contra una resolución que no es la del móvil en el que se hizo.
  if (target.baseResolution !== undefined) {
    validarDimensiones(prefijo, target.baseResolution, errors);
  }
  const base = baseResolutionDe(settings, target);
  const contra = dimensionesUsables(base) ? base : null;
  validarRegion(prefijo, target.region, contra, errors);
  validarTapAt(prefijo, target.tapAt, contra, errors);
  validarTapSequence(prefijo, target, contra, errors);
  validarFallbackPorCapa(prefijo, id, target, repoTargets, errors);
  validarOverrideOpcional(prefijo, 'cooldownMs', target.cooldownMs, errors);
  validarOverrideOpcional(prefijo, 'fallbackAfterMisses', target.fallbackAfterMisses, errors);
}

// validate(settings, targets, repoTargets?)
//   → {ok: true} | {ok: false, errors: string[], byId: {<id>: string[]}}
//
// Acumula TODOS los errores: al arrancar interesa la lista entera, no el
// primero. `errors` es la lista plana de siempre; `byId` es la misma cosecha
// agrupada por target, que es lo que permite poner UNA entrada en cuarentena en
// vez de no arrancar. Los errores de `settings` no se le cuelgan a ningún id:
// un fallo suyo no es una entrada descartable, y culpar a un target sería
// culpar al inocente.
//
// `repoTargets` es el registro de la capa repo (`src/config/targets.js`).
// Ausente ⇒ todo es repo, que es el comportamiento de antes de este spec y el
// que mantiene en pie la llamada de dos argumentos del composition root.
function validate(settings, targets, repoTargets) {
  const errors = [];
  const byId = {};
  if (!settings || typeof settings !== 'object') {
    errors.push('settings debe ser un objeto');
  } else {
    validarStops(settings.stops, errors);
    validarDimensiones('settings.', settings.baseResolution, errors);
    if (typeof settings.dryRun !== 'boolean') errors.push('settings.dryRun debe ser boolean');
  }
  if (!targets || typeof targets !== 'object') {
    errors.push('targets debe ser un objeto indexado por target-id');
  } else {
    Object.keys(targets).forEach((id) => {
      const propios = [];
      validarTarget(id, targets[id], settings, repoTargets, propios);
      if (propios.length > 0) byId[id] = propios;
      propios.forEach((error) => errors.push(error));
    });
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors, byId: byId };
}

// --- effective ------------------------------------------------------------

// Objetos anidados: no se copian con el merge llano de cada capa, se resuelven
// aparte para que `cfg` nunca comparta referencia con `settings` ni con el
// target (una mutación del runner no debe reescribir los defaults del proceso).
const CLAVES_ANIDADAS = ['stops', 'fallback', 'fallbackVerify', 'tapDurationMs', 'baseResolution'];
const VERIFY_VALIDOS = ['target-gone', 'none'];

// Copia llana de `origen` saltándose las claves de `excluir`.
function copiarLlano(origen, excluir) {
  const copia = {};
  if (!origen || typeof origen !== 'object') return copia;
  Object.keys(origen).forEach((clave) => {
    if (excluir.indexOf(clave) === -1) copia[clave] = origen[clave];
  });
  return copia;
}

// --- la secuencia, en la forma que consume la máquina ----------------------

// `tapAt` y `tapSequence` son dos formas de declarar lo mismo —qué se pulsa y
// en qué orden—, y la máquina no debe tener dos caminos para eso: aquí se
// funden en UNA lista de pasos, que es lo único que ella lee. Un `tapAt` es,
// por definición, una secuencia de un paso.
//
// Cada paso lleva su punto (`null` = el punto del match, igual que `tapAt:
// null`) y su `waitMs`, que es lo que se espera ANTES de dar ese paso —la
// fuente es `docs/flywheel-legacy/DATA.md` §Schema, no este comentario—. Ausente,
// vale el `cooldownMs` YA RESUELTO de la entrada: se lee de `cfg` y no de la
// capa target para que un override de settings o de la task no se quede fuera.
//
// El paso se construye entero, campo a campo: copiar el objeto declarado
// dejaría `cfg` compartiendo referencia con el registro del store, que es la
// misma razón por la que `region` lleva su `.slice()`.
function pasoNormalizado(paso, esperaPorDefecto) {
  if (paso === null || paso === undefined) {
    return { point: null, waitMs: esperaPorDefecto };
  }
  const declarado = objetoOCfg(paso);
  return {
    point: { x: declarado.x, y: declarado.y },
    waitMs: declarado.waitMs === undefined ? esperaPorDefecto : declarado.waitMs,
  };
}

function normalizarTapSteps(cfg) {
  if (Array.isArray(cfg.tapSequence)) {
    return cfg.tapSequence.map((paso) => pasoNormalizado(paso, cfg.cooldownMs));
  }
  return [pasoNormalizado(cfg.tapAt, cfg.cooldownMs)];
}

// De qué capa sale un campo, mirándolas en el orden en que el merge las apila:
// la última que lo declara es la que gana, y por eso es la que hay que nombrar
// en el error.
function capaQueDeclara(nombre, ajustes, objetivo, tarea) {
  if (tarea[nombre] !== undefined) return 'task';
  if (objetivo[nombre] !== undefined) return 'target';
  if (ajustes[nombre] !== undefined) return 'settings';
  return null;
}

// effective(settings, target, task) → cfg
// Merge plano por capas settings ⊕ target ⊕ task; lanza un Error con la lista
// de errores (también en `error.errors`) si alguna invariante de valor falla.
// El id del target entra por `target.id`: el contrato exige comprobar
// `task.targetId === id` y `targets.js` está indexado por él, así que el
// composition root pasa `Object.assign({id: id}, targets[id])`.
function effective(settings, target, task) {
  const ajustes = objetoOCfg(settings);
  const objetivo = objetoOCfg(target);
  const tarea = objetoOCfg(task);

  const cfg = {};
  Object.assign(cfg, copiarLlano(ajustes, CLAVES_ANIDADAS));
  Object.assign(cfg, copiarLlano(objetivo, ['id'].concat(CLAVES_ANIDADAS)));
  Object.assign(cfg, copiarLlano(tarea, ['targetId'].concat(CLAVES_ANIDADAS)));

  // Las claves anidadas se mezclan por las MISMAS tres capas que las llanas.
  // Copiarlas de una sola capa (como hacia `fallback`, solo del target) tira
  // en silencio un override de otra: el que lo escribe ve su valor en el
  // fichero y otro distinto en ejecucion, sin ningun error que lo delate.
  CLAVES_ANIDADAS.forEach((clave) => {
    cfg[clave] = Object.assign({}, objetoOCfg(ajustes[clave]), objetoOCfg(objetivo[clave]), objetoOCfg(tarea[clave]));
  });
  // Excepcion deliberada: `fallback.enabled` NO se mezcla, solo puede venir del
  // target. Es la salvaguarda mayor del spec — habilitar el tap a ciegas por
  // coordenadas exige haberlas calibrado en el dispositivo, y las coordenadas
  // viven en el target. Si el merge lo dejara pasar, una task generada
  // (`add-tap-task`, Job 6) o grabada en el movil (`overlay-config-mode`)
  // podria encender el fallback sin tocar `targets.js` ni pasar por la
  // calibracion. Se rechaza en vez de ignorarse: ignorarlo en silencio es el
  // mismo defecto que este merge vino a arreglar.
  // `=== true` y no el valor a secas: `cfg.fallback.enabled` es la puerta que
  // el runner consulta antes de un tap a ciegas, y tiene que ser un booleano de
  // verdad. Una entrada grabada no lleva `fallback` y dejaria `undefined` ahi —
  // falsy hoy, pero indistinguible de «nadie lo ha decidido»; y un `enabled`
  // mal escrito (`'si'`) se colaria como encendido, dejando a `validate` como
  // lo unico entre una config mal puesta y un tap real.
  cfg.fallback.enabled = objetoOCfg(objetivo.fallback).enabled === true;

  // La misma resolucion que mide `validate`, resuelta por la MISMA funcion. La
  // capa task entra encima por coherencia con el resto de claves anidadas.
  cfg.baseResolution = Object.assign(
    baseResolutionDe(ajustes, objetivo),
    objetoOCfg(tarea.baseResolution)
  );

  // `mode` ausente vale 'act', que es como se comportaban las automatizaciones
  // antes de que existiera el campo. Se compara con `undefined` y no por
  // falsy: 'off' es un valor, no la ausencia de uno, y resolverlo a 'act'
  // encenderia algo que el owner apago a mano en el panel.
  if (objetivo.mode === undefined) cfg.mode = MODO_POR_DEFECTO_STORE;

  // El texto de la fila 2 del panel. Una entrada grabada no lo trae, y el
  // default vive en settings bajo OTRO nombre, asi que no lo puede heredar el
  // merge llano.
  if (cfg.actionName === undefined) cfg.actionName = ajustes.defaultActionName;

  if (Array.isArray(cfg.region)) cfg.region = cfg.region.slice();
  // Misma razón que `region`: el merge es LLANO, así que una lista se copia por
  // referencia y `cfg` acabaría compartiendo con el registro del store tanto la
  // lista como cada uno de sus pasos.
  if (Array.isArray(cfg.tapSequence)) {
    cfg.tapSequence = cfg.tapSequence.map((paso) => (
      paso === null || paso === undefined ? null : Object.assign({}, paso)
    ));
  }
  cfg.tapSteps = normalizarTapSteps(cfg);
  cfg.targetId = objetivo.id;

  const errors = [];
  ['settings', 'task'].forEach((capa) => {
    const declarada = capa === 'settings' ? objetoOCfg(ajustes.fallback) : objetoOCfg(tarea.fallback);
    if (declarada.enabled !== undefined) {
      errors.push('fallback.enabled solo puede declararse en el target (lo declara la capa '
        + capa + '): habilitar el tap por coordenadas exige haberlas calibrado en el dispositivo');
    }
  });
  // La mitad de la exclusión que `validate` NO puede hacer: `main.js` le pasa el
  // fundido repo⊕device y la capa task no entra ahí, así que un `tapSequence`
  // embebido en una task se colaría entero junto al `tapAt` del target. Es el
  // mismo agujero que el repo ya pagó con `fallback.enabled`, y por eso la
  // comprobación va donde sí se ven las tres capas.
  //
  // Se mira `!== undefined` y no el valor: `tapAt: null` es una declaración con
  // significado propio (pulsar el punto del match), no una ausencia. Admitirlo
  // junto a una secuencia dejaría la puerta a medio cerrar, igual que admitir
  // `fallback` con `enabled: false`.
  const capaTapAt = capaQueDeclara('tapAt', ajustes, objetivo, tarea);
  const capaSecuencia = capaQueDeclara('tapSequence', ajustes, objetivo, tarea);
  if (capaTapAt !== null && capaSecuencia !== null) {
    errors.push('tapAt (capa ' + capaTapAt + ') y tapSequence (capa ' + capaSecuencia
      + ') son excluyentes: una entrada declara UN punto o una secuencia, no las dos');
  }
  // Precondición de la normalización, no la tabla de rechazos de `validate`: si
  // `tapSequence` está declarada pero no es una lista, `normalizarTapSteps` cae
  // por la rama de `tapAt` y devolvería UN paso al punto del match sin que nada
  // lo delate. Un tap que nadie declaró es justo lo que este repo evita.
  if (capaSecuencia !== null && !Array.isArray(cfg.tapSequence)) {
    errors.push('tapSequence (capa ' + capaSecuencia + ') debe ser una lista de pasos');
  } else if (capaSecuencia !== null) {
    // La MISMA tabla que aplica `validate`, no una copia: si la secuencia llega
    // por la capa task, este es el único sitio que la ve. Sin esto, la
    // exclusión estaba cerrada en las tres capas y los límites solo en dos.
    erroresDeLosPasos('tapSequence (capa ' + capaSecuencia + ')', cfg.tapSequence,
      cfg.baseResolution, errors);
  }
  if (objetivo.id === undefined) {
    errors.push('target.id ausente: effective() lo necesita para comprobar task.targetId');
  } else if (tarea.targetId !== objetivo.id) {
    errors.push("task.targetId '" + tarea.targetId + "' no coincide con el id del target '" + objetivo.id + "'");
  }
  if (VERIFY_VALIDOS.indexOf(cfg.verify) === -1) {
    errors.push("task.verify debe ser 'target-gone' o 'none', no '" + cfg.verify + "'");
  }
  const desdeMiss = cfg.fallbackAfterMisses;
  const stopMisses = cfg.stops.maxConsecutiveMisses;
  if (!esNumero(desdeMiss) || !esNumero(stopMisses) || desdeMiss >= stopMisses) {
    errors.push('fallbackAfterMisses (' + desdeMiss + ') debe ser un número menor que '
      + 'stops.maxConsecutiveMisses (' + stopMisses + '): el fallback nunca debe llegar después del stop');
  }
  if (errors.length > 0) {
    const error = new Error('configuración efectiva inválida:\n- ' + errors.join('\n- '));
    error.errors = errors;
    throw error;
  }
  return cfg;
}

module.exports = { validate: validate, effective: effective };
