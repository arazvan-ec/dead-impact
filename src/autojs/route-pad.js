'use strict';

// Panel de flechas para grabar rutas (`docs/plans/campamento-flows.md` §PR-4a):
// ocho flechas, tres duraciones y Guardar / Probar / Cancelar. Cada flecha mueve
// de verdad al personaje con el joystick y apunta el paso. Toca `floaty`, `ui` y
// `threads`, como el resto de `src/autojs/`; en Node solo se ejecuta con los
// globals falsos de `test/mocks/autojs-globals.js`.
//
// Aquí NO hay política de grabación. Qué paso se apunta, cuándo se guarda y qué
// se dice en la línea de estado es de `route-recorder` (inyectado, un reducer
// puro); este módulo traduce los toques a eventos y EJECUTA los efectos. Y
// tampoco hay un segundo joystick: caminar es `deps.walk(dir, ms)`, que
// `main.js` ata a `flow-runner.walk`, el mismo gesto que un nodo `walk` y con
// su mismo `dryRun`.
//
// DÓNDE VA LA VENTANA ES UNA SALVAGUARDA. Un gesto por accesibilidad cae sobre
// la ventana que esté encima en ese punto, así que un panel que tapara el
// joystick (`settings.flowJoystick`, a la izquierda) haría que caminar pulsara
// NUESTRO panel y no el juego. Por eso nace anclado arriba a la derecha, sin
// `setAdjustEnabled` (el modo de ajuste deja arrastrarla encima del joystick), y
// `bounds()` dice dónde cae para que un test lo compruebe contra el joystick.
//
// Hilos: los handlers de las vistas corren en el hilo de la interfaz. Ahí solo
// se traduce y se reduce; caminar, preguntar el nombre y escribir van a un
// worker, porque `gesture` y `dialogs` bloquean. Los avisos no usan toast
// (una ventana del sistema que acaba dentro de las capturas): van por la línea
// del panel y la de la burbuja.

// Medidas en dp, como todo lo que sale de un layout; se convierten con la
// densidad (`docs/flywheel-legacy/LEARNINGS.md`: layouts en dp, ventanas en px).
const RUTA_CELDA = 44;
const RUTA_COLUMNA = 60;
const RUTA_ALTO_ESTADO = 28;
const RUTA_ALTO_ACCIONES = 36;
const RUTA_PADDING = 4;

// Distancia al borde derecho y al superior. El superior queda por debajo de la
// franja del sistema (56 dp en `overlay.js`), donde Android se queda los toques.
const RUTA_MARGEN = { x: 8, y: 60 };

// La rejilla de 3x3 de las flechas; el centro es un adorno. `dir` en pantalla:
// y crece hacia abajo, así que arriba es dy = -1.
const RUTA_FLECHAS = [
  [
    { id: 'nw', texto: '↖', dir: { dx: -1, dy: -1 } },
    { id: 'n', texto: '↑', dir: { dx: 0, dy: -1 } },
    { id: 'ne', texto: '↗', dir: { dx: 1, dy: -1 } },
  ],
  [
    { id: 'w', texto: '←', dir: { dx: -1, dy: 0 } },
    null,
    { id: 'e', texto: '→', dir: { dx: 1, dy: 0 } },
  ],
  [
    { id: 'sw', texto: '↙', dir: { dx: -1, dy: 1 } },
    { id: 's', texto: '↓', dir: { dx: 0, dy: 1 } },
    { id: 'se', texto: '↘', dir: { dx: 1, dy: 1 } },
  ],
];

const RUTA_ACCIONES = [
  { id: 'guardar', texto: 'Guardar', evento: 'SAVE' },
  { id: 'probar', texto: 'Probar', evento: 'PLAY' },
  { id: 'cancelar', texto: 'Cancelar', evento: 'CANCEL' },
];

function rutaIdDeFlecha(celda) {
  return 'flecha-' + celda.id;
}

function rutaIdDeDuracion(ms) {
  return 'ms-' + ms;
}

// La elegida lleva un punto: es lo único que dice con qué duración camina la
// próxima flecha.
function rutaTextoDeDuracion(ms, elegida) {
  return (elegida ? '● ' : '') + ms;
}

function rutaBoton(id, texto, ancho, alto, tamano) {
  return '<button id="' + id + '" text="' + texto + '" w="' + ancho + '" h="' + alto
    + '" textSize="' + tamano + 'sp" padding="0"/>';
}

// Ancho útil: la rejilla de flechas más la columna de duraciones. Las tres
// acciones se reparten ese mismo ancho.
const RUTA_ANCHO_UTIL = (3 * RUTA_CELDA) + RUTA_COLUMNA;

function rutaLayout(duraciones) {
  const filas = RUTA_FLECHAS.map((fila) => {
    const celdas = fila.map((celda) => {
      if (celda === null) {
        return '<text text="🧭" w="' + RUTA_CELDA + '" h="' + RUTA_CELDA + '" gravity="center" textSize="16sp"/>';
      }
      return rutaBoton(rutaIdDeFlecha(celda), celda.texto, RUTA_CELDA, RUTA_CELDA, 18);
    });
    return '<horizontal>' + celdas.join('') + '</horizontal>';
  });
  const columna = duraciones.map((ms) => {
    return rutaBoton(rutaIdDeDuracion(ms), rutaTextoDeDuracion(ms, false), RUTA_COLUMNA, RUTA_CELDA, 11);
  });
  const ancho = RUTA_ANCHO_UTIL / RUTA_ACCIONES.length;
  const acciones = RUTA_ACCIONES.map((a) => rutaBoton(a.id, a.texto, ancho, RUTA_ALTO_ACCIONES, 10));
  return [
    '<vertical id="raiz" bg="#cc000000" padding="' + RUTA_PADDING + '">',
    '<text id="estado" textSize="10sp" textColor="#ffffff" w="' + RUTA_ANCHO_UTIL + '" h="' + RUTA_ALTO_ESTADO + '"/>',
    '<horizontal>',
    '<vertical>' + filas.join('') + '</vertical>',
    '<vertical>' + columna.join('') + '</vertical>',
    '</horizontal>',
    '<horizontal>' + acciones.join('') + '</horizontal>',
    '</vertical>',
  ].join('');
}

// Dónde cae el panel y cuánto mide, en PÍXELES: `setPosition` y `device.width`
// lo son. `nDuraciones` cuenta porque la columna de duraciones puede ser más
// alta que la rejilla.
function rutaMedidas(densidad, anchoPantalla, nDuraciones) {
  const filas = Math.max(RUTA_FLECHAS.length, nDuraciones);
  const anchoDp = (2 * RUTA_PADDING) + RUTA_ANCHO_UTIL;
  const altoDp = (2 * RUTA_PADDING) + RUTA_ALTO_ESTADO + (filas * RUTA_CELDA) + RUTA_ALTO_ACCIONES;
  const ancho = Math.round(anchoDp * densidad);
  return {
    x: Math.round(anchoPantalla - ancho - (RUTA_MARGEN.x * densidad)),
    y: Math.round(RUTA_MARGEN.y * densidad),
    width: ancho,
    height: Math.round(altoDp * densidad),
  };
}

// createRoutePad(deps) -> {open, close, stop, isOpen, bounds}
// deps: recorder (route-recorder), settings, prompts, log, walk(dir, ms) ->
//       boolean, routeIds() -> [id], saveRoute(route) -> boolean,
//       setStatus(texto).
function createRoutePad(deps) {
  const recorder = deps.recorder;
  const settings = deps.settings;
  const registrar = deps.log;

  let ventana = null;
  let estado = null;
  // Efectos bloqueantes pendientes y el worker que los drena. Uno solo: un
  // `threads.start` por flecha serían N hilos caminando a la vez.
  const cola = [];
  let trabajando = false;
  // ■ o Cancelar durante «Probar». Es una bandera y no un efecto en la cola
  // porque el worker está DENTRO de la prueba: lo que se encole no se ejecuta
  // hasta que termine.
  let detener = false;

  // Toda mutación de vistas va por aquí. Un callback de `ui.run` que lanza se
  // lleva el script entero sin dejar rastro, así que se contiene y se cuenta
  // (la misma razón que en `overlay.js`).
  function pintar(fn) {
    ui.run(() => {
      try {
        fn();
      } catch (error) {
        registrar('route-pad: no se pudo repintar (' + error.message + ')');
      }
    });
  }

  function vista(id) {
    return ventana && ventana[id] ? ventana[id] : null;
  }

  function mostrarEstado(texto) {
    deps.setStatus(texto);
    const destino = ventana;
    pintar(() => {
      const linea = destino && destino.estado;
      if (linea) linea.setText(texto);
    });
  }

  function pintarDuraciones() {
    const destino = ventana;
    const elegida = estado ? estado.ms : null;
    const duraciones = estado ? estado.durations : [];
    pintar(() => {
      duraciones.forEach((ms) => {
        const boton = destino && destino[rutaIdDeDuracion(ms)];
        if (boton) boton.setText(rutaTextoDeDuracion(ms, ms === elegida));
      });
    });
  }

  // El reducer corre aquí, en el hilo que llame (la interfaz o el worker). Los
  // efectos de interfaz se ejecutan al momento y los bloqueantes se encolan.
  // `estado` solo se reasigna si la máquina lo cambió: un toque ignorado (con el
  // personaje caminando) no puede pisar el estado nuevo que el worker acaba de
  // publicar.
  function entrar(evento) {
    if (!estado) return;
    const antes = estado;
    const salida = recorder.step(antes, evento);
    if (salida.state !== antes) estado = salida.state;
    if (salida.state.ms !== antes.ms) pintarDuraciones();

    salida.effects.forEach((efecto) => {
      if (efecto.type === 'STOP_PLAY') {
        detener = true;
      } else if (efecto.type === 'STATUS') {
        mostrarEstado(efecto.text);
      } else if (efecto.type === 'CLOSE') {
        cerrar();
      } else {
        cola.push(efecto);
      }
    });
    arrancarWorker();
  }

  function arrancarWorker() {
    if (trabajando || cola.length === 0) return;
    trabajando = true;
    threads.start(() => {
      try {
        while (cola.length) ejecutarEfecto(cola.shift());
      } finally {
        trabajando = false;
        // Un efecto encolado justo cuando el bucle acababa no se queda sin hilo.
        if (cola.length) arrancarWorker();
      }
    });
  }

  // Lo que lanza un efecto no puede dejar la máquina esperando un evento que ya
  // no va a llegar: sin WALKED el panel se quedaría en WALKING para siempre y
  // ninguna flecha volvería a responder. Cada efecto devuelve su resultado, y
  // si lanza, el del fracaso.
  function seguro(que, fn, alFallar) {
    try {
      return fn();
    } catch (error) {
      registrar('route-pad: ' + que + ' falló (' + error.message + ')');
      return alFallar;
    }
  }

  function ejecutarEfecto(efecto) {
    if (efecto.type === 'WALK') {
      const ok = seguro('caminar', () => deps.walk(efecto.dir, efecto.ms) === true, false);
      entrar({ type: 'WALKED', ok: ok, dir: efecto.dir, ms: efecto.ms });
      return;
    }
    if (efecto.type === 'PLAY') {
      detener = false;
      let hechos = 0;
      // Que en el log se distinga reproducir de grabar: los WALK son iguales.
      registrar('route-pad: probando ' + efecto.steps.length + ' pasos');
      seguro('probar', () => {
        for (let i = 0; i < efecto.steps.length; i += 1) {
          if (detener) return;
          const paso = efecto.steps[i];
          // Un paso que no se ejecuta (🛡 encendido a mitad, un flujo) corta la
          // prueba: seguir «caminando» en vacío no probaría nada.
          if (deps.walk(paso.dir, paso.ms) !== true) return;
          hechos += 1;
        }
      }, undefined);
      registrar('route-pad: prueba terminada, ' + hechos + ' de ' + efecto.steps.length + ' pasos');
      entrar({ type: 'PLAYED', ok: hechos === efecto.steps.length, played: hechos });
      return;
    }
    if (efecto.type === 'ASK_NAME') {
      const texto = seguro('preguntar el nombre', () => deps.prompts.ask('Nombre de la ruta', ''), null);
      const existentes = seguro('listar las rutas', () => deps.routeIds(), []);
      entrar({ type: 'NAME', text: texto, existing: existentes });
      return;
    }
    if (efecto.type === 'CONFIRM_REPLACE') {
      const si = seguro('confirmar', () => deps.prompts.confirm('Ya tienes «' + efecto.id + '». ¿La sustituyo?'), false);
      entrar({ type: 'REPLACE', yes: si === true });
      return;
    }
    if (efecto.type === 'SAVE_ROUTE') {
      const ok = seguro('guardar', () => deps.saveRoute(efecto.route) === true, false);
      entrar({ type: 'SAVED', ok: ok });
      return;
    }
    registrar('route-pad: efecto sin ejecutor: ' + efecto.type);
  }

  // Enlaza una vista del layout; una que el layout no declara es un control
  // muerto, y callarlo es peor que lanzar (la ventana nueva se cierra en `open`).
  function enlazar(destino, id, alPulsar) {
    const boton = destino[id];
    if (!boton) throw new Error('el layout no declara la vista \'' + id + '\'');
    boton.on('click', () => {
      // Una ventana ya cerrada o sustituida no habla en nombre del panel.
      if (ventana !== destino) return;
      alPulsar();
    });
  }

  // bounds(densidad) -> {x, y, width, height} en píxeles
  function bounds(densidad) {
    return rutaMedidas(densidad, device.width, settings.routeStepMs.length);
  }

  // open(densidad) -> boolean. `densidad` es el factor de escala de Android
  // (lo resuelve `overlay.js`, que es quien ya sabe distinguirlo del dpi).
  function open(densidad) {
    if (ventana) return false;
    estado = recorder.init(settings);
    cola.length = 0;
    detener = false;
    const medidas = bounds(densidad);

    let nueva = null;
    try {
      ui.run(() => {
        nueva = floaty.window(rutaLayout(estado.durations));
        ventana = nueva;
        RUTA_FLECHAS.forEach((fila) => {
          fila.forEach((celda) => {
            if (celda === null) return;
            enlazar(nueva, rutaIdDeFlecha(celda), () => { entrar({ type: 'ARROW', dir: celda.dir }); });
          });
        });
        estado.durations.forEach((ms) => {
          enlazar(nueva, rutaIdDeDuracion(ms), () => { entrar({ type: 'DURATION', ms: ms }); });
        });
        RUTA_ACCIONES.forEach((accion) => {
          enlazar(nueva, accion.id, () => { entrar({ type: accion.evento }); });
        });
        nueva.setPosition(medidas.x, medidas.y);
      });
    } catch (error) {
      // Que el panel no abra no se puede llevar la burbuja: se deshace y se dice.
      registrar('route-pad: el panel no abrió (' + error.message + ')');
      cerrar();
      deps.setStatus('No pude abrir el panel de rutas');
      return false;
    }
    registrar('route-pad: panel abierto en ' + medidas.x + ',' + medidas.y + ' (' + medidas.width + 'x' + medidas.height + ')');
    pintarDuraciones();
    mostrarEstado('Ruta nueva · ' + estado.ms + ' ms');
    return true;
  }

  // Cierra y suelta el estado: un toque posterior ya no reduce nada.
  function cerrar() {
    detener = true;
    estado = null;
    cola.length = 0;
    if (!ventana) return;
    const cerrando = ventana;
    ventana = null;
    pintar(() => { cerrando.close(); });
  }

  // ■ de la burbuja. Solo corta una prueba en marcha (la máquina ignora el
  // resto): descartar una grabación entera por un reflejo sobre ■ no.
  function stop() {
    entrar({ type: 'STOP' });
  }

  return {
    open: open,
    close: cerrar,
    stop: stop,
    isOpen: function () { return ventana !== null; },
    bounds: bounds,
  };
}

module.exports = { createRoutePad: createRoutePad };
