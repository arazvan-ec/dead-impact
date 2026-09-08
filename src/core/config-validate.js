'use strict';

// Validación de configuración: JS puro, sin globals de AutoJS6 y sin requires
// fuera de este directorio.
//
// `validate` comprueba **formas estáticas** sobre `settings` + el registro
// entero de `targets`: es la red que se pasa una vez al arrancar. `effective`
// (capa siguiente) mezcla settings ⊕ target ⊕ task y comprueba las invariantes
// que dependen de los valores ya resueltos.

const SUFIJO_TEMPLATE = /@[0-9]+x[0-9]+\.png$/;
const NOMBRES_STOPS = ['maxRuntimeMs', 'maxTaps', 'maxConsecutiveMisses'];

function esNumero(valor) {
  return typeof valor === 'number' && isFinite(valor);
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

// Devuelve la baseResolution si es usable para comprobar límites de region, o
// null si ya está mal (en cuyo caso el error propio ya se ha registrado).
function validarBaseResolution(base, errors) {
  if (!base || typeof base !== 'object') {
    errors.push('settings.baseResolution debe ser un objeto {width, height}');
    return null;
  }
  let usable = true;
  ['width', 'height'].forEach((dimension) => {
    if (!esNumeroPositivo(base[dimension])) {
      errors.push('settings.baseResolution.' + dimension + ' debe ser un número > 0');
      usable = false;
    }
  });
  return usable ? base : null;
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

function validarTarget(id, target, base, errors) {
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
  validarRegion(prefijo, target.region, base, errors);
  validarFallback(prefijo, target.fallback, errors);
  validarOverrideOpcional(prefijo, 'cooldownMs', target.cooldownMs, errors);
  validarOverrideOpcional(prefijo, 'fallbackAfterMisses', target.fallbackAfterMisses, errors);
}

// validate(settings, targets) → {ok: true} | {ok: false, errors: string[]}
// Acumula TODOS los errores: al arrancar interesa la lista entera, no el primero.
function validate(settings, targets) {
  const errors = [];
  let base = null;
  if (!settings || typeof settings !== 'object') {
    errors.push('settings debe ser un objeto');
  } else {
    validarStops(settings.stops, errors);
    base = validarBaseResolution(settings.baseResolution, errors);
    if (typeof settings.dryRun !== 'boolean') errors.push('settings.dryRun debe ser boolean');
  }
  if (!targets || typeof targets !== 'object') {
    errors.push('targets debe ser un objeto indexado por target-id');
  } else {
    Object.keys(targets).forEach((id) => validarTarget(id, targets[id], base, errors));
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors };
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

function objetoO(valor) {
  return valor && typeof valor === 'object' ? valor : {};
}

// effective(settings, target, task) → cfg
// Merge plano por capas settings ⊕ target ⊕ task; lanza un Error con la lista
// de errores (también en `error.errors`) si alguna invariante de valor falla.
// El id del target entra por `target.id`: el contrato exige comprobar
// `task.targetId === id` y `targets.js` está indexado por él, así que el
// composition root pasa `Object.assign({id: id}, targets[id])`.
function effective(settings, target, task) {
  const ajustes = objetoO(settings);
  const objetivo = objetoO(target);
  const tarea = objetoO(task);

  const cfg = {};
  Object.assign(cfg, copiarLlano(ajustes, CLAVES_ANIDADAS));
  Object.assign(cfg, copiarLlano(objetivo, ['id'].concat(CLAVES_ANIDADAS)));
  Object.assign(cfg, copiarLlano(tarea, ['targetId'].concat(CLAVES_ANIDADAS)));

  // Las claves anidadas se mezclan por las MISMAS tres capas que las llanas.
  // Copiarlas de una sola capa (como hacia `fallback`, solo del target) tira
  // en silencio un override de otra: el que lo escribe ve su valor en el
  // fichero y otro distinto en ejecucion, sin ningun error que lo delate.
  CLAVES_ANIDADAS.forEach((clave) => {
    cfg[clave] = Object.assign({}, objetoO(ajustes[clave]), objetoO(objetivo[clave]), objetoO(tarea[clave]));
  });
  // Excepcion deliberada: `fallback.enabled` NO se mezcla, solo puede venir del
  // target. Es la salvaguarda mayor del spec — habilitar el tap a ciegas por
  // coordenadas exige haberlas calibrado en el dispositivo, y las coordenadas
  // viven en el target. Si el merge lo dejara pasar, una task generada
  // (`add-tap-task`, Job 6) o grabada en el movil (`overlay-config-mode`)
  // podria encender el fallback sin tocar `targets.js` ni pasar por la
  // calibracion. Se rechaza en vez de ignorarse: ignorarlo en silencio es el
  // mismo defecto que este merge vino a arreglar.
  cfg.fallback.enabled = objetoO(objetivo.fallback).enabled;
  if (Array.isArray(cfg.region)) cfg.region = cfg.region.slice();
  cfg.targetId = objetivo.id;

  const errors = [];
  ['settings', 'task'].forEach((capa) => {
    const declarada = capa === 'settings' ? objetoO(ajustes.fallback) : objetoO(tarea.fallback);
    if (declarada.enabled !== undefined) {
      errors.push('fallback.enabled solo puede declararse en el target (lo declara la capa '
        + capa + '): habilitar el tap por coordenadas exige haberlas calibrado en el dispositivo');
    }
  });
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
