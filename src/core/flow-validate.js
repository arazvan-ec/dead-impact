'use strict';

// Validación de un flujo (`docs/plans/campamento-flows.md` §Forma de los
// datos): JS puro, sin fs y sin requires. Recibe el flujo y los ids de target
// conocidos; el que carga los ficheros es quien los lee.
//
// Un flujo malo en el móvil pulsa a ciegas, así que esta es la red: rechaza todo
// lo que dejaría a la máquina con un destino que no existe, un nodo al que nunca
// llega, o un reconocedor que apunta a una plantilla que nadie registró.
//
// Devuelve el mismo formato que `config-validate`: `{ok: true}` o
// `{ok: false, errors: [string]}`.

const FLUJO_KINDS_RECOGNIZE = ['always', 'template', 'text', 'features'];
const FLUJO_KINDS_ACTION = ['none', 'tap', 'sequence', 'swipe', 'walk', 'back'];

function flujoEsNumero(valor) {
  return typeof valor === 'number' && isFinite(valor);
}

function flujoEsPositivo(valor) {
  return flujoEsNumero(valor) && valor > 0;
}

function flujoEsObjeto(valor) {
  return !!valor && typeof valor === 'object' && !Array.isArray(valor);
}

function flujoEsPunto(valor) {
  return flujoEsObjeto(valor) && flujoEsNumero(valor.x) && flujoEsNumero(valor.y);
}

function flujoTieneTarget(conocidos, id) {
  if (conocidos instanceof Set) return conocidos.has(id);
  return Array.isArray(conocidos) && conocidos.indexOf(id) !== -1;
}

function flujoValidarRecognize(prefijo, recognize, conocidos, errors) {
  if (!flujoEsObjeto(recognize) || FLUJO_KINDS_RECOGNIZE.indexOf(recognize.kind) === -1) {
    errors.push(prefijo + 'recognize.kind debe ser uno de ' + FLUJO_KINDS_RECOGNIZE.join(', '));
    return;
  }
  if (recognize.kind === 'template' || recognize.kind === 'features') {
    if (typeof recognize.target !== 'string' || !flujoTieneTarget(conocidos, recognize.target)) {
      errors.push(prefijo + 'recognize.target "' + recognize.target + '" no es un target conocido');
    }
  }
  if (recognize.kind === 'text') {
    if (typeof recognize.text !== 'string' || recognize.text === '') {
      errors.push(prefijo + 'recognize.text debe ser un texto no vacío');
    }
    if (!Array.isArray(recognize.region) || recognize.region.length !== 4
      || !recognize.region.every(flujoEsNumero)) {
      errors.push(prefijo + 'recognize.region debe ser [x, y, w, h]');
    }
  }
}

function flujoValidarAction(prefijo, node, errors) {
  const action = node.action;
  if (!flujoEsObjeto(action) || FLUJO_KINDS_ACTION.indexOf(action.kind) === -1) {
    errors.push(prefijo + 'action.kind debe ser uno de ' + FLUJO_KINDS_ACTION.join(', '));
    return;
  }
  if (action.kind === 'tap') {
    if (action.at === 'match') {
      // Sin frame no hay match que pulsar: un tap a «ningún sitio» es ciego.
      if (flujoEsObjeto(node.recognize) && node.recognize.kind === 'always') {
        errors.push(prefijo + 'action tap at "match" no vale con recognize always (no hay match)');
      }
    } else if (!flujoEsPunto(action.at)) {
      errors.push(prefijo + 'action.at debe ser "match" o {x, y}');
    }
  }
  if (action.kind === 'sequence') {
    const ok = Array.isArray(action.steps) && action.steps.length > 0
      && action.steps.every((paso) => flujoEsPunto(paso) && flujoEsNumero(paso.waitMs) && paso.waitMs >= 0);
    if (!ok) errors.push(prefijo + 'action.steps debe ser una lista no vacía de {x, y, waitMs >= 0}');
  }
  if (action.kind === 'swipe') {
    if (!flujoEsPunto(action.from) || !flujoEsPunto(action.to) || !flujoEsPositivo(action.ms)) {
      errors.push(prefijo + 'action swipe necesita from {x, y}, to {x, y} y ms > 0');
    }
  }
  if (action.kind === 'walk') {
    const dir = action.dir;
    if (!flujoEsObjeto(dir) || !flujoEsNumero(dir.dx) || !flujoEsNumero(dir.dy)
      || (dir.dx === 0 && dir.dy === 0) || !flujoEsPositivo(action.ms)) {
      errors.push(prefijo + 'action walk necesita dir {dx, dy} no nulo y ms > 0');
    }
  }
}

function flujoValidarNodo(id, node, flow, conocidos, errors) {
  const prefijo = 'flow.nodes.' + id + ': ';
  if (!flujoEsObjeto(node)) {
    errors.push(prefijo + 'debe ser un objeto');
    return;
  }
  flujoValidarRecognize(prefijo, node.recognize, conocidos, errors);
  flujoValidarAction(prefijo, node, errors);

  const nodes = flow.nodes;
  const existe = (destino) => typeof destino === 'string' && Object.prototype.hasOwnProperty.call(nodes, destino);
  let tieneNext = false;
  if (!Array.isArray(node.next)) {
    errors.push(prefijo + 'next debe ser una lista de ids (vacía para un nodo terminal)');
  } else {
    tieneNext = node.next.length > 0;
    node.next.forEach((destino) => {
      if (!existe(destino)) errors.push(prefijo + 'next apunta a "' + destino + '", que no existe');
    });
  }

  // Un nodo terminal no espera a nadie. El start sí espera a reconocerse, así
  // que necesita su timeout aunque sea terminal.
  if (tieneNext || id === flow.start) {
    if (!flujoEsPositivo(node.timeoutMs)) errors.push(prefijo + 'timeoutMs debe ser un número > 0');
  }
  if (tieneNext || node.onTimeout !== undefined) {
    if (node.onTimeout !== 'abort' && !existe(node.onTimeout)) {
      errors.push(prefijo + 'onTimeout debe ser "abort" o un nodo que exista (vale ' + node.onTimeout + ')');
    }
  }
}

function flujoAlcanzables(flow) {
  const vistos = {};
  const pendientes = [flow.start];
  while (pendientes.length > 0) {
    const id = pendientes.pop();
    const node = flow.nodes[id];
    if (vistos[id] || !flujoEsObjeto(node)) continue;
    vistos[id] = true;
    (Array.isArray(node.next) ? node.next : []).forEach((destino) => pendientes.push(destino));
    if (typeof node.onTimeout === 'string' && node.onTimeout !== 'abort') pendientes.push(node.onTimeout);
  }
  return vistos;
}

// validate(flow, knownTargetIds) → {ok: true} | {ok: false, errors: [string]}
// `knownTargetIds`: Set o array con los ids de `targets` (repo ⊕ grabados).
function flujoValidate(flow, knownTargetIds) {
  const errors = [];
  if (!flujoEsObjeto(flow)) return { ok: false, errors: ['flow debe ser un objeto'] };

  if (typeof flow.id !== 'string' || flow.id === '') errors.push('flow.id debe ser un texto no vacío');
  if (typeof flow.title !== 'string' || flow.title === '') errors.push('flow.title debe ser un texto no vacío');

  const limits = flow.limits;
  if (!flujoEsObjeto(limits)) {
    errors.push('flow.limits debe ser un objeto con maxRuntimeMs y maxSteps');
  } else {
    ['maxRuntimeMs', 'maxSteps'].forEach((nombre) => {
      if (!flujoEsPositivo(limits[nombre])) errors.push('flow.limits.' + nombre + ' debe ser un número > 0');
    });
  }

  if (!flujoEsObjeto(flow.nodes) || Object.keys(flow.nodes).length === 0) {
    errors.push('flow.nodes debe ser un objeto con al menos un nodo');
    return { ok: false, errors: errors };
  }
  if (typeof flow.start !== 'string' || !Object.prototype.hasOwnProperty.call(flow.nodes, flow.start)) {
    errors.push('flow.start "' + flow.start + '" no es un nodo que exista');
  }

  Object.keys(flow.nodes).forEach((id) => {
    flujoValidarNodo(id, flow.nodes[id], flow, knownTargetIds, errors);
  });

  // Un nodo de rescate se entra por timeout, sin reconocerse: no hay match que
  // pulsar, y la máquina lanzaría en mitad del rescate.
  Object.keys(flow.nodes).forEach((id) => {
    const rescate = flujoEsObjeto(flow.nodes[id]) ? flow.nodes[id].onTimeout : undefined;
    const destino = typeof rescate === 'string' ? flow.nodes[rescate] : undefined;
    if (flujoEsObjeto(destino) && flujoEsObjeto(destino.action)
      && destino.action.kind === 'tap' && destino.action.at === 'match') {
      errors.push('flow.nodes.' + rescate + ': tap at "match" no vale en un nodo de onTimeout (' + id + ')');
    }
  });

  // Sin start válido no hay punto de partida desde el que medir alcance.
  if (errors.every((e) => e.indexOf('flow.start') !== 0)) {
    const vistos = flujoAlcanzables(flow);
    Object.keys(flow.nodes).forEach((id) => {
      if (!vistos[id]) errors.push('flow.nodes.' + id + ': inalcanzable desde start "' + flow.start + '"');
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors };
}

module.exports = { validate: flujoValidate };
