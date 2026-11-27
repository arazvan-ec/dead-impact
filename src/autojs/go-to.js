'use strict';

// «📍 Ir a <sitio>» (docs/plans/campamento-flows.md §PR-4b, entrega 4b-2): el
// bucle cerrado que lleva al personaje a un sitio guardado desde donde esté.
// Localiza contra la referencia, `navigate` decide el paso, anda por la puerta de
// `flow-runner` y repite. Este fichero solo hace de manos y ojos: lo que decide es
// `src/core/navigate.js`, lo que localiza es `minimap`.
//
// Cuatro salvaguardas, todas ya existentes y aquí solo cableadas:
//
// 1. Los gestos van por `walkSession` de `flow-runner`: `dryRun` los suprime, y el
//    watcher reactivo no pulsa mientras dura el bucle (la bandera se mantiene
//    también entre paso y paso, que es cuando se captura).
// 2. ■ y la tecla de bajar volumen (`isCancelled`) se miran antes de cada captura
//    y de cada paso.
// 3. La burbuja se oculta durante CADA captura del minimapa (`sinBurbuja`, la misma
//    de 📍): se arrastra a cualquier parte y saldría dentro de la búsqueda.
// 4. Con 🛡 encendido no camina ni simula un bucle: lo dice y sale.
//
// Corre en el hilo de los flujos de `main.js`, que es el que ya captura para
// ellos. Sin toasts: son ventanas del sistema que acaban dentro de las capturas.

// createGoTo(deps) -> {go}
// deps: log, setStatus(texto), settings ({dryRun, navigate}),
//       navigate {init, step, dirLabel}, minimap {current, localize},
//       readReference() → {exists, image}, referenceName, refOf(fichero, imagen),
//       placeById(id) → place | null, walkSession(fn) → boolean,
//       sinBurbuja(fn), blockedBy() → texto | null (☰ o 🧭 abiertos),
//       isCancelled() → boolean, sleep(ms), clock {now}.
function createGoTo(deps) {
  const registrar = deps.log;
  const cfg = deps.settings.navigate;

  function soltar(imagen) {
    try {
      if (imagen) imagen.recycle();
    } catch (error) {
      registrar(`ir-a: no se pudo liberar una imagen (${error})`);
    }
  }

  // Dónde está el personaje ahora, en coordenadas de la referencia:
  // `{ok: true, x, y}` o `{ok: false, reason}`. El minimapa de ahora es una
  // imagen nuestra, siempre se recicla.
  function observar(referencia, yaAsentada) {
    const toma = deps.sinBurbuja(() => deps.minimap.current(yaAsentada));
    if (toma.error) return { ok: false, reason: toma.error };
    try {
      return deps.minimap.localize(referencia, toma.image);
    } finally {
      soltar(toma.image);
    }
  }

  // Lo que la burbuja dice al terminar, por motivo.
  function textoFinal(titulo, parada) {
    if (parada.reason === 'llegado') return `📍 Llegué a ${titulo}`;
    if (parada.reason === 'atascado') return `📍 Atascado yendo a ${titulo}: ${parada.message}`;
    if (parada.reason === 'perdido') return `📍 Perdido yendo a ${titulo}: no localizo el minimapa`;
    return `📍 Ir a ${titulo}: ${parada.message}`;
  }

  function terminar(titulo, parada) {
    registrar(`ir-a: ${titulo} fin: ${parada.reason} (${parada.message})`);
    deps.setStatus(textoFinal(titulo, parada));
    return parada.reason;
  }

  // El bucle, dentro de `walkSession`: `caminar(dir, ms)` es el gesto de verdad.
  function bucle(sitio, referencia, caminar) {
    const titulo = sitio.title;
    let estado = deps.navigate.init({ x: sitio.x, y: sitio.y }, cfg, deps.clock.now());
    // La primera captura del bucle se asienta (descartar una y esperar); las
    // siguientes no, ver `minimap.current`.
    let asentada = false;
    for (;;) {
      if (deps.isCancelled()) return terminar(titulo, { reason: 'cancelado', message: 'parado con ■' });
      // 🛡 se puede encender a mitad: el gesto saldría simulado y el bucle
      // daría vueltas sin mover a nadie.
      if (deps.settings.dryRun !== false) {
        return terminar(titulo, { reason: 'dryrun', message: '🛡 encendido, no camino' });
      }
      // ☰ se puede abrir a mitad (🧭 no: con un flujo en marcha no se abre) y
      // taparía el minimapa.
      const tapado = deps.blockedBy();
      if (tapado) return terminar(titulo, { reason: 'tapado', message: tapado });

      const obs = observar(referencia, asentada);
      asentada = true;
      if (!obs.ok) registrar(`ir-a: ${titulo} sin posición (${obs.reason})`);
      const salida = deps.navigate.step(estado, obs, deps.clock.now());
      estado = salida.state;
      const accion = salida.action;

      if (accion.type === 'STOP') return terminar(titulo, accion);
      if (accion.type === 'RELOCALIZE') continue;

      const lado = accion.kind === 'perpendicular' ? ' (de lado, hay algo en medio)' : '';
      registrar(`ir-a: ${titulo} desde (${accion.from.x}, ${accion.from.y}) → paso ${deps.navigate.dirLabel(accion.dir)} ${accion.ms} ms${lado}`);
      deps.setStatus(`📍 Ir a ${titulo}: paso ${estado.steps}, a ${Math.round(accion.dist)} px`);
      if (!caminar(accion.dir, accion.ms)) {
        // Android no completó el gesto (el owner tocó la pantalla, por ejemplo).
        // Contarlo como un paso bloqueado seguiría andando a ciegas.
        return terminar(titulo, { reason: 'gesto', message: 'el gesto no se completó' });
      }
      // El personaje acaba de dejar de moverse: se espera antes de mirar.
      deps.sleep(cfg.settleMs);
    }
  }

  function negar(titulo, motivo) {
    registrar(`ir-a: ${titulo} no se camina (${motivo})`);
    deps.setStatus(`📍 Ir a ${titulo}: ${motivo}`);
    return false;
  }

  // go(id) -> motivo de parada, o false si ni siquiera empezó. Nunca lanza hacia
  // quien llama con una imagen sin soltar.
  function go(id) {
    const sitio = deps.placeById(id);
    if (!sitio) return negar(id, 'ese sitio ya no existe o no es válido: mira el log');
    const titulo = sitio.title;
    if (deps.settings.dryRun !== false) {
      return negar(titulo, '🛡 encendido: no camino. Apágalo para ir de verdad');
    }
    const tapado = deps.blockedBy();
    if (tapado) return negar(titulo, tapado);

    const referencia = deps.readReference();
    if (!referencia.exists) return negar(titulo, `falta ${deps.referenceName}: sin ella no sé dónde estoy`);
    if (!referencia.image) return negar(titulo, 'la referencia no se puede leer');
    try {
      const actual = deps.refOf(deps.referenceName, referencia.image);
      if (sitio.ref !== actual) {
        return negar(titulo, `se midió con otra referencia (${sitio.ref}) y la de ahora es ${actual}: vuelve a guardarlo con 📍`);
      }
      registrar(`ir-a: ${titulo} hacia (${Math.round(sitio.x * 10) / 10}, ${Math.round(sitio.y * 10) / 10})`);
      let motivo = false;
      const dueno = deps.walkSession((caminar) => { motivo = bucle(sitio, referencia.image, caminar); });
      if (!dueno) return negar(titulo, 'ya hay algo moviendo al personaje');
      return motivo;
    } finally {
      soltar(referencia.image);
    }
  }

  return { go: go };
}

module.exports = { createGoTo: createGoTo };
