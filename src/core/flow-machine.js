'use strict';

// Máquina de flujos: reducer PURO `step(state, event, now)` → `{state, effects}`,
// con la misma disciplina que `task-machine.js`: no muta su entrada y el flujo
// viaja dentro del state (el contrato no admite un cuarto argumento).
//
// La máquina NO captura ni compara imágenes. Quien la ejecuta pregunta
// `candidates(state)` (qué ids reconocer ahora), reconoce, y entrega el
// resultado en `FRAME {hits: {<nodeId>: match | null}}`. Se eligió un helper
// puro y no un efecto RECOGNIZE: el runner lo consulta ANTES de capturar (si
// todos los candidatos son `always` ni siquiera captura), y un efecto solo
// diría lo mismo un step más tarde.
//
// Eventos: FRAME {hits}, TICK (frame perdido: sin hits), KILL.
// Efectos: NODE {id}, TAP {at: 'match', match} | TAP {at: {x, y}},
//          SWIPE {from, to, ms}, WALK {dir, ms}, BACK, SLEEP {ms},
//          STOP {reason}.
// `walks {steps}` es una ruta ya resuelta: un WALK por paso, en orden. La
// acción `route {route}` del fichero NO llega aquí: `main.js` la sustituye por
// `walks` al cargar, y si llegara se rechaza.
// Motivos de parada: done, abort, killed, maxSteps, maxRuntimeMs.
//
// Un nodo se «entra» cuando su recognizer acierta: emite NODE, su acción, y
// pasa a esperar a que algún candidato de su `next` se reconozca (el primero en
// el orden de `next` gana). Un nodo sin `next` para el flujo con STOP('done')
// tras su acción.

function flujoCambios(state, cambios) {
  const salida = {};
  Object.keys(state).forEach((clave) => {
    salida[clave] = state[clave];
  });
  Object.keys(cambios).forEach((clave) => {
    salida[clave] = cambios[clave];
  });
  return salida;
}

function flujoDetener(state, reason, previos) {
  return {
    state: flujoCambios(state, { phase: 'DONE', pending: [], stop: { reason: reason } }),
    effects: previos.concat([{ type: 'STOP', reason: reason }]),
  };
}

// Traduce la acción de un nodo a efectos. `walk` es una acción más: la máquina
// nunca calcula coordenadas de joystick, eso es del runner.
function flujoEfectosDeAccion(id, action, match) {
  if (action.kind === 'none') return [];
  if (action.kind === 'back') return [{ type: 'BACK' }];
  if (action.kind === 'swipe') return [{ type: 'SWIPE', from: action.from, to: action.to, ms: action.ms }];
  if (action.kind === 'walk') return [{ type: 'WALK', dir: action.dir, ms: action.ms }];
  if (action.kind === 'walks') return action.steps.map((paso) => ({ type: 'WALK', dir: paso.dir, ms: paso.ms }));
  if (action.kind === 'route') {
    // Fail-closed, como el tap sin match: una ruta sin resolver no camina nada
    // y el flujo seguiría como si hubiera llegado.
    throw new Error('flow-machine: el nodo "' + id + '" tiene la ruta "' + action.route + '" sin resolver');
  }
  if (action.kind === 'sequence') {
    // `waitMs` es lo que se espera ANTES de cada paso, como en `tapSteps`.
    const efectos = [];
    action.steps.forEach((paso) => {
      if (paso.waitMs > 0) efectos.push({ type: 'SLEEP', ms: paso.waitMs });
      efectos.push({ type: 'TAP', at: { x: paso.x, y: paso.y } });
    });
    return efectos;
  }
  if (action.kind === 'tap') {
    if (action.at !== 'match') return [{ type: 'TAP', at: { x: action.at.x, y: action.at.y } }];
    // Fail-closed, como `anclaDePaso`: un tap a «match» sin match sería ciego.
    // El validador ya lo rechaza, pero esta es la última puerta antes de un tap.
    if (!match) throw new Error('flow-machine: el nodo "' + id + '" pulsa el match y no hay match');
    return [{ type: 'TAP', at: 'match', match: match }];
  }
  throw new Error('flow-machine: acción desconocida en "' + id + '": ' + action.kind);
}

// Entra en el nodo `id`: cuenta el paso, emite NODE + acción, y o termina o
// queda esperando a los candidatos de su `next`.
function flujoEntrar(state, id, match, now) {
  const node = state.flow.nodes[id];
  const efectos = [{ type: 'NODE', id: id }].concat(flujoEfectosDeAccion(id, node.action, match));
  const entrado = flujoCambios(state, { nodeId: id, steps: state.steps + 1 });
  if (node.next.length === 0) return flujoDetener(entrado, 'done', efectos);
  return {
    state: flujoCambios(entrado, {
      pending: node.next,
      enteredAt: now,
      timeoutMs: node.timeoutMs,
      onTimeout: node.onTimeout,
    }),
    effects: efectos,
  };
}

// init(flow, now): arranca esperando que se reconozca el nodo `start`. Si no
// aparece en su `timeoutMs`, aborta (no hay nodo anterior que dé un onTimeout).
function flujoInit(flow, now) {
  return {
    flow: flow,
    phase: 'RUN',
    nodeId: null,
    pending: [flow.start],
    enteredAt: now,
    timeoutMs: flow.nodes[flow.start].timeoutMs,
    onTimeout: 'abort',
    steps: 0,
    startedAt: now,
    stop: null,
  };
}

// candidates(state): ids de los nodos que hay que reconocer en el próximo
// frame, en orden de prioridad. Vacío cuando el flujo terminó.
function flujoCandidates(state) {
  return state.phase === 'DONE' ? [] : state.pending;
}

function flujoStep(state, event, now) {
  // DONE absorbe eventos sin efectos.
  if (state.phase === 'DONE') return { state: state, effects: [] };

  if (event.type === 'KILL') return flujoDetener(state, 'killed', []);

  const limits = state.flow.limits;
  if (now - state.startedAt >= limits.maxRuntimeMs) return flujoDetener(state, 'maxRuntimeMs', []);
  if (state.steps >= limits.maxSteps) return flujoDetener(state, 'maxSteps', []);

  // TICK es un frame sin hits: solo pueden acertar los `always` y correr el reloj.
  const hits = event.type === 'FRAME' && event.hits ? event.hits : {};
  for (let i = 0; i < state.pending.length; i += 1) {
    const id = state.pending[i];
    const recognize = state.flow.nodes[id].recognize;
    if (recognize.kind === 'always') return flujoEntrar(state, id, null, now);
    if (hits[id]) return flujoEntrar(state, id, hits[id], now);
  }

  if (now - state.enteredAt >= state.timeoutMs) {
    if (state.onTimeout === 'abort') return flujoDetener(state, 'abort', []);
    // El nodo de rescate se entra sin reconocerse: es la salida de emergencia.
    return flujoEntrar(state, state.onTimeout, null, now);
  }
  return { state: state, effects: [] };
}

module.exports = { init: flujoInit, step: flujoStep, candidates: flujoCandidates };
