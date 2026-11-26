'use strict';

// Máquina de la tarea: reducer PURO y dueño de la política. Decide a partir de
// `cfg` si un frame es hit, si toca el fallback y si el verify salió bien; el
// runner solo ejecuta las acciones que ella devuelve y no sabe nada de umbrales.
//
// Las reglas 1-5 y su orden de evaluación están en
// `docs/flywheel-legacy/specs/close-loot-bag.plan.md` §Reglas de la máquina.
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

// Regla 3: hit = hay candidato y su similitud alcanza el umbral del target. El
// umbral lo aplica la maquina, no el motor de match (que devuelve el mejor
// candidato con un suelo interno).
function esHit(match, threshold) {
  return !!match && match.similarity >= threshold;
}

// Regla 3: ancla del paso `indice`. `effective` ya fundio `tapAt` y
// `tapSequence` en `cfg.tapSteps`, asi que aqui hay UN camino: un punto
// declarado se pulsa donde dice (escrito en `baseResolution` al grabar en el
// movil, de ahi 'base'); sin punto se pulsa el del propio match, que ya llega
// en px nativos del dispositivo.
//
// Un paso sin punto solo vale el PRIMERO, y fuera de ahi LANZA en vez de caer
// en el match: los pasos siguientes son ciegos por definicion, y darles el
// punto del match seria pulsar donde nadie declaro. `validate` ya lo rechaza,
// pero no ve la capa task, asi que esta es la ultima puerta antes de un tap
// real — la misma postura fail-closed que `verificar` con un pendingVerify
// desconocido.
function anclaDePaso(pasos, indice, match) {
  const paso = pasos[indice];
  if (paso.point !== null && paso.point !== undefined) {
    return { x: paso.point.x, y: paso.point.y, space: 'base' };
  }
  if (indice !== 0) {
    throw new Error('task-machine: solo el primer paso puede pulsar el punto del match; '
      + 'tapSteps[' + indice + '] no declara punto');
  }
  return { x: match.point.x, y: match.point.y, space: 'device' };
}

// Emite el paso `indice`: UN solo TAP —la regla «un tap por frame» sigue
// intacta porque la maquina nunca emite dos TAP en el mismo `step`— y el SLEEP
// que lleva al siguiente.
//
// El hueco hasta el paso siguiente es el `waitMs` DEL SIGUIENTE, no el del que
// acaba de darse: `waitMs` es lo que se espera ANTES de dar un paso
// (`docs/flywheel-legacy/DATA.md` §Schema, que es la fuente). De ahi que el
// `waitMs` del PRIMER paso no lo use nadie: no hay nada que esperar antes del
// tap que dispara el hit. Tras el ultimo tampoco hay hueco que abrir, sino el
// `cooldownMs` de siempre, que es lo que separa un tap de su verify.
//
// `taps` sube en CADA paso: `maxTaps` acota dedos fantasma, no ciclos, asi que
// con 5 pasos un techo de 50 son 10 secuencias.
function darPaso(state, indice, match) {
  const cfg = state.cfg;
  const pasos = cfg.tapSteps;
  const siguiente = indice + 1;
  const ultimo = siguiente >= pasos.length;
  const conVerify = cfg.verify !== 'none';
  return {
    state: conCambios(state, {
      misses: 0,
      taps: state.taps + 1,
      paso: ultimo ? 0 : siguiente,
      phase: ultimo ? (conVerify ? 'COOLDOWN' : 'SCAN') : 'SEQUENCE',
      pendingVerify: ultimo && conVerify ? 'gone' : null,
    }),
    actions: [
      { type: 'TAP', source: 'template', anchor: anclaDePaso(pasos, indice, match) },
      { type: 'SLEEP', ms: ultimo ? cfg.cooldownMs : pasos[siguiente].waitMs },
    ],
  };
}

// Ventana deslizante acotada: entra `valor`, salen los mas viejos que sobren.
function ventana(valores, valor, tamano) {
  const salida = valores.concat([valor]);
  return salida.length > tamano ? salida.slice(salida.length - tamano) : salida;
}

// Suelo de ruido: el mayor cambio observado entre frames consecutivos mientras
// se escaneaba. El MAXIMO y no la media: basta un frame agitado para que la
// media deje el liston por debajo del ruido real y el verify de fallback se
// vuelva fail-open. null mientras no haya muestras suficientes.
function baselineDeRuido(noise, minSamples) {
  if (noise.length < minSamples) return null;
  let mayor = noise[0];
  noise.forEach((valor) => {
    if (valor > mayor) mayor = valor;
  });
  return mayor;
}

// Regla 5: veredicto del tap pendiente. Conmuta sobre `state.pendingVerify`,
// que es el CRITERIO del tap, no su origen: un `tapAt` grabado ancla en
// `baseResolution` como el fallback pero tiene evidencia como el template, asi
// que los dos ejes viajan separados (plan de overlay-config-mode, §Tap
// grabado). Un `pendingVerify` desconocido LANZA, igual que `anclaEnPantalla`
// con un source desconocido: el default en 'gone' seria fail-open para el tap a
// ciegas, justo lo que el resto de esta funcion evita.
//
// 'gone': el tap surtio efecto si el objetivo ya NO esta (ok ⇔ !hit).
//
// 'diff': el tap fue a ciegas, asi que solo se da por bueno si el frame
// siguiente cambio MUCHO mas que el ruido de fondo — `diff > noiseFactor *
// baseline`, estricto. Invertir la desigualdad, relajarla a `>=` o dar por
// bueno un caso sin datos deja el sistema fail-open: daria por cerrada una
// bolsa que sigue abierta y el bucle seguiria tapeando a ciegas. Por eso los
// cuatro casos sin evidencia (`no-baseline`, `no-diff`, `noise-saturated`,
// `below-noise`) son ok:false, nunca un ok por defecto.
function verificar(state, event, hit) {
  if (state.pendingVerify === 'gone') {
    return hit ? { ok: false, reason: 'visible' } : { ok: true, reason: 'gone' };
  }
  if (state.pendingVerify !== 'diff') {
    throw new Error('task-machine: pendingVerify desconocido: ' + state.pendingVerify);
  }
  const fv = state.cfg.fallbackVerify;
  const baseline = baselineDeRuido(state.noise, fv.minSamples);
  // Orden de los reasons: el del plan. Sin baseline no hay nada que comparar;
  // sin diff tampoco; y si el liston llega a 1 es inalcanzable por definicion
  // (diff es una fraccion de [0,1]), asi que el caso no es verificable.
  if (baseline === null) return { ok: false, reason: 'no-baseline' };
  if (event.diff === null || event.diff === undefined) return { ok: false, reason: 'no-diff' };
  const liston = fv.noiseFactor * baseline;
  if (liston >= 1) return { ok: false, reason: 'noise-saturated' };
  if (event.diff > liston) return { ok: true, reason: 'diff' };
  // Hay medida y no llega al liston: es un caso DISTINTO de no tener medida, y
  // el log tiene que poder separarlos. 'no-diff' significa «no hubo nada que
  // comparar» (frame perdido, o el primero de la serie); 'below-noise', «el
  // cambio observado no se distingue del ruido de fondo». Confundirlos en el
  // tuning del dispositivo lleva a tocar el parametro equivocado: el primero
  // se arregla con el ritmo de captura, el segundo con `noiseFactor`.
  return { ok: false, reason: 'below-noise' };
}

function initTarea(cfg, now) {
  return {
    cfg: cfg,
    phase: 'SCAN',
    taps: 0,
    // Indice del proximo paso de la secuencia. Vive aparte de `taps` a
    // proposito: `taps` es el contador que acota `maxTaps` y `paso` es una
    // posicion dentro de `cfg.tapSteps`. Confundirlos corrompe el contador en
    // silencio y `maxTaps` deja de acotar nada.
    paso: 0,
    misses: 0,
    startedAt: now,
    noise: [],
    pendingVerify: null,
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
  //
  // A mitad de secuencia no emite NI ESO. Un SLEEP no es una espera: el watcher
  // lo convierte en el proximo vencimiento, asi que el `scanIntervalMs` del
  // TICK reescribiria en silencio el hueco entre un paso y el siguiente — que
  // es justo de lo que depende que el paso acierte. Sin acciones, el
  // vencimiento que fijo el paso anterior sigue intacto y el paso espera su
  // `waitMs`, no el del escaneo.
  if (event.type === 'TICK') {
    if (state.phase === 'SEQUENCE') return { state: state, actions: [] };
    return { state: state, actions: [dormir] };
  }

  const cfg = state.cfg;
  const hit = esHit(event.match, cfg.threshold);

  // Regla 5: en COOLDOWN el FRAME es el verify del tap pendiente. No busca
  // objetivo, no emite TAP y no alimenta `noise`.
  if (state.phase === 'COOLDOWN') {
    const veredicto = verificar(state, event, hit);
    return {
      state: conCambios(state, {
        phase: 'SCAN',
        pendingVerify: null,
        lastVerify: veredicto,
        misses: veredicto.ok ? 0 : state.misses + 1,
      }),
      actions: [dormir],
    };
  }

  // La fase de secuencia: cada frame da UN paso mas, mientras el disparador
  // siga ahi.
  if (state.phase === 'SEQUENCE') {
    // Aborto por disparador ausente: los pasos que quedan serian ciegos sobre
    // una pantalla que ya cambio. Cuenta como FALLO, no como verify en verde —
    // de ahi el `misses + 1`, el mismo trato que un verify fallido en COOLDOWN.
    // La secuencia no se reanuda: vuelve a SCAN con el indice a cero, y el
    // disparador tendra que volver a aparecer.
    if (!hit) {
      return {
        state: conCambios(state, {
          phase: 'SCAN',
          paso: 0,
          pendingVerify: null,
          lastVerify: { ok: false, reason: 'sequence-aborted' },
          misses: state.misses + 1,
        }),
        actions: [dormir],
      };
    }
    return darPaso(state, state.paso, event.match);
  }

  // Reglas 3-4: el frame de SCAN decide entre tap y miss.
  const fallbackNow = !hit && cfg.fallback.enabled && state.misses >= cfg.fallbackAfterMisses;

  // Regla 3: con hit arranca la secuencia por su primer paso. Con UN solo paso
  // —el caso de `tapAt` y el de toda automatizacion de hoy— `darPaso` entra ya
  // en COOLDOWN y emite exactamente lo que emitia antes de que existiera esto.
  if (hit) return darPaso(state, 0, event.match);

  // Regla 3, tap a ciegas. El fallback NO recorre la secuencia, y no por
  // simplificar: sus pasos 2..N solo se dan mientras el disparador SIGUE
  // visible (el aborto de arriba), y el fallback es por definicion el caso en
  // que no se ve. Una secuencia a ciegas sobre una pantalla que no se observa
  // es el dedo fantasma que el repo evita, asi que el fallback sigue siendo lo
  // que era: UN tap, verificado por diff.
  if (fallbackNow) {
    const conVerify = cfg.verify !== 'none';
    return {
      // Un tap de fallback NO reinicia `misses` (si lo reiniciara, el fallback
      // se autoalimentaria y nunca llegaria a `maxConsecutiveMisses`).
      state: conCambios(state, {
        taps: state.taps + 1,
        phase: conVerify ? 'COOLDOWN' : 'SCAN',
        pendingVerify: conVerify ? 'diff' : null,
      }),
      actions: [
        // El fallback esta escrito en `baseResolution`, de ahi 'base'; es
        // `toTap` quien escala por `anchor.space`.
        { type: 'TAP', source: 'fallback', anchor: { x: cfg.fallback.x, y: cfg.fallback.y, space: 'base' } },
        { type: 'SLEEP', ms: cfg.cooldownMs },
      ],
    };
  }

  // Regla 4: SCAN sin tap. El diff observado alimenta la ventana de ruido, que
  // es la que da el baseline del verify de fallback (regla 5).
  return {
    state: conCambios(state, {
      misses: state.misses + 1,
      noise: event.diff === null || event.diff === undefined
        ? state.noise
        : ventana(state.noise, event.diff, cfg.fallbackVerify.window),
    }),
    actions: [dormir],
  };
}

module.exports = { init: initTarea, step: step, esHit: esHit };
