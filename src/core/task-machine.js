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

// Regla 3: hit = hay candidato y su similitud alcanza el umbral del target. El
// umbral lo aplica la maquina, no el motor de match (que devuelve el mejor
// candidato con un suelo interno).
function esHit(match, threshold) {
  return !!match && match.similarity >= threshold;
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

// Regla 5: veredicto del tap pendiente.
//
// Template: el tap surtio efecto si el objetivo ya NO esta (ok ⇔ !hit).
//
// Fallback: el tap fue a ciegas, asi que solo se da por bueno si el frame
// siguiente cambio MUCHO mas que el ruido de fondo — `diff > noiseFactor *
// baseline`, estricto. Invertir la desigualdad, relajarla a `>=` o dar por
// bueno un caso sin datos deja el sistema fail-open: daria por cerrada una
// bolsa que sigue abierta y el bucle seguiria tapeando a ciegas. Por eso los
// cuatro casos sin evidencia (`no-baseline`, `no-diff`, `noise-saturated`,
// `below-noise`) son ok:false, nunca un ok por defecto.
function verificar(state, event, hit) {
  if (state.pendingSource === 'template') {
    return hit ? { ok: false, reason: 'visible' } : { ok: true, reason: 'gone' };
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

  const cfg = state.cfg;
  const hit = esHit(event.match, cfg.threshold);

  // Regla 5: en COOLDOWN el FRAME es el verify del tap pendiente. No busca
  // objetivo, no emite TAP y no alimenta `noise`.
  if (state.phase === 'COOLDOWN') {
    const veredicto = verificar(state, event, hit);
    return {
      state: conCambios(state, {
        phase: 'SCAN',
        pendingSource: null,
        lastVerify: veredicto,
        misses: veredicto.ok ? 0 : state.misses + 1,
      }),
      actions: [dormir],
    };
  }

  // Reglas 3-4: el frame de SCAN decide entre tap y miss.
  const fallbackNow = !hit && cfg.fallback.enabled && state.misses >= cfg.fallbackAfterMisses;

  if (hit || fallbackNow) {
    const source = hit ? 'template' : 'fallback';
    // Regla 3: el ancla del template son px NATIVOS (llegan del match y no se
    // escalan); la del fallback esta en baseResolution y la escala `toTap`.
    const anchor = hit
      ? { x: event.match.point.x, y: event.match.point.y }
      : { x: cfg.fallback.x, y: cfg.fallback.y };
    const conVerify = cfg.verify !== 'none';
    return {
      // Un hit reinicia `misses`; un tap de fallback NO lo toca (si lo
      // reiniciara, el fallback se autoalimentaria y nunca llegaria a
      // `maxConsecutiveMisses`).
      state: conCambios(state, {
        misses: hit ? 0 : state.misses,
        taps: state.taps + 1,
        phase: conVerify ? 'COOLDOWN' : 'SCAN',
        pendingSource: conVerify ? source : null,
      }),
      actions: [
        { type: 'TAP', source: source, anchor: anchor },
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

module.exports = { init: init, step: step };
