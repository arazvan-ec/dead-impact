'use strict';

// Bucle de ejecución de una automatización. No requiere NADA: máquina, toTap,
// pantalla, tapper, reloj y log llegan inyectados, y por eso se prueba entero
// en Node con dobles. Tampoco decide nada — la política (¿es hit? ¿toca
// fallback? ¿el verify salió bien?) es del task-machine; aquí solo se observa
// la pantalla, se traducen las acciones y se registra lo justo.
//
// El contrato está en `.claude/flywheel/specs/close-loot-bag.plan.md` §Runner.
// `main.js` calcula `cfg` (effective) y `regionDev` (scaleRect) UNA vez y los
// inyecta ya listos.

function createRunner(deps) {
  const machine = deps.machine;
  const toTap = deps.toTap;
  const cfg = deps.cfg;
  const regionDev = deps.regionDev;
  const baseRes = deps.baseRes;
  const deviceRes = deps.deviceRes;
  const settings = deps.settings;
  const screen = deps.screen;
  const tapper = deps.tapper;
  const clock = deps.clock;
  const sleep = deps.sleep;
  const log = deps.log;
  const rng = deps.rng;
  const isCancelled = deps.isCancelled;

  // Lo unico que `screen.match` lee del target es su plantilla. Pasarle `cfg`
  // entero funciona (el merge plano la arrastra) pero deja el acoplamiento
  // invisible: si `cfg` dejara de traer `template`, esto seguiria ejecutando y
  // solo fallaria en el movil, donde no hay test que lo vea. Se construye el
  // descriptor UNA vez, explicito, y se falla aqui si no hay plantilla.
  if (!cfg || typeof cfg.template !== 'string') {
    throw new Error('runner: cfg.template ausente — screen.match no tiene plantilla que buscar');
  }
  const target = { template: cfg.template };

  // El veredicto del verify se compara por VALOR: la máquina devuelve un objeto
  // nuevo en cada paso, así que por referencia se registraria un cambio en cada
  // verify y el log dejaria de ser legible.
  function cambioDeVerify(anterior, actual) {
    if (!actual) return false;
    if (!anterior) return true;
    return anterior.ok !== actual.ok || anterior.reason !== actual.reason;
  }

  function resultado(state, reason, startedAt) {
    return {
      taps: state.taps,
      misses: state.misses,
      stop: { reason: reason },
      elapsedMs: clock.now() - startedAt,
    };
  }

  function run() {
    const startedAt = clock.now();
    let state = machine.init(cfg, startedAt);
    let prev = null;
    let frames = 0;
    let verifyRegistrado = null;

    for (;;) {
      // La cancelación es del usuario, no de la máquina: no tiene stop propio.
      if (isCancelled && isCancelled()) {
        log({ kind: 'stop', reason: 'user' });
        return resultado(state, 'user', startedAt);
      }

      frames += 1;
      const frame = screen.capture();
      let event;
      if (!frame) {
        // Frame perdido: TICK. No es un miss — no hubo observación que contar.
        event = { type: 'TICK' };
      } else {
        const match = screen.match(frame, target, regionDev);
        // El diff cuesta una llamada Java por frame: solo se paga si el
        // fallback está habilitado y su verify lo va a necesitar.
        const diff = cfg.fallback.enabled ? screen.regionDiff(prev, frame, regionDev) : null;
        prev = cfg.fallback.enabled ? frame : null;
        event = { type: 'FRAME', match: match, diff: diff };
        if (match) log({ kind: 'match', similarity: match.similarity, point: match.point });
      }

      const salida = machine.step(state, event, clock.now());
      state = salida.state;

      if (cambioDeVerify(verifyRegistrado, state.lastVerify)) {
        verifyRegistrado = state.lastVerify;
        log({ kind: 'verify', verify: state.lastVerify });
      }

      for (let i = 0; i < salida.actions.length; i += 1) {
        const action = salida.actions[i];
        if (action.type === 'TAP') {
          const tap = toTap({
            source: action.source,
            anchor: action.anchor,
            baseRes: baseRes,
            deviceRes: deviceRes,
            jitterPx: settings.jitterPx,
            tapDurationMs: settings.tapDurationMs,
            rng: rng,
          });
          // dryRun es el default: en el movil se mira el log primero y solo
          // despues se deja tocar la pantalla.
          if (settings.dryRun) log({ kind: 'tap', dryRun: true, source: action.source, tap: tap });
          else {
            tapper.tap(tap);
            log({ kind: 'tap', dryRun: false, source: action.source, tap: tap });
          }
        } else if (action.type === 'SLEEP') {
          sleep(action.ms);
        } else if (action.type === 'STOP') {
          log({ kind: 'stop', reason: action.reason });
          return resultado(state, action.reason, startedAt);
        }
      }

      // Latido: sin el, una sesion sin candidatos no dice nada en el log.
      if (settings.logEveryFrames && frames % settings.logEveryFrames === 0) {
        log({ kind: 'heartbeat', frames: frames, taps: state.taps, misses: state.misses });
      }
    }
  }

  return { run: run };
}

module.exports = { createRunner: createRunner };
