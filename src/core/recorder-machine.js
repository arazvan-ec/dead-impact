'use strict';

// Maquina de la grabacion: reducer PURO, gemelo de `task-machine.js`. Traduce
// los eventos que produce el picker (`src/autojs/overlay.js`) en una fase y una
// lista de EFECTOS; ejecutarlos es cosa de los adaptadores, nunca de aqui.
//
// Las reglas 1-6 y su orden de evaluacion estan en
// `docs/flywheel-legacy/specs/overlay-config-mode.plan.md` §Contratos entre streams
// → `src/core/recorder-machine.js`.
//
// La maquina NO conoce el store: el id de la automatizacion llega dentro del
// evento `NAME`, ya resuelto por el adaptador con `target-store.resolveId`.
//
// `settings` viaja dentro del state, igual que `cfg` en `task-machine`: el
// contrato fija `step(state, event)` sin tercer argumento, y las reglas 2 y 5
// necesitan `minRectPx`, `regionMarginPx` y `defaultThreshold`. `step` solo lee
// `state.settings`, nunca lo escribe, asi que el state sigue siendo congelable.

// Los avisos de progreso de la grabacion. Entre el ● y la primera pregunta no
// hay NADA en pantalla que diga en que paso esta: el picker no pinta, el
// arrastre no deja rastro y la captura dura 80 ms. El 2026-09-16 eso dejo al
// owner convencido de que el grabador no arrancaba —cuando arrancaba, tomaba su
// recuadro y llegaba hasta la pregunta del verify—, asi que la falta de aviso
// no es una incomodidad: es lo que hace que una grabacion correcta se lea como
// una averia.
//
// Viven aqui y no en el adaptador porque los avisos de rechazo de este mismo
// flujo (recuadro pequeño, nombre rechazado, self-test fallido) ya viven aqui.
// Partirlos entre los dos modulos es como se acaba con dos voces distintas
// contando el mismo paso.
//
// Van por `STATUS` y no por `TOAST`, y esa diferencia es una salvaguarda, no
// un detalle de canal: un toast es una ventana del SISTEMA que `HIDE_OVERLAY`
// no puede retirar, dura unos dos segundos y `images.captureScreen` lo captura
// igual que a la burbuja. El aviso del paso 1 sale justo antes del arrastre,
// asi que un recuadro rapido lo mete DENTRO del PNG — y el self-test lo compara
// contra ese mismo frame, da casi 1.0, lo da por bueno y la automatizacion no
// vuelve a hacer match nunca en una partida real. Silencioso y caro.
//
// `STATUS` escribe en la linea de la burbuja, que es overlay nuestro y por
// tanto SI se retira antes de capturar. Los avisos de rechazo de mas abajo
// siguen en `TOAST`: no los introdujo este cambio y tienen el mismo riesgo en
// su camino de reintento — esta anotado y pendiente, no resuelto aqui.
const PASO_TRIGGER = '1/3 · Arrastra un recuadro sobre lo que hay que detectar';
const PASO_ACCION = '2/3 · Recuadro tomado. Ahora toca donde hay que pulsar';

// Los puntos de una secuencia se marcan uno detras de otro, y entre uno y el
// siguiente no hay dialogo abierto: sin este aviso el picker vuelve a estar
// transparente y el owner no sabe si el punto anterior se registro ni cuantos
// lleva. El «2/3» no cambia porque todos los puntos son la MISMA etapa del
// flujo (recuadro → puntos → nombre); lo que numera es el punto.
function textoDeSiguientePunto(numero) {
  return '2/3 · Punto ' + numero + ': toca donde hay que pulsar despues';
}

// El techo de pasos de una secuencia. La fuente es `docs/flywheel-legacy/DATA.md`
// §Schema (2..8 pasos) y quien lo VALIDA es `config-validate`, asi que este 8
// es una segunda copia del mismo numero. No se importa de alli porque ese
// fichero se esta escribiendo en paralelo (Stream A) y hoy no exporta el
// limite; unificarlos es nota de contrato para la integracion, no trabajo de
// este job. Lo que no puede pasar es que el grabador escriba una entrada que
// el validador manda a cuarentena.
const MAX_PUNTOS = 8;

// Se avisa al llegar al techo en vez de callar: lo que el owner ve si no es que
// la pregunta de «otro punto?» deja de aparecer, y eso se lee como una averia.
const AVISO_LIMITE = 'Ocho puntos es el maximo de una secuencia: seguimos con el resto';

// Spec §E: un paso `null` —«pulsa el punto del match»— solo vale el PRIMERO.
// El overlay traduce a `null` TODO toque dentro del recuadro, asi que sin esta
// puerta el segundo punto marcado ahi dentro se grabaria como un `null` ilegal.
const AVISO_PUNTO_DENTRO = 'Solo el primer punto puede ser el del disparador: toca FUERA del recuadro';

// Copia superficial del state con los campos indicados sobrescritos: `step`
// jamas muta su entrada.
function conCambiosRec(state, cambios) {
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

// Regla 4: recorta `[x, y, w, h]` a los limites del frame capturado. La region
// y la plantilla salen de aqui, asi que un rectangulo que se sale de pantalla
// degradaria el match en el dispositivo sin que ningun test lo viera.
function recortarAPantalla(rect, frame) {
  const x = Math.max(rect[0], 0);
  const y = Math.max(rect[1], 0);
  const x2 = Math.min(rect[0] + rect[2], frame.width);
  const y2 = Math.min(rect[1] + rect[3], frame.height);
  return [x, y, Math.max(x2 - x, 0), Math.max(y2 - y, 0)];
}

// Regla 5: el rectangulo con margen. La PLANTILLA es el rectangulo exacto (lo
// que se busca); la REGION es este, con margen y recortada a pantalla (donde se
// busca). No se confunden, y por eso los efectos llevan las dos cosas.
function conMargen(rect, margen) {
  return [rect[0] - margen, rect[1] - margen, rect[2] + 2 * margen, rect[3] + 2 * margen];
}

// Regla 5: la entrada que se persistira SI el self-test la aprueba. Ocho campos,
// ninguno de mas: `actionName` y `stops` no se guardan porque `effective()` los
// resuelve desde settings, y ningun flujo de este corte permite editarlos.
function entradaDe(state, event) {
  const settings = state.settings;
  const base = { width: state.frame.width, height: state.frame.height };
  const puntos = state.actionPoints;
  const entrada = {
    template: 'assets/templates/' + event.id + '@' + base.width + 'x' + base.height + '.png',
    region: recortarAPantalla(conMargen(state.rect, settings.regionMarginPx), state.frame),
    threshold: settings.defaultThreshold,
    // A1-D2: toda automatizacion nace en `detect`, SIEMPRE. Grabar nunca pulsa.
    mode: 'detect',
    name: event.text,
    baseResolution: base,
    // `targetId` va aunque parezca redundante: `effective` lanza si no coincide
    // con el id del target, y sin el la task embebida no tendria la misma forma
    // que un `src/tasks/<id>.js`.
    task: { targetId: event.id, verify: state.verify },
  };

  // `tapAt` y `tapSequence` son EXCLUYENTES (spec §E), asi que la entrada lleva
  // uno de los dos y nunca los dos. UN punto es un `tapAt` —eso no es una
  // secuencia, es la grabacion de siempre— y por eso una automatizacion de un
  // toque sale hoy campo por campo igual que antes de que `tapSequence`
  // existiera. La lista se copia: el registro que se persiste no comparte
  // array con el state del que salio.
  if (puntos.length > 1) entrada.tapSequence = puntos.slice();
  else entrada.tapAt = puntos.length ? puntos[0] : null;

  return entrada;
}

// El id ya existe y la grabacion no puede seguir con ese nombre. Son dos
// situaciones distintas y el aviso las separa: el id del repo no se puede
// grabar en absoluto; el que ya esta en la capa device pide confirmacion.
function avisoDeRechazo(reason) {
  if (reason === 'repo') return 'Ese nombre ya lo usa una automatizacion del repositorio: elige otro';
  if (reason === 'device') return 'Ya tienes una automatizacion con ese nombre: elige otro o confirma para reemplazarla';
  return 'Ese nombre no se puede usar: elige otro';
}

// Regla 6: el intento rechazado no conserva NADA. Como no se ha escrito nada
// todavia, la frase es literal: se vuelve a `PICK_TRIGGER` con el state limpio
// y el reintento con el mismo nombre no choca consigo mismo.
function reintento(state) {
  return conCambiosRec(initRecorder(state.settings), { phase: 'PICK_TRIGGER' });
}

// Fases terminales: absorben todo evento sin efectos, CANCEL incluido. Se
// comprueba ANTES que la regla 1, o un CANCEL sobre una grabacion ya cerrada
// volveria a pedir SHOW_OVERLAY.
function esTerminal(phase) {
  return phase === 'DONE' || phase === 'CANCELLED';
}

function initRecorder(settings) {
  return {
    settings: settings,
    phase: 'IDLE',
    rect: null,
    // Ancla del arrastre (el punto del DOWN). No esta en la lista de campos del
    // contrato, pero sin ella `rect` solo guarda el rectangulo ya normalizado y
    // un arrastre que cruza su propio origen no se puede recalcular. Anotado en
    // el PR.
    origin: null,
    // Los puntos de accion, EN ORDEN. Es una lista y no un punto suelto desde
    // `tap-sequence`: uno solo sigue saliendo como `tapAt` y dos o mas como
    // `tapSequence`. Un campo unico y no un punto «en curso» mas la lista,
    // porque dos sitios contando lo mismo acaban discrepando.
    actionPoints: [],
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

function stepRecorder(state, event) {
  // Regla 1: DONE y CANCELLED absorben eventos sin efectos.
  if (esTerminal(state.phase)) return ignorar(state);

  // Regla 1: CANCEL desde cualquier fase no terminal cierra la grabacion y
  // devuelve la burbuja, que el picker habia podido ocultar.
  if (event.type === 'CANCEL') {
    return {
      state: conCambiosRec(state, { phase: 'CANCELLED' }),
      effects: [{ type: 'SHOW_OVERLAY' }],
    };
  }

  if (event.type === 'START' && state.phase === 'IDLE') {
    return {
      state: conCambiosRec(state, { phase: 'PICK_TRIGGER' }),
      effects: [{ type: 'STATUS', text: PASO_TRIGGER }],
    };
  }

  // Reglas 2-3: el arrastre que delimita el disparador. Solo en PICK_TRIGGER, y
  // MOVE/UP solo cuentan si hay un DOWN previo que fijara el ancla.
  if (state.phase === 'PICK_TRIGGER') {
    const punto = { x: event.x, y: event.y };

    if (event.type === 'DOWN') {
      return {
        state: conCambiosRec(state, { origin: punto, rect: normalizar(punto, punto) }),
        effects: [],
      };
    }

    if ((event.type === 'MOVE' || event.type === 'UP') && state.origin !== null) {
      const rect = normalizar(state.origin, punto);

      // MOVE solo actualiza la vista previa que dibuja el picker: no hay efecto
      // para redibujar, el overlay lee `state.rect`.
      if (event.type === 'MOVE') return { state: conCambiosRec(state, { rect: rect }), effects: [] };

      // Regla 2: un lado por debajo del minimo NO es un arrastre, es un toque
      // suelto. Se avisa y se vuelve a empezar limpio, sin capturar nada.
      if (rect[2] < state.settings.minRectPx || rect[3] < state.settings.minRectPx) {
        return {
          state: conCambiosRec(state, { origin: null, rect: null }),
          effects: [{ type: 'TOAST', text: 'Arrastra un recuadro mas grande sobre lo que quieres detectar' }],
        };
      }

      // Regla 3: el orden de estos dos efectos es la salvaguarda «el recorte
      // nunca incluye el overlay». Invertirlo mete la burbuja dentro del PNG y
      // no se descubre hasta el movil.
      return {
        state: conCambiosRec(state, { phase: 'CAPTURING', rect: rect, origin: null }),
        effects: [{ type: 'HIDE_OVERLAY' }, { type: 'CAPTURE' }],
      };
    }
  }

  // Regla 4: el frame ya esta capturado. De su tamano sale `baseResolution`
  // (regla 5) y contra sus limites se recorta el rectangulo. `SHOW_OVERLAY`
  // devuelve el picker, que PICK_ACTION necesita para consumir el toque.
  if (event.type === 'CAPTURED' && state.phase === 'CAPTURING') {
    return {
      state: conCambiosRec(state, {
        phase: 'PICK_ACTION',
        frame: event.frame,
        rect: recortarAPantalla(state.rect, event.frame),
      }),
      // El aviso va DETRAS del `SHOW_OVERLAY`: primero vuelve la interfaz y
      // luego se dice que toca. Al reves el toast sale sobre una pantalla que
      // todavia no ha recuperado ni la burbuja.
      effects: [{ type: 'SHOW_OVERLAY' }, { type: 'STATUS', text: PASO_ACCION }],
    };
  }

  // `point: null` = pulsar el propio disparador, es decir el punto del match.
  //
  // Con `tap-sequence` cada ACTION anade UN punto a la lista y la grabacion
  // vuelve a preguntar si hay otro. El bucle PICK_ACTION → ASK_MORE →
  // PICK_ACTION es lo que convierte «captura un punto» en «captura N».
  if (event.type === 'ACTION' && state.phase === 'PICK_ACTION') {
    // Spec §E: los pasos que no son el primero son ciegos y no tienen match al
    // que anclarse, asi que `null` no vale ahi. Se avisa y se sigue en la misma
    // fase: el punto anterior ya esta tomado y volver a empezar por un toque
    // mal puesto seria tirar la secuencia entera.
    if (event.point === null && state.actionPoints.length > 0) {
      return { state: state, effects: [{ type: 'TOAST', text: AVISO_PUNTO_DENTRO }] };
    }

    // `concat` y no `push`: el state llega congelado (el test de pureza lo
    // congela en cada paso) y mutarlo lanzaria.
    const puntos = state.actionPoints.concat([event.point]);

    // El techo se aplica al TOMAR el punto y no al preguntar: llegado el
    // ultimo, preguntar «otro?» seria ofrecer algo que ya no se puede dar.
    if (puntos.length >= MAX_PUNTOS) {
      return {
        state: conCambiosRec(state, { phase: 'ASK_VERIFY', actionPoints: puntos }),
        effects: [{ type: 'STATUS', text: AVISO_LIMITE }, { type: 'ASK_VERIFY' }],
      };
    }

    return {
      state: conCambiosRec(state, { phase: 'ASK_MORE', actionPoints: puntos }),
      effects: [{ type: 'ASK_MORE' }],
    };
  }

  // El evento de «ya esta» del spec §O.4: es lo unico que cierra la lista de
  // puntos, porque la maquina no puede saber cuantos son.
  //
  // No hay minimo de dos, y es deliberado: un solo punto es un `tapAt` y no una
  // secuencia (spec §O.4), asi que el «no» de la primera pregunta deja
  // exactamente la grabacion que habia antes de este spec.
  if (event.type === 'MORE' && state.phase === 'ASK_MORE') {
    if (event.more) {
      return {
        state: conCambiosRec(state, { phase: 'PICK_ACTION' }),
        effects: [{ type: 'STATUS', text: textoDeSiguientePunto(state.actionPoints.length + 1) }],
      };
    }
    return {
      state: conCambiosRec(state, { phase: 'ASK_VERIFY' }),
      effects: [{ type: 'ASK_VERIFY' }],
    };
  }

  // D3: los dos unicos verificadores de este corte. El booleano lo responde el
  // usuario: «el disparador desaparece tras pulsar?».
  if (event.type === 'VERIFY' && state.phase === 'ASK_VERIFY') {
    return {
      state: conCambiosRec(state, { phase: 'ASK_NAME', verify: event.gone ? 'target-gone' : 'none' }),
      effects: [{ type: 'ASK_NAME' }],
    };
  }

  if (state.phase === 'ASK_NAME') {
    // Regla 5: `name` NO vive en el state — se fija y se consume en este mismo
    // step. El `id` llega ya resuelto dentro del evento: la maquina no conoce
    // el store.
    //
    // Se emite SOLO el self-test: nada se persiste todavia. Guardar antes de la
    // puerta que decide si la grabacion vale dejaba en disco una entrada que el
    // self-test acababa de rechazar, con su PNG, y «nada se borra sin
    // confirmacion» la convertia en basura permanente; ademas el reintento con
    // el mismo nombre chocaba consigo mismo.
    if (event.type === 'NAME') {
      const entry = entradaDe(state, event);
      return {
        state: conCambiosRec(state, { phase: 'SAVING', entry: entry }),
        effects: [{ type: 'SELFTEST', entry: entry, rect: state.rect }],
      };
    }

    // El adaptador rechazo el id. Se avisa y se vuelve a preguntar: sin reabrir
    // la pregunta la grabacion queda en un callejon sin salida, porque el
    // adaptador solo ejecuta efectos y la politica no vive en el.
    if (event.type === 'NAME_REJECTED') {
      return {
        state: state,
        effects: [{ type: 'TOAST', text: avisoDeRechazo(event.reason) }, { type: 'ASK_NAME' }],
      };
    }
  }

  // Regla 6: la puerta que decide si la grabacion vale. Solo tras un self-test
  // en VERDE se emite `SAVE`, con la entrada y el rectangulo exacto (el
  // adaptador necesita los dos: la entry para el JSON, el rect para el PNG).
  if (event.type === 'SELFTEST' && state.phase === 'SAVING') {
    if (event.ok) {
      return {
        state: conCambiosRec(state, { phase: 'DONE' }),
        effects: [{ type: 'SAVE', entry: state.entry, rect: state.rect }],
      };
    }
    return {
      state: reintento(state),
      effects: [{
        type: 'TOAST',
        // La medida va en el aviso: sin ella el usuario no sabe si le falta un
        // pelo o si ha recuadrado otra cosa.
        text: 'La plantilla no se reconoce a si misma (' + event.similarity + '): vuelve a recuadrar el disparador',
      }],
    };
  }

  // Evento que no aplica en esta fase (o desconocido): se ignora.
  return ignorar(state);
}

module.exports = { init: initRecorder, step: stepRecorder };
