'use strict';

// Máquina de la tarea: reducer PURO y dueño de la política. Decide a partir de
// `cfg` si un frame es hit, si toca el fallback y si el verify salió bien; el
// runner solo ejecuta las acciones que ella devuelve y no sabe nada de umbrales.
//
// Las reglas 1-5 y su orden de evaluación están en
// `.claude/flywheel/specs/close-loot-bag.plan.md` §Reglas de la máquina.
//
// `cfg` viaja dentro del state: el contrato fija `step(state, event, now)` sin
// cuarto argumento, y sin ver la configuracion la maquina no puede ser dueña de
// la politica. `step` solo lee `state.cfg`, nunca lo escribe, asi que el state
// sigue siendo congelable (regla de pureza, B5).

// Copia superficial del state con los campos indicados sobrescritos: `step`
// jamas muta su entrada.
function conCambios(state, cambios) {
  const salida = {};
  Object.keys(state).forEach((clave) => {
    salida[clave] = state[clave];
  });
  Object.keys(cambios).forEach((clave) => {
    salida[clave] = cambios[clave];
  });
  return salida;
}

function init(cfg, now) {
  return {
    cfg: cfg,
    phase: 'SCAN',
    taps: 0,
    misses: 0,
    startedAt: now,
    noise: [],
    pendingSource: null,
    lastVerify: null,
    stop: null,
  };
}

// Regla 1: los stops se evaluan en TODO evento y en este orden. Devuelve el
// `reason` del primero que aplica, o null.
function razonDeStop(state, now) {
  const stops = state.cfg.stops;
  if (now - state.startedAt >= stops.maxRuntimeMs) return 'maxRuntimeMs';
  if (state.misses >= stops.maxConsecutiveMisses) return 'maxConsecutiveMisses';
  if (state.taps >= stops.maxTaps) return 'maxTaps';
  return null;
}

function detener(state, reason) {
  return {
    state: conCambios(state, { phase: 'DONE', stop: { reason: reason } }),
    actions: [{ type: 'STOP', reason: reason }],
  };
}

function step(state, event, now) {
  // Regla 1: DONE absorbe eventos sin acciones.
  if (state.phase === 'DONE') return { state: state, actions: [] };

  const reason = razonDeStop(state, now);
  if (reason !== null) return detener(state, reason);

  const dormir = { type: 'SLEEP', ms: state.cfg.scanIntervalMs };

  // Regla 2: TICK = frame perdido, sin observacion. Solo duerme; `misses` y
  // `noise` quedan intactos y COOLDOWN sigue esperando su frame de verify.
  if (event.type === 'TICK') return { state: state, actions: [dormir] };

  return { state: state, actions: [dormir] };
}

module.exports = { init: init, step: step };
