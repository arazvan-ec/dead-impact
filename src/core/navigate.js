'use strict';

// El planificador de «ir a <sitio>» (docs/plans/campamento-flows.md §PR-4b, entrega
// 4b-2): bucle cerrado, un paso corto cada vez. JS puro y un reductor, como
// `flow-machine`: `step(estado, observación, ahora)` devuelve el estado nuevo y UNA
// acción. Quien lo ejecuta (`src/autojs/go-to.js`) localiza, llama a `step`, anda
// lo que dice y repite; aquí no hay minimapa, ni gestos, ni relojes.
//
// Coordenadas de la referencia, como `minimap-locate`: la pantalla manda, así que
// ir hacia arriba es `y` NEGATIVA.
//
// Qué se midió en el móvil el 2026-11-27 (log del owner y `tools/sonda-minimapa.js`):
// 800 ms son ~23 px de minimapa en vertical y ~28 en horizontal (~30-35 ms/px), y
// la localización tiene ~1 px de ruido. De ahí `msPerPx`, la tolerancia de llegada
// y el umbral de «bloqueado»: ningún número de aquí se ha pensado en frío (los
// valores van en `settings.navigate`).
//
// Cuatro motivos de parada, que el owner lee en la burbuja:
//   llegado  → a ≤ `arrivePx` del sitio.
//   atascado → `maxBlocked` pasos seguidos sin avanzar lo esperado.
//   perdido  → `maxLost` localizaciones fallidas seguidas.
//   limite   → `maxSteps` pasos o `maxMs` de reloj. Es la red que garantiza que el
//              bucle acaba aunque todo lo anterior falle.
// (■ y la tecla de volumen son del ejecutor, no de la máquina.)
//
// Un paso «no avanzó» si lo andado en la dirección ordenada es menos de
// `blockedFraction` de lo esperado (`ms / msPerPx`). Se mide en la dirección que se
// ordenó, no hacia el sitio: un paso de lado que funciona es un éxito aunque no
// acerque. Tras un paso bloqueado se prueba de lado, alternando izquierda y
// derecha del rumbo al sitio. Si el de lado también se bloquea cambia de lado; si
// funciona se queda en ese lado, que es el que bordea el obstáculo, y vuelve a
// intentarlo en directo.

// init(destino, cfg, ahora) → estado. `destino` es `{x, y}`; `cfg`, `settings.navigate`.
function navInit(destino, cfg, ahora) {
  return {
    target: { x: destino.x, y: destino.y },
    cfg: cfg,
    startedAt: ahora,
    steps: 0,
    blocked: 0,
    lost: 0,
    // +1 izquierda del rumbo, -1 derecha. Empieza por la izquierda.
    side: 1,
    // El último paso ordenado, con desde dónde: se juzga al llegar la siguiente
    // posición. Es null antes del primero.
    last: null,
    phase: 'RUNNING',
    stop: null,
  };
}

function navAcotar(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

// Los ocho rumbos, en la palabra con que el owner los lee en el log. Pantalla:
// arriba es `dy` negativa.
const NAV_RUMBOS = ['derecha', 'abajo-derecha', 'abajo', 'abajo-izquierda',
  'izquierda', 'arriba-izquierda', 'arriba', 'arriba-derecha'];

// dirLabel({dx, dy}) → 'arriba', 'abajo-derecha'…
function navRumbo(dir) {
  const grados = Math.atan2(dir.dy, dir.dx) * 180 / Math.PI;
  const sector = Math.round(((grados + 360) % 360) / 45) % 8;
  return NAV_RUMBOS[sector];
}

function navParada(estado, reason, message) {
  const parado = Object.assign({}, estado, { phase: 'DONE', stop: { reason: reason, message: message } });
  return { state: parado, action: { type: 'STOP', reason: reason, message: message } };
}

function navTextoPos(p) {
  return '(' + p.x + ', ' + p.y + ')';
}

// Cuánto anduvo el último paso en la dirección que se le ordenó, en px.
function navAvance(last, pos) {
  return (pos.x - last.from.x) * last.dir.dx + (pos.y - last.from.y) * last.dir.dy;
}

// step(estado, obs, ahora) → {state, action}
//   obs: `{ok: true, x, y}` (la posición localizada) o `{ok: false}`.
//   action: `{type: 'WALK', dir: {dx, dy}, ms, kind: 'directo' | 'perpendicular',
//             from, dist}` | `{type: 'RELOCALIZE'}` (no anda: vuelve a mirar)
//         | `{type: 'STOP', reason, message}`.
// Llamarlo con la máquina ya parada devuelve el mismo STOP: no revive.
function navStep(estado, obs, ahora) {
  const cfg = estado.cfg;
  if (estado.phase === 'DONE') {
    return { state: estado, action: { type: 'STOP', reason: estado.stop.reason, message: estado.stop.message } };
  }

  if (!obs || obs.ok !== true) {
    const perdidas = estado.lost + 1;
    if (perdidas >= cfg.maxLost) {
      return navParada(estado, 'perdido', perdidas + ' localizaciones seguidas sin posición');
    }
    if (ahora - estado.startedAt >= cfg.maxMs) {
      return navParada(estado, 'limite', 'se acabó el tiempo (' + cfg.maxMs + ' ms)');
    }
    return { state: Object.assign({}, estado, { lost: perdidas }), action: { type: 'RELOCALIZE' } };
  }

  const pos = { x: obs.x, y: obs.y };
  const dx = estado.target.x - pos.x;
  const dy = estado.target.y - pos.y;
  const dist = Math.sqrt(dx * dx + dy * dy);
  if (dist <= cfg.arrivePx) {
    return navParada(estado, 'llegado', 'a ' + Math.round(dist * 10) / 10 + ' px del sitio, en ' + navTextoPos(pos));
  }

  // Lo que el último paso consiguió. Una localización fallida entre medias no
  // lo invalida: el desplazamiento se mide desde donde se ordenó el paso.
  let bloqueados = estado.blocked;
  let lado = estado.side;
  if (estado.last) {
    const esperado = estado.last.ms / cfg.msPerPx;
    // Un paso corto no se juzga: si se esperaba avanzar menos de `minJudgePx`,
    // el ~1 px de ruido de la localización podría hacerlo pasar por bloqueado
    // justo al llegar (la rampa de 100 ms al borde come la mitad de un paso de
    // 150 ms). Ni cuenta como bloqueado ni rompe una racha.
    if (esperado < cfg.minJudgePx) {
      // sin juicio: se deja todo como estaba
    } else if (navAvance(estado.last, pos) < esperado * cfg.blockedFraction) {
      bloqueados += 1;
      if (estado.last.kind === 'perpendicular') lado = -lado;
    } else {
      bloqueados = 0;
    }
  }
  if (bloqueados >= cfg.maxBlocked) {
    return navParada(estado, 'atascado', bloqueados + ' pasos seguidos sin avanzar, en ' + navTextoPos(pos));
  }

  if (estado.steps >= cfg.maxSteps) {
    return navParada(estado, 'limite', 'se llegó a ' + cfg.maxSteps + ' pasos, a ' + Math.round(dist) + ' px del sitio');
  }
  if (ahora - estado.startedAt >= cfg.maxMs) {
    return navParada(estado, 'limite', 'se acabó el tiempo (' + cfg.maxMs + ' ms), a ' + Math.round(dist) + ' px del sitio');
  }

  const rumbo = { dx: dx / dist, dy: dy / dist };
  const directo = bloqueados === 0;
  // A la izquierda de quien camina hacia `rumbo` (pantalla, y hacia abajo).
  const dir = directo ? rumbo : { dx: lado * rumbo.dy, dy: -lado * rumbo.dx };
  const ms = navAcotar(Math.round(dist * cfg.msPerPx), cfg.minStepMs, cfg.maxStepMs);
  const kind = directo ? 'directo' : 'perpendicular';
  const siguiente = Object.assign({}, estado, {
    steps: estado.steps + 1,
    blocked: bloqueados,
    lost: 0,
    side: lado,
    last: { from: pos, dir: dir, ms: ms, kind: kind },
  });
  return { state: siguiente, action: { type: 'WALK', dir: dir, ms: ms, kind: kind, from: pos, dist: dist } };
}

module.exports = { init: navInit, step: navStep, dirLabel: navRumbo };
