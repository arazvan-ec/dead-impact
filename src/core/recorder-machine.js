'use strict';

// Maquina de la grabacion: reducer PURO, gemelo de `task-machine.js`. Traduce
// los eventos que produce el picker (`src/autojs/overlay.js`) en una fase y una
// lista de EFECTOS; ejecutarlos es cosa de los adaptadores, nunca de aqui.
//
// Las reglas 1-6 y su orden de evaluacion estan en
// `.claude/flywheel/specs/overlay-config-mode.plan.md` §Contratos entre streams
// → `src/core/recorder-machine.js`.
//
// La maquina NO conoce el store: el id de la automatizacion llega dentro del
// evento `NAME`, ya resuelto por el adaptador con `target-store.resolveId`.
//
// `settings` viaja dentro del state, igual que `cfg` en `task-machine`: el
// contrato fija `step(state, event)` sin tercer argumento, y las reglas 2 y 5
// necesitan `minRectPx`, `regionMarginPx` y `defaultThreshold`. `step` solo lee
// `state.settings`, nunca lo escribe, asi que el state sigue siendo congelable.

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


// Regla 2: normaliza las dos esquinas del arrastre a `[x, y, w, h]` con `w, h`
// siempre positivos, sea cual sea el sentido. El caso que se olvida es el
// arrastre hacia arriba o hacia la izquierda: sin esto produce anchos o altos
// NEGATIVOS que se cuelan hasta el recorte de la plantilla.
function normalizar(origen, punto) {
  const x = Math.min(origen.x, punto.x);
  const y = Math.min(origen.y, punto.y);
  return [x, y, Math.abs(punto.x - origen.x), Math.abs(punto.y - origen.y)];
}

// Fases terminales: absorben todo evento sin efectos, CANCEL incluido. Se
// comprueba ANTES que la regla 1, o un CANCEL sobre una grabacion ya cerrada
// volveria a pedir SHOW_OVERLAY.
function esTerminal(phase) {
  return phase === 'DONE' || phase === 'CANCELLED';
}

function init(settings) {
  return {
    settings: settings,
    phase: 'IDLE',
    rect: null,
    // Ancla del arrastre (el punto del DOWN). No esta en la lista de campos del
    // contrato, pero sin ella `rect` solo guarda el rectangulo ya normalizado y
    // un arrastre que cruza su propio origen no se puede recalcular. Anotado en
    // el PR.
    origin: null,
    actionPoint: null,
    verify: null,
    frame: null,
    // La entrada que construye la regla 5 y consume la regla 6. Tampoco esta en
    // la lista del contrato, pero `SELFTEST {ok, similarity}` no la devuelve y
    // `name` no vive en el state: sin guardarla, la regla 6 no puede emitir
    // `SAVE`. Anotado en el PR.
    entry: null,
  };
}

// Sin efectos y sin tocar el state: el evento no aplica en esta fase.
function ignorar(state) {
  return { state: state, effects: [] };
}

function step(state, event) {
  // Regla 1: DONE y CANCELLED absorben eventos sin efectos.
  if (esTerminal(state.phase)) return ignorar(state);

  // Regla 1: CANCEL desde cualquier fase no terminal cierra la grabacion y
  // devuelve la burbuja, que el picker habia podido ocultar.
  if (event.type === 'CANCEL') {
    return {
      state: conCambios(state, { phase: 'CANCELLED' }),
      effects: [{ type: 'SHOW_OVERLAY' }],
    };
  }

  if (event.type === 'START' && state.phase === 'IDLE') {
    return { state: conCambios(state, { phase: 'PICK_TRIGGER' }), effects: [] };
  }

  // Reglas 2-3: el arrastre que delimita el disparador. Solo en PICK_TRIGGER, y
  // MOVE/UP solo cuentan si hay un DOWN previo que fijara el ancla.
  if (state.phase === 'PICK_TRIGGER') {
    const punto = { x: event.x, y: event.y };

    if (event.type === 'DOWN') {
      return {
        state: conCambios(state, { origin: punto, rect: normalizar(punto, punto) }),
        effects: [],
      };
    }

    if ((event.type === 'MOVE' || event.type === 'UP') && state.origin !== null) {
      const rect = normalizar(state.origin, punto);

      // MOVE solo actualiza la vista previa que dibuja el picker: no hay efecto
      // para redibujar, el overlay lee `state.rect`.
      if (event.type === 'MOVE') return { state: conCambios(state, { rect: rect }), effects: [] };

      // Regla 2: un lado por debajo del minimo NO es un arrastre, es un toque
      // suelto. Se avisa y se vuelve a empezar limpio, sin capturar nada.
      if (rect[2] < state.settings.minRectPx || rect[3] < state.settings.minRectPx) {
        return {
          state: conCambios(state, { origin: null, rect: null }),
          effects: [{ type: 'TOAST', text: 'Arrastra un recuadro mas grande sobre lo que quieres detectar' }],
        };
      }

      // Regla 3: el orden de estos dos efectos es la salvaguarda «el recorte
      // nunca incluye el overlay». Invertirlo mete la burbuja dentro del PNG y
      // no se descubre hasta el movil.
      return {
        state: conCambios(state, { phase: 'CAPTURING', rect: rect, origin: null }),
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      };
    }
  }

  // Evento que no aplica en esta fase (o desconocido): se ignora.
  return ignorar(state);
}

module.exports = { init: init, step: step };
