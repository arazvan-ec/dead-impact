'use strict';

// Bucle multi-automatización: vigila a la vez todas las automatizaciones con
// detector encendido. Es el hermano de `src/runner.js`, no su sustituto — el
// runner sigue siendo la red del camino N=1 — y como él no requiere NADA:
// máquina, toTap, pantalla, tapper, reloj, log y publish llegan inyectados, y
// por eso se prueba entero en Node con dobles.
//
// Tampoco decide política: si un frame es hit, si toca el fallback y si el
// verify salió bien es del task-machine. Lo que sí es suyo, y el runner no
// tenía, es el ARBITRAJE entre automatizaciones: quién consume el único tap del
// frame y quién está vencida en cada vuelta.
//
// El contrato —reglas 1 a 9, en ese orden— está en
// `docs/flywheel-legacy/specs/overlay-config-mode.plan.md` §`src/core/watcher.js`.
// `main.js` resuelve `effective` + `scaleRect` UNA vez por id y los inyecta ya
// listos en `automations: [{id, cfg, regionDev}]`; `deviceRes` es único para
// todo el run y por eso va en la raíz.

function createWatcher(deps) {
  const machine = deps.machine;
  const toTap = deps.toTap;
  const automations = deps.automations || [];
  const deviceRes = deps.deviceRes;
  const settings = deps.settings;
  const screen = deps.screen;
  const tapper = deps.tapper;
  const clock = deps.clock;
  const sleep = deps.sleep;
  const log = deps.log;
  const rng = deps.rng;
  const isCancelled = deps.isCancelled;
  // Opcional. `true` mientras un flujo (`src/autojs/flow-runner.js`) es el dueño
  // de los taps: el watcher no captura ni pulsa hasta que vuelva a ser `false`.
  const isPaused = deps.isPaused;
  const publish = deps.publish;

  // El veredicto del verify se compara por VALOR: la máquina devuelve un objeto
  // nuevo en cada paso, así que por referencia se registraria un cambio en cada
  // verify y el log dejaria de ser legible. Igual que en `runner.js`, pero por
  // id.
  function cambioDeVerify(anterior, actual) {
    if (!actual) return false;
    if (!anterior) return true;
    return anterior.ok !== actual.ok || anterior.reason !== actual.reason;
  }

  function tieneTap(actions) {
    for (let i = 0; i < actions.length; i += 1) {
      if (actions[i].type === 'TAP') return true;
    }
    return false;
  }

  // Lo unico que `screen.match` lee del target es su plantilla. Se construye el
  // descriptor UNA vez por id —no por frame— y se falla aqui si falta: es la
  // nota 4 de `close-loot-bag.plan.md` §Notas de contrato resueltas, que se
  // pago con «el unico acoplamiento que solo habria fallado en el movil». Con N
  // automatizaciones el riesgo es N veces mayor, y las `off` entran tambien: el
  // panel puede encenderlas en mitad del run y entonces ya no habria donde
  // fallar.
  const descriptores = {};
  automations.forEach((automation) => {
    const cfg = automation.cfg;
    if (!cfg || typeof cfg.template !== 'string') {
      throw new Error('watcher: cfg.template ausente en ' + automation.id
        + ' — screen.match no tiene plantilla que buscar');
    }
    descriptores[automation.id] = { template: cfg.template };
  });

  function run() {
    const startedAt = clock.now();

    // Un state por id, TODAS incluidas: una `off` puede encenderse desde el
    // panel en mitad del run, y `init` es un reducer puro sobre un objeto
    // pequeño. El `mode` se relee de `cfg` en cada vuelta por lo mismo.
    const estados = {};
    // `detections` es contador del WATCHER, no de la máquina: la máquina no
    // sabe que existe el modo `detect`. `nextDueAt` es el ritmo POR
    // automatización (A2-D4) y arranca vencido para todas.
    const detecciones = {};
    const nextDueAt = {};
    const prev = {};
    const verifyRegistrado = {};
    const faseAnterior = {};
    const modoAnterior = {};
    automations.forEach((automation) => {
      const id = automation.id;
      estados[id] = machine.init(automation.cfg, startedAt);
      detecciones[id] = 0;
      nextDueAt[id] = startedAt;
      prev[id] = null;
      verifyRegistrado[id] = null;
      faseAnterior[id] = estados[id].phase;
      modoAnterior[id] = automation.cfg.mode;
    });

    let frames = 0;
    let ultimaPublicacion = null;
    // Para loguear la pausa al empezar y al acabar, no en cada vuelta.
    let enPausa = false;

    // Regla 9: las transiciones —TAP, verify, STOP, cambio de fase o de modo—
    // publican SIEMPRE; `statusRefreshMs` solo limita el refresco que no es
    // transición (la similarity, que cambia cada frame). Al revés se tragaría
    // un TAP que cayera dentro de la ventana. La marca de tiempo sale del
    // reloj inyectado: el throttle es puro y testeable.
    function publicar(automation, now, kind, extra, esTransicion) {
      if (!esTransicion && ultimaPublicacion !== null
          && now - ultimaPublicacion < settings.statusRefreshMs) {
        return;
      }
      ultimaPublicacion = now;
      const state = estados[automation.id];
      const estado = {
        at: now,
        id: automation.id,
        kind: kind,
        name: automation.cfg.name,
        mode: automation.cfg.mode,
        phase: state.phase,
        taps: state.taps,
        misses: state.misses,
        detections: detecciones[automation.id],
        verify: state.lastVerify,
        stop: state.stop,
      };
      Object.keys(extra || {}).forEach((clave) => {
        estado[clave] = extra[clave];
      });
      publish(estado);
    }

    // Regla 8: el bucle duerme UNA vez por vuelta, hasta el vencimiento más
    // próximo, acotado a `[0, idleIntervalMs]`. La cota es lo que mantiene ■ y
    // `maxRuntimeMs` respondiendo aunque un `cooldownMs` sea largo: se
    // despierta, no hay nada vencido y vuelve a dormir por 3c.
    function esperaHasta(conjunto, now) {
      let proximo = nextDueAt[conjunto[0].id];
      conjunto.forEach((automation) => {
        if (nextDueAt[automation.id] < proximo) proximo = nextDueAt[automation.id];
      });
      const espera = proximo - now;
      if (espera < 0) return 0;
      return espera > settings.idleIntervalMs ? settings.idleIntervalMs : espera;
    }

    function resultado(reason) {
      const byId = {};
      automations.forEach((automation) => {
        const state = estados[automation.id];
        byId[automation.id] = {
          taps: state.taps,
          misses: state.misses,
          detections: detecciones[automation.id],
          stop: state.stop,
        };
      });
      return {
        byId: byId,
        stop: { reason: reason },
        elapsedMs: clock.now() - startedAt,
      };
    }

    function totalDe(campo) {
      let suma = 0;
      automations.forEach((automation) => {
        suma += estados[automation.id][campo];
      });
      return suma;
    }

    function pararGlobal(reason) {
      log({ kind: 'stop', reason: reason });
      return resultado(reason);
    }

    for (;;) {
      const now = clock.now();

      // Regla 1: la cancelación es del usuario (■ de la burbuja), no de ninguna
      // máquina: no tiene stop propio y se consulta antes de pagar una captura.
      if (isCancelled && isCancelled()) return pararGlobal('user');

      // Regla 2: cota global del run, distinta del `stops.maxRuntimeMs` que
      // cada cfg aplica a SU máquina y que solo apaga esa automatización.
      if (now - startedAt >= settings.stops.maxRuntimeMs) {
        return pararGlobal('maxRuntimeMs');
      }

      // Regla 2 bis, PAUSA: mientras un flujo corre, el watcher no pulsa. Dos
      // dueños pulsando a la vez es lo que el plan de flujos prohíbe, y la única
      // forma de que no ocurra es que uno de los dos no mire: ni captura, ni
      // match, ni `step` — la máquina no avanza, así que lo que dejó a medias
      // (una secuencia) se encuentra al volver con el disparador ausente y se
      // aborta sola, en vez de pulsar a ciegas. Va DESPUÉS de las reglas 1 y 2: ■
      // y la cota global siguen valiendo en pausa. Se duerme `idleIntervalMs`,
      // que es también lo que tarda en reanudar tras acabar el flujo.
      if (isPaused && isPaused()) {
        if (!enPausa) {
          enPausa = true;
          log({ kind: 'pause', paused: true });
        }
        sleep(settings.idleIntervalMs);
        continue;
      }
      if (enPausa) {
        enPausa = false;
        log({ kind: 'pause', paused: false });
      }

      // Regla 3: dos reglas independientes y TOTALES, para que el caso mixto
      // —unas en `off`, el resto ya DONE— no se quede sin definir.
      const encendidas = automations.filter((a) => a.cfg.mode !== 'off');
      const habilitadas = encendidas.filter((a) => estados[a.id].phase !== 'DONE');

      // 3a: que la máquina de una automatización emita STOP apaga ESA
      // automatización, no el bucle; el bucle para cuando no queda ninguna
      // encendida por atender. Con todas en `off` no hay all-done: no ha
      // terminado nada, se espera a que el panel encienda alguna.
      if (encendidas.length > 0 && habilitadas.length === 0) {
        return pararGlobal('all-done');
      }

      // 3b: sin detectores encendidos no se captura pantalla (optimización del
      // spec): la captura es lo que domina el coste del frame.
      if (habilitadas.length === 0) {
        sleep(settings.idleIntervalMs);
        continue;
      }

      // 3c: el ritmo es POR automatización (A2-D4). Si no hay ninguna vencida
      // tampoco se captura: el `cooldownMs` de una no retrasa el
      // `scanIntervalMs` de otra.
      const vencidas = habilitadas.filter((a) => now >= nextDueAt[a.id]);
      if (vencidas.length === 0) {
        sleep(esperaHasta(habilitadas, now));
        continue;
      }

      // Regla 4: UNA captura por vuelta, para todas las vencidas. Sin frame,
      // TICK a cada vencida — en los dos modos, porque `detect` corre la misma
      // máquina (A2-D1).
      frames += 1;
      const frame = screen.capture();

      // Regla 2 bis, otra vez: la captura es lo lento de la vuelta, y un flujo
      // puede haber arrancado mientras tanto. Sin esta segunda mirada el frame
      // ya capturado acabaría en un tap con el flujo ya dueño de la pantalla. La
      // vuelta siguiente cae en la pausa de arriba.
      if (isPaused && isPaused()) continue;

      // Regla 6: un TAP por frame. El slot lo consumen SOLO las de `act`.
      let slotGastado = false;

      // Regla 6 bis, ADYACENCIA: quien esta a mitad de secuencia se queda el
      // slot de este frame. Es la UNICA regla que este spec anade al arbitro, y
      // la anade porque sin ella la adyacencia seria una casualidad:
      // `slotGastado` se declara DENTRO de cada vuelta, asi que entre el paso 1
      // y el paso 2 de una secuencia otra automatizacion en `act` con hit puede
      // llevarse el tap del frame. Una secuencia que promete orden y entrega
      // «Crear → lo que gane ese frame → Cerrar» no resuelve nada.
      //
      // Se busca entre las HABILITADAS y no entre las vencidas: la que esta a
      // mitad de secuencia normalmente NO vence en este frame —esta esperando
      // el `waitMs` de su paso siguiente— y ese es justo el hueco que hay que
      // cerrar. Mirar solo las vencidas dejaria la regla sin efecto.
      //
      // Reserva solo la de `act`: una en `detect` calcula el tap y lo loguea
      // sin ejecutarlo, asi que no consume el slot (A2-D2) y reservarlo la
      // convertiria en un freno para las demas sin llegar a pulsar nada.
      //
      // A lo sumo hay una a mitad de secuencia, y lo garantiza esta misma
      // regla: para empezar una hay que consumir el slot, y mientras otra la
      // tiene reservado nadie lo consigue. Se coge la primera de todas formas,
      // para que la vuelta sea determinista pase lo que pase.
      let duenoDelSlot = null;
      for (let h = 0; h < habilitadas.length; h += 1) {
        const enCurso = habilitadas[h];
        if (enCurso.cfg.mode === 'act' && estados[enCurso.id].phase === 'SEQUENCE') {
          duenoDelSlot = enCurso.id;
          break;
        }
      }

      for (let v = 0; v < vencidas.length; v += 1) {
        const automation = vencidas[v];
        const id = automation.id;
        const cfg = automation.cfg;
        let event;

        if (!frame) {
          // Frame perdido: TICK. No es un miss — no hubo observación que contar.
          event = { type: 'TICK' };
        } else {
          // Regla 5: match y step, SIN ramificar por modo (A2-D1).
          const match = screen.match(frame, descriptores[id], automation.regionDev);
          // El diff cuesta una llamada Java por frame: solo se paga —y solo se
          // retiene `prev`— si el fallback está habilitado y su verify lo va a
          // necesitar.
          const diff = cfg.fallback.enabled
            ? screen.regionDiff(prev[id], frame, automation.regionDev)
            : null;
          prev[id] = cfg.fallback.enabled ? frame : null;
          event = { type: 'FRAME', match: match, diff: diff };
          if (match) {
            log({ kind: 'match', id: id, similarity: match.similarity, point: match.point });
          }
          // El predicado de hit es de la máquina: repetir aquí
          // `similarity >= cfg.threshold` pondría una segunda copia de una
          // política que `task-machine` declara suya.
          if (machine.esHit(match, cfg.threshold)) {
            detecciones[id] += 1;
            publicar(automation, now, 'match', { similarity: match.similarity }, false);
          }
        }

        const salida = machine.step(estados[id], event, now);

        // Regla 6: para la segunda de `act` que emita TAP en el mismo frame, la
        // salida se DESCARTA ENTERA — no se aplica el state. `step` es puro, así
        // que descartar es exacto: aplicar «el state menos el tap» dejaría los
        // contadores derivando sin que nada falle. Una en `detect` que emita TAP
        // no entra aquí: no consume el slot (A2-D2) y sí avanza su state.
        // El slot esta fuera de su alcance por dos motivos distintos: ya lo
        // gasto otra en este frame, o lo tiene reservado una secuencia en
        // curso. En los dos casos la salida se DESCARTA ENTERA —`step` es puro,
        // asi que descartar es exacto; aplicar «el state menos el tap» dejaria
        // los contadores derivando sin que nada falle—, y en los dos la
        // reserva se suelta sola: en la vuelta siguiente a que la secuencia
        // acabe, pare o aborte, su fase ya no es SEQUENCE.
        const reservadoPorOtra = duenoDelSlot !== null && duenoDelSlot !== id;
        if ((slotGastado || reservadoPorOtra) && cfg.mode === 'act' && tieneTap(salida.actions)) continue;

        estados[id] = salida.state;

        for (let i = 0; i < salida.actions.length; i += 1) {
          const action = salida.actions[i];
          if (action.type === 'TAP') {
            const tap = toTap({
              source: action.source,
              anchor: action.anchor,
              // El ancla grabada está en la `baseResolution` DEL MÓVIL que la
              // grabó, que viaja en la entrada; no en la global de settings.
              baseRes: cfg.baseResolution,
              deviceRes: deviceRes,
              jitterPx: settings.jitterPx,
              tapDurationMs: settings.tapDurationMs,
              rng: rng,
            });
            // El slot lo consume `act` lo ejecute o no el `dryRun` global: así
            // `dryRun` sigue siendo una simulación fiel de lo que pasaría sin
            // él. Un tap suprimido en `detect` no lo consume (A2-D2).
            if (cfg.mode === 'act') slotGastado = true;
            // Regla 7: la puerta del gesto tiene DOS llaves. La primera es el
            // `dryRun` por automatización (A2-D1: `detect` calcula el tap y lo
            // loguea sin ejecutarlo); la segunda, el interruptor maestro, igual
            // que en `runner.js:107-113`. Cualquiera de las dos suprime el
            // gesto y registra igualmente el tap resuelto, con su motivo.
            const real = cfg.mode === 'act' && !settings.dryRun;
            const motivo = cfg.mode !== 'act' ? 'mode' : 'dryRun';
            if (real) tapper.tap(tap);
            log({
              kind: 'tap',
              id: id,
              dryRun: !real,
              suppressedBy: real ? null : motivo,
              source: action.source,
              tap: tap,
            });
            const supresion = real ? null : motivo;
            publicar(automation, now, 'tap', { tap: tap, suppressedBy: supresion }, true);
          } else if (action.type === 'SLEEP') {
            // Regla 8: un SLEEP es un VENCIMIENTO, no una espera. Dormir aquí
            // el máximo de lo emitido dejaría que la que acaba de pulsar
            // (`cooldownMs`) frenase a las que solo escanean
            // (`scanIntervalMs`), que perderían una vuelta cada vez.
            nextDueAt[id] = now + action.ms;
          } else if (action.type === 'STOP') {
            // El STOP de una máquina apaga ESA automatización, no el bucle: lo
            // recoge la regla 3a cuando ya no queda ninguna encendida viva.
            log({ kind: 'stop', id: id, reason: action.reason });
            publicar(automation, now, 'stop', { reason: action.reason }, true);
          }
        }

        if (cambioDeVerify(verifyRegistrado[id], estados[id].lastVerify)) {
          verifyRegistrado[id] = estados[id].lastVerify;
          log({ kind: 'verify', id: id, verify: estados[id].lastVerify });
          publicar(automation, now, 'verify', {}, true);
        }
        if (estados[id].phase !== faseAnterior[id] || cfg.mode !== modoAnterior[id]) {
          faseAnterior[id] = estados[id].phase;
          modoAnterior[id] = cfg.mode;
          publicar(automation, now, 'phase', {}, true);
        }
      }

      // Latido: sin él, una sesión sin candidatos no dice nada en el log, que
      // es con lo que el owner calibra en el móvil.
      if (settings.logEveryFrames && frames % settings.logEveryFrames === 0) {
        log({
          kind: 'heartbeat',
          frames: frames,
          taps: totalDe('taps'),
          misses: totalDe('misses'),
        });
      }

      // Regla 8: una sola llamada a `sleep` por vuelta. Si no queda ninguna
      // encendida viva no se duerme: la vuelta siguiente la cierra la regla 3.
      const siguen = encendidas.filter((a) => estados[a.id].phase !== 'DONE');
      if (siguen.length > 0) sleep(esperaHasta(siguen, now));
    }
  }

  return { run: run };
}

module.exports = { createWatcher: createWatcher };
