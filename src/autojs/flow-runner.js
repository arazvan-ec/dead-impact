'use strict';

// Corredor de flujos: el bucle que hace de un flujo (`docs/plans/campamento-flows.md`
// §Forma de los datos) algo que ocurre en el móvil. Es el hermano de
// `src/core/watcher.js` para la navegación con estado: el watcher mira N
// plantillas y cada una dispara por su cuenta; aquí hay UN flujo y UN nodo
// activo, y la máquina (`src/core/flow-machine.js`) dice qué reconocer y qué
// hacer. Este fichero solo hace de manos y ojos: captura, reconoce a los
// candidatos que la máquina pide, entrega el resultado y ejecuta los efectos.
//
// Vive en `src/autojs/` porque ejecuta `gesture`, `swipe` y `back`, que son
// globals de AutoJS6 (declarados en `aj6-int-automator.d.ts`). Todo lo demás
// llega inyectado desde `main.js`, que es el único que requiere entre
// directorios: la máquina, `screen`, `tapper`, `toTap` y `isHit`.
//
// Tres salvaguardas son suyas y de nadie más:
//
// 1. DUEÑO ÚNICO DE LOS TAPS. Mientras `run()` está dentro, `isActive()` es
//    true y el watcher reactivo no emite ni un tap (`watcher.deps.isPaused`).
//    Dos dueños pulsando a la vez es lo que el plan prohíbe. La bandera se alza
//    ANTES de nada y el corredor espera `flowSettleMs` antes del primer gesto,
//    para que la vuelta del watcher que ya estaba en vuelo termine.
// 2. ASENTAR ANTES DE MIRAR. Tras la acción de un nodo se espera
//    `flowSettleMs` antes de la siguiente captura: con un frame viejo, el
//    candidato que acaba de dejar de estar en pantalla se reconocería de nuevo
//    (la «Trampa» de PR-2).
// 3. PARAR YA. `isCancelled()` (■ y la tecla de bajar volumen de la burbuja)
//    se mira antes de cada captura y antes de cada efecto, y toda espera se
//    trocea en `flowKillPollMs`. Lo único que no se puede interrumpir es un
//    gesto ya empezado, y por eso `walk` tiene que ser corto.
//
// `dryRun` suprime tap, swipe, walk y back igual que en el watcher: se loguean
// como SIMULADO con su motivo y no se ejecutan.

// El panel de rutas (`route-pad.js`) camina por la MISMA puerta: `walk(dir, ms)`
// es el gesto de un nodo `walk` con su `dryRun`, y no hay una segunda
// implementación del joystick.
//
// createFlowRunner(deps) -> {run, isActive, walk, walkSession}
// deps: machine, screen, tapper, toTap, isHit, settings, clock, sleep, log,
//       publish, isCancelled, rng.
function createFlowRunner(deps) {
  const machine = deps.machine;
  const screen = deps.screen;
  const tapper = deps.tapper;
  const toTap = deps.toTap;
  const isHit = deps.isHit;
  const settings = deps.settings;
  const clock = deps.clock;
  const sleep = deps.sleep;
  const log = deps.log;
  const publish = deps.publish;
  const isCancelled = deps.isCancelled;
  const rng = deps.rng;
  // `trazoDeJoystick` de `src/core/joystick-trazo.js`: la forma del gesto que
  // MUEVE al personaje (medida en el móvil). Llega inyectada desde `main.js`.
  const trazoDeJoystick = deps.trazoDeJoystick;

  let activo = false;

  // El `id` con que el log y `[flujo …]` nombran un paso del panel de rutas.
  const ID_DE_LOG_DEL_PANEL = 'grabador-de-rutas';
  // El de los pasos de «ir a <sitio>» (`go-to.js`).
  const ID_DE_LOG_DE_IR_A = 'ir-a';

  // Pausa troceada: una espera larga (`waitMs`, el asentado) no puede retrasar
  // la parada más de `flowKillPollMs`.
  function dormir(ms) {
    let resto = ms;
    while (resto > 0) {
      if (isCancelled()) return;
      const trozo = resto > settings.flowKillPollMs ? settings.flowKillPollMs : resto;
      sleep(trozo);
      resto -= trozo;
    }
  }

  // El gesto «de verdad» pasa por una sola puerta con dos llaves, como en el
  // watcher: el `dryRun` global lo suprime y se registra igualmente con su
  // motivo. `accion` devuelve si Android completó el gesto (`gesture` da
  // `false` si se cancela, por ejemplo porque el owner toca la pantalla).
  // Devuelve true solo si el gesto se ejecutó Y se completó.
  function ejecutar(flowId, tipo, detalle, accion) {
    const real = settings.dryRun === false;
    const completado = real ? accion() === true : false;
    const conResultado = Object.assign({}, detalle, real ? { completed: completado } : {});
    log({ kind: 'flow-action', id: flowId, action: tipo, dryRun: !real, detail: conResultado });
    return real && completado;
  }

  // El caminar, que es de un nodo `walk`, de cada paso de una ruta y del panel
  // de rutas: el trazo del joystick, el `gesture` y el `dryRun`, en un solo
  // sitio. El trazo lleva el dedo al borde en `flowJoystickRampMs` y lo MANTIENE
  // el resto del paso: el arrastre lento de centro a borde no movía al
  // personaje (sonda del 2026-11-26). Devuelve si el gesto se completó.
  function caminar(flowId, dir, ms) {
    const joystick = settings.flowJoystick;
    const trazo = trazoDeJoystick(joystick.center, dir, joystick.radius, ms, settings.flowJoystickRampMs);
    const detalle = { from: trazo.puntos[0], to: trazo.puntos[1], ms: ms };
    return ejecutar(flowId, 'WALK', detalle, () => gesture.apply(null, [trazo.ms].concat(trazo.puntos)));
  }

  function aplicar(flow, efecto, ctx) {
    if (efecto.type === 'NODE') {
      ctx.nodo = efecto.id;
      log({ kind: 'flow-node', id: flow.id, node: efecto.id, steps: ctx.state.steps });
      publish({ kind: 'node', id: flow.id, title: flow.title, node: efecto.id, steps: ctx.state.steps });
      return;
    }
    if (efecto.type === 'SLEEP') {
      dormir(efecto.ms);
      return;
    }
    if (efecto.type === 'STOP') return;
    if (efecto.type === 'TAP') {
      // Los puntos de un flujo están en píxeles del dispositivo (el match ya lo
      // está), así que el ancla es `device` y no se escala. El jitter y la
      // duración salen de `toTap`, igual que en el watcher.
      const punto = efecto.at === 'match' ? efecto.match.point : efecto.at;
      const tap = toTap({
        source: efecto.at === 'match' ? 'template' : 'flow',
        anchor: { x: punto.x, y: punto.y, space: 'device' },
        baseRes: ctx.deviceRes,
        deviceRes: ctx.deviceRes,
        jitterPx: settings.jitterPx,
        tapDurationMs: settings.tapDurationMs,
        rng: rng,
      });
      ejecutar(flow.id, 'TAP', { point: tap.point, durationMs: tap.durationMs }, () => { tapper.tap(tap); return true; });
      return;
    }
    if (efecto.type === 'SWIPE') {
      ejecutar(flow.id, 'SWIPE', { from: efecto.from, to: efecto.to, ms: efecto.ms },
        () => swipe(efecto.from.x, efecto.from.y, efecto.to.x, efecto.to.y, efecto.ms));
      return;
    }
    if (efecto.type === 'WALK') {
      caminar(flow.id, efecto.dir, efecto.ms);
      return;
    }
    if (efecto.type === 'BACK') {
      ejecutar(flow.id, 'BACK', {}, () => back());
      return;
    }
    throw new Error('flow-runner: efecto desconocido: ' + efecto.type);
  }

  // Fail-closed antes de empezar: `flow-validate` acepta `features` (PR-6 lo
  // cablea) y este corredor todavía no sabe reconocerlo. Un
  // nodo que nunca se reconoce acabaría en su timeout y pulsando el rescate, que
  // es justo lo que no se quiere de un flujo que ni siquiera puede mirar.
  //
  // Lo mismo con una acción `route` sin resolver: la máquina lanzaría al entrar
  // en ese nodo, con los gestos de los anteriores ya hechos.
  function comprobar(flow, reconocedores) {
    const problemas = [];
    Object.keys(flow.nodes).forEach((id) => {
      if (flow.nodes[id].action.kind === 'route') {
        problemas.push('el nodo "' + id + '" tiene la ruta "' + flow.nodes[id].action.route + '" sin resolver');
      }
      const recognize = flow.nodes[id].recognize;
      if (recognize.kind === 'features') {
        problemas.push('el nodo "' + id + '" usa recognize "' + recognize.kind + '", aún sin cablear');
      }
      if (recognize.kind === 'template' && !reconocedores[recognize.target]) {
        problemas.push('el nodo "' + id + '" no tiene reconocedor para el target "' + recognize.target + '"');
      }
    });
    return problemas;
  }

  // Reconoce a los candidatos EN ORDEN y para en el primer acierto: la máquina
  // elige el primero de `next` que acierte, así que mirar los siguientes sería
  // pagar matches que no cambian el resultado. Un `always` corta el recorrido
  // por la misma razón (la máquina lo entra sin mirar `hits`).
  function reconocer(flow, ids, frame, reconocedores) {
    const hits = {};
    for (let i = 0; i < ids.length; i += 1) {
      const id = ids[i];
      const recognize = flow.nodes[id].recognize;
      if (recognize.kind === 'always') break;
      if (recognize.kind === 'text') {
        // La región de un nodo `text` ya está en píxeles del dispositivo (los
        // flujos no tienen baseResolution), y el acierto es similarity 1.
        const encontrado = screen.matchText(frame, recognize.text, recognize.region);
        if (encontrado) log({ kind: 'flow-match', id: flow.id, node: id, text: encontrado.text, point: encontrado.point });
        if (isHit(encontrado, 1)) {
          hits[id] = encontrado;
          break;
        }
        continue;
      }
      const reconocedor = reconocedores[recognize.target];
      const match = screen.match(frame, { template: reconocedor.template }, reconocedor.region);
      if (match) log({ kind: 'flow-match', id: flow.id, node: id, similarity: match.similarity, point: match.point });
      if (isHit(match, reconocedor.threshold)) {
        hits[id] = match;
        break;
      }
    }
    return hits;
  }

  function hayQueMirar(flow, ids) {
    return ids.some((id) => flow.nodes[id].recognize.kind !== 'always');
  }

  // run({flow, recognizers, deviceRes}) -> {stop: {reason, message?}, steps,
  //   elapsedMs, laps, meanLapMs}
  //
  // `recognizers`: `{[targetId]: {template, threshold, region}}`, con la región
  // ya escalada al dispositivo y el umbral ya resuelto. Lo construye `main.js`
  // con `effective()` y `scaleRect`, una vez por run: aquí no hay política.
  //
  // NUNCA lanza: un error de dentro es un motivo de parada más (`error`), dicho
  // en el log y en la burbuja. Lo que sí garantiza es soltar la bandera de
  // `isActive` pase lo que pase, o el watcher se quedaría pausado para siempre.
  function run(opciones) {
    const flow = opciones.flow;
    const reconocedores = opciones.recognizers || {};
    const ctx = { deviceRes: opciones.deviceRes, state: null, nodo: null };
    const inicio = clock.now();
    let vueltas = 0;
    let msDeVueltas = 0;
    let cortado = false;

    function resultado(reason, message) {
      const stop = { reason: reason };
      if (message !== undefined) stop.message = message;
      const salida = {
        stop: stop,
        steps: ctx.state ? ctx.state.steps : 0,
        elapsedMs: clock.now() - inicio,
        laps: vueltas,
        meanLapMs: vueltas > 0 ? Math.round(msDeVueltas / vueltas) : 0,
      };
      log({ kind: 'flow-stop', id: flow.id, reason: reason, message: message, steps: salida.steps,
        elapsedMs: salida.elapsedMs, laps: salida.laps, meanLapMs: salida.meanLapMs });
      publish({ kind: 'stop', id: flow.id, title: flow.title, reason: reason, node: ctx.nodo });
      return salida;
    }

    activo = true;
    try {
      const problemas = comprobar(flow, reconocedores);
      if (problemas.length > 0) {
        problemas.forEach((problema) => { log('flow-runner: ' + problema); });
        return resultado('unsupported', problemas.join('; '));
      }

      // El watcher puede estar a media vuelta cuando se alza la bandera: la
      // espera deja que acabe antes del primer gesto del flujo.
      dormir(settings.flowSettleMs);

      ctx.state = machine.init(flow, clock.now());
      for (;;) {
        // KILL ANTES que cualquier captura: es lo que hace que ■ o bajar el
        // volumen paren en la vuelta en curso y no en la siguiente.
        let evento;
        const ids = machine.candidates(ctx.state);
        if (ids.length === 0) break;

        if (isCancelled()) {
          evento = { type: 'KILL' };
        } else {
          // Sin frame, TICK: ni miss ni acierto, solo corre el reloj. Con
          // solo `always` en la lista no hace falta frame para entrar.
          if (hayQueMirar(flow, ids)) {
            // Una «vuelta» es captura + matches: es lo que el Perf de PR-2
            // compara con la base del watcher, así que las que no capturan no
            // cuentan.
            const t0 = clock.now();
            const frame = screen.capture();
            evento = frame ? { type: 'FRAME', hits: reconocer(flow, ids, frame, reconocedores) } : { type: 'TICK' };
            vueltas += 1;
            msDeVueltas += clock.now() - t0;
            if (settings.logEveryFrames && vueltas % settings.logEveryFrames === 0) {
              log({ kind: 'flow-heartbeat', id: flow.id, laps: vueltas, meanLapMs: Math.round(msDeVueltas / vueltas) });
            }
          } else {
            evento = { type: 'TICK' };
          }
        }

        const salida = machine.step(ctx.state, evento, clock.now());
        ctx.state = salida.state;

        let hizoAlgo = false;
        for (let i = 0; i < salida.effects.length; i += 1) {
          const efecto = salida.effects[i];
          // Un flujo parado no remata sus efectos: tras ■ no puede caer ni un
          // tap más de la lista que ya estaba calculada. El STOP sí se aplica,
          // que es el que dice por qué se paró.
          if (efecto.type !== 'STOP' && efecto.type !== 'NODE' && isCancelled()) {
            // Un nodo terminal con una ruta larga ya está en DONE para la
            // máquina, pero si ■ cortó sus pasos no «terminó»: se dice killed.
            cortado = true;
            break;
          }
          aplicar(flow, efecto, ctx);
          if (efecto.type !== 'NODE' && efecto.type !== 'STOP') hizoAlgo = true;
        }

        if (ctx.state.phase === 'DONE') break;

        // Asentar tras actuar; si no hubo nada que hacer, el ritmo normal de
        // escaneo — no tiene sentido capturar en bucle cerrado.
        dormir(hizoAlgo ? settings.flowSettleMs : settings.scanIntervalMs);
      }
      if (cortado) return resultado('killed');
      return resultado(ctx.state.stop ? ctx.state.stop.reason : 'done');
    } catch (error) {
      log('flow-runner: error en "' + flow.id + '": ' + error.message);
      return resultado('error', error.message);
    } finally {
      activo = false;
    }
  }

  // walk(dir, ms) -> boolean: un solo paso de joystick pedido desde fuera de un
  // flujo (el panel de rutas). Devuelve si el gesto se ejecutó: con `dryRun`
  // encendido se registra como SIMULADO y devuelve false, y con un flujo en
  // marcha se niega (dos dueños de los gestos a la vez es lo que se prohíbe).
  // Mientras dura el gesto el corredor es el dueño, así que el watcher se pausa
  // por la misma vía (`isActive`).
  function walk(dir, ms) {
    if (activo) {
      log('flow-runner: walk rechazado, hay un flujo en marcha');
      return false;
    }
    activo = true;
    try {
      return caminar(ID_DE_LOG_DEL_PANEL, dir, ms);
    } finally {
      activo = false;
    }
  }

  // walkSession(fn) -> boolean: dueño de los gestos durante TODO un bucle de
  // caminar (`ir a` de `src/autojs/go-to.js`), no solo durante un paso. Entre un
  // paso y el siguiente el bucle captura y localiza; con `walk` suelto el
  // corredor soltaría la bandera en cada hueco y el watcher reactivo podría
  // pulsar justo ahí. `fn` recibe `caminar(dir, ms)`, el MISMO gesto que `walk`
  // (con su `dryRun`), y no vuelve a pedir la bandera. Devuelve false, sin
  // llamar a `fn`, si ya hay un dueño. Suelta la bandera pase lo que pase.
  function walkSession(fn) {
    if (activo) {
      log('flow-runner: walkSession rechazada, hay un flujo en marcha');
      return false;
    }
    activo = true;
    try {
      // Igual que `run`: el watcher puede estar a media vuelta al alzarse la
      // bandera, y el primer gesto espera a que acabe.
      dormir(settings.flowSettleMs);
      fn(function (dir, ms) { return caminar(ID_DE_LOG_DE_IR_A, dir, ms); });
      return true;
    } finally {
      activo = false;
    }
  }

  return { run: run, isActive: function () { return activo; }, walk: walk, walkSession: walkSession };
}

module.exports = { createFlowRunner: createFlowRunner };
