'use strict';

// Grabador de rutas: reducer PURO `step(state, event)` → `{state, effects}`,
// gemelo de `recorder-machine.js`. Una ruta es lo que el owner camina con el
// panel de flechas (`src/autojs/route-pad.js`): `{id, title, steps: [{dir, ms}]}`
// (`docs/plans/campamento-flows.md` §PR-4a). La máquina NO mueve al personaje
// ni toca el disco: emite efectos y el panel los ejecuta, y cada resultado
// vuelve como evento. Es el mismo reparto que CAPTURE → CAPTURED en el grabador
// de automatizaciones, y es lo que deja probar en Node cada camino.
//
// Fases:
//   RECORDING  espera una orden del owner (es la única donde se atiende todo)
//   WALKING    una flecha en curso: espera WALKED
//   PLAYING    «Probar» en curso: espera PLAYED
//   NAMING     espera el nombre (NAME)
//   CONFIRMING el id ya existe en disco: espera REPLACE
//   SAVING     espera SAVED
//   DONE | CANCELLED   terminales: absorben todo
//
// Eventos: DURATION {ms}, ARROW {dir}, WALKED {ok}, PLAY, PLAYED {ok, played},
//          STOP, SAVE, NAME {text, existing}, REPLACE {yes}, SAVED {ok},
//          CANCEL.
// Efectos: WALK {dir, ms}, PLAY {steps}, STOP_PLAY, ASK_NAME,
//          CONFIRM_REPLACE {id}, SAVE_ROUTE {route}, STATUS {text}, CLOSE.
//
// Un evento que no toca en la fase actual no hace nada (mismo state, sin
// efectos): es lo que impide que una segunda flecha pulsada con el personaje
// aún caminando grabe un paso que no se dio.
//
// Los avisos viven aquí, como en `recorder-machine`, y van por STATUS (la línea
// del panel y de la burbuja) y nunca por toast: un toast es una ventana del
// sistema y acaba dentro de las capturas de un caminar que luego se reconoce.
// Son cortos a propósito: caben en una línea del panel.

const rutaTargetStore = require('./target-store');

function rutaCambios(state, cambios) {
  const salida = {};
  Object.keys(state).forEach((clave) => { salida[clave] = state[clave]; });
  Object.keys(cambios).forEach((clave) => { salida[clave] = cambios[clave]; });
  return salida;
}

function rutaEstado(texto) {
  return { type: 'STATUS', text: texto };
}

// La dirección es de la rejilla de ocho flechas: cada componente -1, 0 o 1 y no
// las dos a 0. Cualquier otra cosa no la ha pulsado nadie, y un dir nulo
// dividiría por cero al normalizarlo en el corredor.
function rutaDirValida(dir) {
  if (!dir || typeof dir !== 'object') return false;
  const ok = (v) => v === -1 || v === 0 || v === 1;
  return ok(dir.dx) && ok(dir.dy) && !(dir.dx === 0 && dir.dy === 0);
}

function rutaResumen(state) {
  const n = state.steps.length;
  return n + (n === 1 ? ' paso' : ' pasos') + ' · ' + state.ms + ' ms';
}

function rutaCopiaDePasos(steps) {
  return steps.map((paso) => ({ dir: { dx: paso.dir.dx, dy: paso.dir.dy }, ms: paso.ms }));
}

// init(settings): `routeStepMs` (las duraciones que ofrece el panel) y
// `routeDefaultStepMs` entran aquí y viajan en el state, como `minRectPx` en el
// grabador: `step` no admite un tercer argumento.
function rutaInit(settings) {
  return {
    phase: 'RECORDING',
    steps: [],
    ms: settings.routeDefaultStepMs,
    durations: settings.routeStepMs.slice(),
    pending: null,
  };
}

function rutaGuardar(state, route) {
  return {
    state: rutaCambios(state, { phase: 'SAVING', pending: route }),
    effects: [{ type: 'SAVE_ROUTE', route: route }],
  };
}

function rutaVuelve(state, texto) {
  return { state: rutaCambios(state, { phase: 'RECORDING', pending: null }), effects: [rutaEstado(texto)] };
}

// El nombre del owner → id de fichero. `slugify` plega a ASCII y deja solo
// `[a-z0-9-]`: el id acaba siendo el nombre de `data/routes/<id>.json`, así que
// «../x» o «a/b» no pueden llegar a ser una ruta de disco. Un nombre sin nada
// usable da id vacío, y eso se rechaza aquí en vez de escribir `.json`.
function rutaNombre(state, evento) {
  const texto = typeof evento.text === 'string' ? evento.text.trim() : '';
  if (texto === '') return rutaVuelve(state, 'Sin nombre: no se guarda');
  const id = rutaTargetStore.slugify(texto);
  if (id === '') return rutaVuelve(state, 'Nombre no válido: usa letras o números');

  const route = { id: id, title: texto, steps: rutaCopiaDePasos(state.steps) };
  const existentes = Array.isArray(evento.existing) ? evento.existing : [];
  if (existentes.indexOf(id) !== -1) {
    return {
      state: rutaCambios(state, { phase: 'CONFIRMING', pending: route }),
      effects: [{ type: 'CONFIRM_REPLACE', id: id }],
    };
  }
  return rutaGuardar(state, route);
}

function rutaStep(state, event) {
  const ignorado = { state: state, effects: [] };
  const fase = state.phase;
  if (fase === 'DONE' || fase === 'CANCELLED') return ignorado;

  if (event.type === 'STOP') {
    // ■ de la burbuja: solo corta una prueba. Descartar la grabación de varios
    // minutos por un reflejo sobre ■ es lo que no se quiere.
    return fase === 'PLAYING' ? { state: state, effects: [{ type: 'STOP_PLAY' }] } : ignorado;
  }

  if (event.type === 'CANCEL') {
    if (fase === 'PLAYING') return { state: state, effects: [{ type: 'STOP_PLAY' }] };
    if (fase !== 'RECORDING') return ignorado;
    return {
      state: rutaCambios(state, { phase: 'CANCELLED', pending: null }),
      effects: [rutaEstado('Ruta descartada'), { type: 'CLOSE' }],
    };
  }

  if (fase === 'RECORDING') {
    if (event.type === 'DURATION') {
      if (state.durations.indexOf(event.ms) === -1) return ignorado;
      const nuevo = rutaCambios(state, { ms: event.ms });
      return { state: nuevo, effects: [rutaEstado(rutaResumen(nuevo))] };
    }
    if (event.type === 'ARROW') {
      if (!rutaDirValida(event.dir)) return ignorado;
      return {
        state: rutaCambios(state, { phase: 'WALKING' }),
        effects: [{ type: 'WALK', dir: { dx: event.dir.dx, dy: event.dir.dy }, ms: state.ms }],
      };
    }
    if (event.type === 'PLAY') {
      if (state.steps.length === 0) return { state: state, effects: [rutaEstado('Ruta vacía: pulsa una flecha')] };
      return {
        state: rutaCambios(state, { phase: 'PLAYING' }),
        effects: [rutaEstado('Probando…'), { type: 'PLAY', steps: rutaCopiaDePasos(state.steps) }],
      };
    }
    if (event.type === 'SAVE') {
      // Una ruta vacía no se guarda ni se pregunta por su nombre.
      if (state.steps.length === 0) return { state: state, effects: [rutaEstado('Ruta vacía: pulsa una flecha')] };
      return { state: rutaCambios(state, { phase: 'NAMING' }), effects: [{ type: 'ASK_NAME' }] };
    }
    return ignorado;
  }

  if (fase === 'WALKING' && event.type === 'WALKED') {
    if (event.ok !== true) {
      // El gesto no se ejecutó (🛡 encendido, un flujo es dueño de los gestos)
      // o Android no lo completó (un toque real lo cancela): el paso NO se
      // apunta, porque el personaje no anduvo lo que diría.
      return rutaVuelve(state, 'No se movió: el paso no se apuntó (¿tocaste la pantalla mientras andaba?)');
    }
    const paso = { dir: { dx: event.dir.dx, dy: event.dir.dy }, ms: event.ms };
    const nuevo = rutaCambios(state, { phase: 'RECORDING', steps: state.steps.concat([paso]) });
    return { state: nuevo, effects: [rutaEstado(rutaResumen(nuevo))] };
  }

  if (fase === 'PLAYING' && event.type === 'PLAYED') {
    const total = state.steps.length;
    const texto = event.ok === true ? 'Prueba terminada' : 'Prueba parada: paso ' + event.played + ' de ' + total;
    return rutaVuelve(state, texto);
  }

  if (fase === 'NAMING' && event.type === 'NAME') return rutaNombre(state, event);

  if (fase === 'CONFIRMING' && event.type === 'REPLACE') {
    if (event.yes === true) return rutaGuardar(state, state.pending);
    return rutaVuelve(state, 'Elige otro nombre');
  }

  if (fase === 'SAVING' && event.type === 'SAVED') {
    if (event.ok !== true) return rutaVuelve(state, 'No se pudo guardar: los pasos siguen aquí');
    const route = state.pending;
    return {
      state: rutaCambios(state, { phase: 'DONE', pending: null }),
      effects: [rutaEstado('Ruta «' + route.title + '» guardada: ' + route.steps.length + ' pasos'),
        { type: 'CLOSE' }],
    };
  }

  return ignorado;
}

module.exports = { init: rutaInit, step: rutaStep };
