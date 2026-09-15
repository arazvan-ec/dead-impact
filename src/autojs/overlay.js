'use strict';

// Adaptador de overlay: la burbuja (`floaty.window`) y el picker
// (`floaty.rawWindow` a pantalla completa). Es el ÚNICO módulo que puede tocar
// `floaty`, así que en Node solo se ejecuta con `test/mocks/autojs-globals.js`
// instalado.
//
// Reparto de responsabilidades, igual que `screen.js`: aquí no hay política de
// grabación. La máquina (`recorder`, inyectada) decide las fases y emite
// efectos; este módulo los EJECUTA y traduce lo que pasa en la pantalla a
// eventos puros que la máquina pueda ver. Un objeto de Android no entra nunca
// en la máquina: en cuanto se cruza esa frontera, el Stream B deja de ser
// testeable en Node.
//
// Hilos: los handlers de las vistas `floaty` corren en el hilo de la interfaz.
// Ahí solo se traduce y se encola; todo lo bloqueante (sleep, captureScreen,
// images.save, files.write, dialogs) corre en el worker, y toda mutación de
// vistas va dentro de `ui.run`. En Node no se nota —los dobles ejecutan
// inline— y por eso este fallo solo aparecería en el dispositivo (Job 7).

// Rojo de «hay taps reales posibles»: `dryRun` apagado y alguna automatización
// en `act`. Es una salvaguarda del spec (§S), no decoración.
const BG_NORMAL = '#cc000000';
const BG_ARMADO = '#ccff0000';

// Espera entre ocultar el overlay y capturar. El contrato del plan pide >= 50
// porque `captureScreen()` puede repetir frame durante ~16 ms; el margen extra
// es para el compositor del dispositivo y no se nota al grabar.
const MS_TRAS_OCULTAR = 80;

// Periodo del latido que mantiene vivo el script mientras la burbuja existe
// (ver `start`). No hace nada: lo unico que importa es que haya un temporizador
// pendiente, asi que el periodo solo fija cada cuanto se despierta en balde.
const LATIDO_MS = 1000;

// createOverlay(deps) -> {start, setStatus, onCommand, isRunning, isCancelled, release}
function createOverlay(deps) {
  const registrar = deps.log;
  const settings = deps.settings;
  const store = deps.store;
  const storeFs = deps.storeFs;

  // Capa repo del store. No está en la lista de `deps` del plan y no puede
  // salir de aquí: `src/autojs/` no requiere `src/config/` (CLAUDE.md
  // §Convenciones), así que la inyecta `main.js`. Ausente = solo hay capa
  // device, que es lo que ve un móvil con el repo vacío.
  const repoTargets = deps.repoTargets || {};

  let burbuja = null;
  let latido = null;
  let picker = null;
  let deviceTargets = {};
  let ejecutando = false;
  let cancelado = false;
  let ultimoEstado = null;
  let estadoGrabacion = null;
  let ultimoFrame = null;
  const suscriptores = [];
  // Suscriptores al cambio de modo. Es un canal aparte del de comandos porque
  // lleva datos (que id y a que modo) y porque quien lo necesita es el bucle,
  // no la interfaz: el watcher relee `cfg.mode` en cada vuelta y sin este aviso
  // el cfg que tiene en la mano no se entera de lo que toco el panel.
  const suscriptoresModo = [];
  const cola = [];
  let trabajando = false;

  // --- vistas --------------------------------------------------------------
  //
  // En AutoJS6 los ids del layout cuelgan de la ventana: `ventana.estado`,
  // `ventana.record`. Es el único camino: la ventana no tiene handlers planos
  // —`ventana.on(id, cb)` no existe—, y el doble tampoco los ofrece ya.
  function vistaDe(ventana, id) {
    return ventana && ventana[id] ? ventana[id] : null;
  }

  // Una ventana `floaty` NO tiene handlers planos: `on(id, cb)` sobre la ventana
  // no existe en el dispositivo (comprobado el 2026-09-14 con el panel). El
  // unico camino es la vista hija, expuesta como propiedad por su id. Si no
  // esta, el layout no la declara y callar seria dejar un control muerto.
  function enlazar(ventana, id, cb) {
    const vista = vistaDe(ventana, id);
    if (!vista) throw new Error(`overlay: el layout no declara la vista '${id}'`);
    vista.on('click', cb);
  }

  // Toda mutación de vistas pasa por aquí: un solo sitio que recordar.
  function pintar(fn) {
    ui.run(fn);
  }

  // --- modos: qué automatizaciones podrían pulsar de verdad ----------------
  //
  // El default de un target sin `mode` sale del STORE, que es donde vive
  // (`target-store.MODO_POR_DEFECTO`) y de donde lo importa tambien
  // `config-validate.effective`. `src/autojs/` no puede requerir `src/core/`,
  // pero el store llega inyectado: con la copia literal que habia aqui, la fila
  // que pinta el panel y la que ejecuta el watcher discreparian para la misma
  // entrada en cuanto una de las dos cambiara.
  function modoDe(target) {
    if (target && target.mode !== undefined) return target.mode;
    return store.MODO_POR_DEFECTO;
  }

  function algunaEnAct() {
    const todos = store.merge(repoTargets, deviceTargets);
    return Object.keys(todos).some((id) => modoDe(todos[id]) === 'act');
  }

  function refrescarColor() {
    if (!burbuja) return;
    const armado = settings.dryRun === false && algunaEnAct();
    pintar(() => {
      const raiz = vistaDe(burbuja, 'raiz');
      if (raiz) raiz.attr('bg', armado ? BG_ARMADO : BG_NORMAL);
    });
  }

  // --- picker: la superficie que se come los toques ------------------------
  //
  // `setSize(-1, -1)` (pantalla completa) + `setTouchable(true)` y un listener
  // que devuelve SIEMPRE `true` son, juntos, la salvaguarda «grabar nunca
  // pulsa»: el picker recibe el toque y lo consume, así que el juego no ve
  // ninguno mientras se graba. Nada en Node lo demuestra —los dobles no tienen
  // juego debajo—; lo valida el owner en el móvil (Job 7), y lo que hay que
  // mirar allí es exactamente esto: que tocar sobre el juego con el picker
  // abierto no dispare nada en el juego.
  function abrirPicker() {
    picker = floaty.rawWindow(LAYOUT_PICKER);
    picker.setSize(-1, -1);
    picker.setTouchable(true);
    picker.setPosition(0, 0);

    const lienzo = vistaDe(picker, 'lienzo');
    // Mismo motivo: `setOnTouchListener` es de la View, no de la ventana.
    if (!lienzo) throw new Error("overlay: el layout del picker no declara 'lienzo'");
    lienzo.setOnTouchListener(alTocar);
    enlazar(picker, 'cancelar', () => { entra({ type: 'CANCEL' }); });

    registrar('overlay: picker abierto (pantalla completa, consume los toques)');
  }

  // La copia del frame se suelta aquí y en cada captura nueva: retenerla entre
  // grabaciones es una fuga, y son frames de pantalla completa.
  function soltarFrame() {
    if (!ultimoFrame) return;
    const soltando = ultimoFrame;
    ultimoFrame = null;
    if (typeof soltando.recycle === 'function' && !soltando.recycled) soltando.recycle();
  }

  function cerrarPicker() {
    if (!picker) return;
    const cerrando = picker;
    picker = null;
    estadoGrabacion = null;
    soltarFrame();
    pintar(() => { cerrando.close(); });
    registrar('overlay: picker cerrado');
  }

  // Android llama al listener con `(view, event)`; el doble del Job 0 lo
  // dispara con el evento solo. Se acepta cualquiera de las dos formas: el
  // MotionEvent es el último argumento.
  function alTocar(a, b) {
    const bruto = b === undefined ? a : b;
    const evento = traducirToque(bruto);
    if (evento) entra(evento);
    else registrar('overlay: toque ignorado (ni DOWN, ni MOVE, ni UP)');
    // Consumir el toque SIEMPRE, incluso el que se ignora: devolver `false`
    // aquí es lo único que dejaría pasar un toque al juego.
    return true;
  }

  // --- la frontera: MotionEvent -> evento puro -----------------------------
  //
  // Lo único que cruza hacia la máquina es `{type, x, y}` con números. Un
  // MotionEvent trae los datos como MÉTODOS (`getAction`, `getRawX`); el doble
  // del Job 0, como campos. Se leen las dos formas aquí y solo aquí.
  //
  // `getRawX/getRawY` y no `getX/getY`: el rectángulo se graba en píxeles de
  // PANTALLA, que es el sistema en el que luego se recorta la plantilla.
  function traducirToque(bruto) {
    if (!bruto) return null;

    const accion = typeof bruto.getAction === 'function' ? bruto.getAction() : bruto.action;
    const tipo = TIPOS_TOQUE[accion];
    if (!tipo) return null;

    const x = typeof bruto.getRawX === 'function' ? bruto.getRawX() : bruto.x;
    const y = typeof bruto.getRawY === 'function' ? bruto.getRawY() : bruto.y;
    if (typeof x !== 'number' || typeof y !== 'number') return null;

    return { type: tipo, x: Math.round(x), y: Math.round(y) };
  }

  // --- la máquina ----------------------------------------------------------
  //
  // `entra` es el único sitio que llama a `recorder.step`. Corre en el hilo de
  // la interfaz (viene de un handler): aquí solo se reduce y se ENCOLA; nada
  // bloqueante. Las fases terminales cierran el picker antes de ejecutar los
  // efectos, para que el `SHOW_OVERLAY` de la cancelación devuelva la burbuja
  // y no reabra lo que se está cerrando.
  function entra(evento) {
    if (!estadoGrabacion) return;
    const salida = deps.recorder.step(estadoGrabacion, comoLoEsperaLaMaquina(evento));
    estadoGrabacion = salida.state;

    if (salida.state.phase === 'DONE' || salida.state.phase === 'CANCELLED') {
      registrar(`overlay: grabación terminada en ${salida.state.phase}`);
      cerrarPicker();
    }

    encolar(salida.effects);
  }

  // En `PICK_ACTION` el toque ya no delimita nada: elige DONDE pulsar, y la
  // maquina espera ahi su propio evento (`ACTION`), no el `UP` crudo del
  // arrastre. Traducirlo es de este lado, que es el unico que sabe en que fase
  // esta la grabacion.
  //
  // Un toque DENTRO del rectangulo del disparador vale `point: null`, que es
  // «pulsar el propio disparador» (el punto del match). No es un atajo: un
  // `tapAt` fijo se queda donde estaba el objetivo al grabar, asi que para el
  // disparador mismo el punto del match es la unica respuesta que lo sigue.
  function comoLoEsperaLaMaquina(evento) {
    if (evento.type !== 'UP' || estadoGrabacion.phase !== 'PICK_ACTION') return evento;
    const rect = estadoGrabacion.rect;
    const dentro = !!rect
      && evento.x >= rect[0] && evento.x <= rect[0] + rect[2]
      && evento.y >= rect[1] && evento.y <= rect[1] + rect[3];
    return { type: 'ACTION', point: dentro ? null : { x: evento.x, y: evento.y } };
  }

  function empezarGrabacion() {
    if (picker) return;
    // La maquina lee `minRectPx`, `regionMarginPx` y `defaultThreshold` de su
    // propio state: los settings entran en `init`, no por un tercer argumento
    // de `step` (nota 1 del PR del Stream B).
    estadoGrabacion = deps.recorder.init(settings);

    // Que el picker no abra NO puede llevarse el script. Comprobado en
    // dispositivo el 2026-09-15: un layout que no inflaba tiraba el proceso
    // entero desde el handler del ●, y con el la burbuja, el panel y el bucle.
    // Lo que queda tras un fallo aqui es exactamente lo que habia antes de
    // pulsar: sin grabacion a medias y con la interfaz viva.
    try {
      abrirPicker();
    } catch (error) {
      toast('No pude abrir el selector de grabación');
      registrar(`overlay: el picker no abrió (${error.message}); la burbuja sigue viva`);
      estadoGrabacion = null;
      cerrarPicker();
      return;
    }

    entra({ type: 'START' });
  }

  // --- worker: la cola de lo bloqueante ------------------------------------
  //
  // Un solo worker drenando una cola. Si ya hay uno dentro, encolar basta: un
  // `threads.start` por efecto haría de la disciplina «nada bloqueante en el
  // handler» una carrera de N hilos sobre las mismas vistas.
  function encolar(efectos) {
    if (!efectos || !efectos.length) return;
    efectos.forEach((efecto) => { cola.push(efecto); });
    arrancarWorker();
  }

  function arrancarWorker() {
    if (trabajando) return;
    trabajando = true;
    threads.start(() => {
      try {
        while (cola.length) ejecutarEfecto(cola.shift());
      } finally {
        trabajando = false;
      }
    });
  }

  // --- visibilidad: idempotente, como pide el contrato ---------------------
  //
  // `floaty` no tiene show/hide: el tamaño ES la visibilidad. La burbuja
  // vuelve a `wrap_content` (-2) y el picker a pantalla completa (-1).
  let oculto = false;

  function ocultar() {
    if (oculto) return;
    oculto = true;
    pintar(() => {
      if (picker) {
        picker.setTouchable(false);
        picker.setSize(0, 0);
      }
      if (burbuja) burbuja.setSize(0, 0);
    });
  }

  function mostrar() {
    if (!oculto) return;
    oculto = false;
    pintar(() => {
      if (burbuja) burbuja.setSize(-2, -2);
      if (picker) {
        picker.setSize(-1, -1);
        picker.setTouchable(true);
      }
    });
  }

  // --- captura -------------------------------------------------------------
  //
  // Corre en el worker, SIEMPRE después de un `HIDE_OVERLAY`: el orden lo fija
  // la máquina (regla 3) y aquí solo se respeta. El `sleep` intermedio es la
  // otra mitad de «el recorte nunca incluye el overlay»: la doc de AutoJS6
  // avisa de que `captureScreen()` puede devolver el MISMO frame durante unos
  // 16 ms, así que capturar justo después de ocultar devolvería el frame con
  // la burbuja todavía dentro. El contrato pide >= 50; 80 deja margen para un
  // compositor lento sin que se note al grabar.
  function capturar() {
    sleep(MS_TRAS_OCULTAR);
    const frame = deps.screen.capture();

    if (!frame) {
      // Sin frame no hay nada que grabar. Lo que no puede pasar es quedarse
      // aquí con el overlay oculto: el móvil se quedaría sin burbuja y sin
      // picker, es decir, sin salida. `CANCEL` devuelve el `SHOW_OVERLAY`.
      toast('No pude capturar la pantalla: inténtalo otra vez');
      registrar('overlay: frame perdido al capturar, cancelando la grabación');
      entra({ type: 'CANCEL' });
      return;
    }

    // COPIA, no el frame del bucle. El grabador retiene este frame mientras el
    // owner elige el punto, contesta al verify y escribe el nombre — segundos o
    // minutos—, y mientras tanto el bucle sigue capturando en su hilo y AutoJS6
    // recicla los frames que devuelve. Comprobado en dispositivo el 2026-09-15
    // grabando con ▶ puesto: «images.clip: La imagen ha sido reciclada» al
    // llegar al self-test, con la grabación ya escrita a medias.
    //
    // La copia es NUESTRA, así que a esta sí hay que soltarla (a diferencia del
    // Image de `captureScreen()`, que no se recicla nunca).
    soltarFrame();
    ultimoFrame = images.copy(frame);
    entra({ type: 'CAPTURED', frame: { width: frame.width, height: frame.height } });
  }

  // --- el flujo del id ------------------------------------------------------
  //
  // Corre en el worker: `dialogs.*` bloquea, y bloquear el hilo de la interfaz
  // cuelga la app en el móvil. La política de ids es del store (`resolveId`);
  // aquí solo se traduce cada `status` al evento que la máquina espera.
  //
  //   repo-conflict  -> NAME_REJECTED. Un id del repo no se graba desde el
  //                     móvil (§S). No se escribe NADA: el rechazo llega antes
  //                     del self-test, que es quien toca el disco por primera vez.
  //   device-exists  -> se confirma sobrescribir. Sin confirmar NO se cancela:
  //                     se reintenta con un id nuevo sobre la UNIÓN de las dos
  //                     capas, porque chocar con el repo sería el mismo problema.
  //   free           -> adelante.
  function pedirNombre() {
    const texto = deps.prompts.ask('¿Cómo se llama esta automatización?', '');
    if (texto === null || texto === undefined || String(texto).trim() === '') {
      registrar('overlay: nombre vacío o cancelado, cancelando la grabación');
      entra({ type: 'CANCEL' });
      return;
    }

    const resuelto = store.resolveId(texto, repoTargets, deviceTargets);

    // `slugify` normaliza la forma pero no puede INVENTAR caracteres: «!!!»
    // deja el id vacio y «ok» deja uno de dos letras, y los dos salen con
    // `status: 'free'`. El espacio de ids es uno solo para las dos capas
    // (`add-tap-task` §Rules regla 1: 3-32), asi que grabarlos dejaria en disco
    // una entrada con un id que la promocion a la capa repo aborta —y con el id
    // vacio, una plantilla llamada `@<W>x<H>.png`—. Volver a preguntar es del
    // flujo, que es el unico que puede: la nota 4 del PR del Stream A lo deja
    // dicho al renunciar a forzar el minimo dentro de `slugify`.
    if (resuelto.id.length < ID_MIN || resuelto.id.length > ID_MAX) {
      registrar(`overlay: '${texto}' no da un id usable ('${resuelto.id}'), rechazado`);
      entra({ type: 'NAME_REJECTED', reason: 'forma' });
      return;
    }

    if (resuelto.status === 'repo-conflict') {
      registrar(`overlay: id '${resuelto.id}' ya está en el repo, rechazado`);
      // `reason` es el vocabulario de la maquina ('repo' | 'device'), no el
      // `status` del store: es quien redacta el aviso a partir de el.
      entra({ type: 'NAME_REJECTED', reason: 'repo' });
      return;
    }

    if (resuelto.status === 'device-exists') {
      if (!deps.prompts.confirm(`Ya tienes «${resuelto.id}» grabada. ¿La sustituyo?`)) {
        const tomados = Object.keys(store.merge(repoTargets, deviceTargets));
        const nuevo = store.uniqueId(resuelto.id, tomados);
        registrar(`overlay: sin sustituir, se graba como '${nuevo}'`);
        entra({ type: 'NAME', text: texto, id: nuevo });
        return;
      }
    }

    entra({ type: 'NAME', text: texto, id: resuelto.id });
  }

  // --- self-test y guardado -------------------------------------------------
  //
  // El self-test es la puerta: la plantilla recién recortada tiene que hacer
  // match sobre el frame del que salió. Hasta que la pasa NO se persiste nada
  // definitivo —guardar antes dejaría en disco una grabación que la puerta
  // acaba de rechazar—, así que el PNG se escribe en una ruta temporal y solo
  // `SAVE` lo mueve a `assets/templates/`.
  //
  // La ruta temporal lleva un contador y nunca se repite. `screen.match`
  // cachea las plantillas POR RUTA (`screen.js`: `plantillas[ruta]`), así que
  // reutilizar la ruta en un reintento compararía contra la plantilla del
  // intento anterior y el self-test dejaría de medir lo que dice medir.
  let intentos = 0;
  let temporalEnCurso = null;

  function selfTest(efecto) {
    const entry = efecto.entry;
    intentos += 1;
    temporalEnCurso = `${entry.template}.${intentos}.tmp`;

    deps.storeFs.saveTemplate(ultimoFrame, efecto.rect, temporalEnCurso);

    const descriptor = { template: temporalEnCurso, threshold: entry.threshold };
    const encontrado = deps.screen.match(ultimoFrame, descriptor, entry.region);
    const similarity = encontrado ? encontrado.similarity : 0;
    const ok = similarity >= entry.threshold;

    registrar(`overlay: self-test ${ok ? 'OK' : 'FALLA'} (${similarity} / ${entry.threshold})`);
    if (!ok) {
      // «No conserva nada del intento» también en disco.
      files.remove(temporalEnCurso);
      temporalEnCurso = null;
    }

    entra({ type: 'SELFTEST', ok: ok, similarity: similarity });
  }

  // `SAVE` solo llega tras un self-test en verde. Mueve el PNG que dejó el
  // self-test y persiste la capa device COMPLETA; el store en memoria se
  // actualiza en el mismo paso, que es lo que hace que la burbuja y el panel
  // vean lo grabado sin releer el JSON.
  function guardar(efecto) {
    const entry = efecto.entry;
    const id = entry.task.targetId;

    if (temporalEnCurso) {
      // Destino ABSOLUTO: `files.move` no resuelve el suyo (ver `store-fs.js`).
      files.move(temporalEnCurso, files.path(entry.template));
      temporalEnCurso = null;
    }

    deviceTargets[id] = entry;
    deps.storeFs.saveDevice(settings.deviceStorePath, deviceTargets);

    registrar(`overlay: grabada '${id}' en modo ${entry.mode}`);
    toast(`Grabada «${entry.name}»`);
    refrescarColor();
  }

  function ejecutarEfecto(efecto) {
    if (efecto.type === 'HIDE_OVERLAY') return ocultar();
    if (efecto.type === 'SHOW_OVERLAY') return mostrar();
    if (efecto.type === 'CAPTURE') return capturar();
    if (efecto.type === 'ASK_VERIFY') {
      const gone = deps.prompts.confirm('¿El disparador desaparece al pulsarlo?');
      entra({ type: 'VERIFY', gone: gone === true });
      return undefined;
    }
    if (efecto.type === 'ASK_NAME') return pedirNombre();
    if (efecto.type === 'SELFTEST') return selfTest(efecto);
    if (efecto.type === 'SAVE') return guardar(efecto);
    // Interno, no viene de la máquina: lo encola el panel al conmutar un modo.
    if (efecto.type === 'SAVE_DEVICE') {
      deps.storeFs.saveDevice(settings.deviceStorePath, deviceTargets);
      return undefined;
    }
    if (efecto.type === 'TOAST') {
      toast(efecto.text);
      registrar(`overlay: toast ${efecto.text}`);
      return undefined;
    }
    registrar(`overlay: efecto sin ejecutor: ${efecto.type}`);
    return undefined;
  }

  // --- panel ---------------------------------------------------------------
  //
  // El panel conmuta y avisa CRUDO: `onModeChange(id, fila)` con la fila que se
  // tocó, no el modo nuevo. Calcularlo es de `store.toggleMode` —la única dueña
  // de la transición, que es lo que hace que «acción encendida con detector
  // apagado» no exista por construcción— y aplicarlo es de aquí, que es quien
  // tiene el store. El panel no puede hacer ni una cosa ni la otra: vive en
  // `src/autojs/` y no puede requerir `src/core/`.
  let panelVista = null;
  let panelVisible = false;

  function filasDelPanel() {
    const todos = store.merge(repoTargets, deviceTargets);
    return Object.keys(todos).map((id) => {
      const target = todos[id];
      return {
        id: id,
        name: target.name === undefined ? id : target.name,
        actionName: target.actionName === undefined ? settings.defaultActionName : target.actionName,
        mode: modoDe(target),
      };
    });
  }

  function pintarPanel() {
    if (!panelVista || !panelVisible) return;
    const filas = filasDelPanel();
    pintar(() => { panelVista.show(filas); });
  }

  function alternarPanel() {
    // `onClose` es el aviso del ✕ propio del panel. Sin el, `panelVisible` se
    // quedaria en true tras cerrarlo desde ahi y el ☰ siguiente intentaria
    // cerrar lo que ya esta cerrado en vez de abrirlo.
    if (!panelVista) {
      panelVista = deps.panel({
        onModeChange: alCambiarModo,
        onClose: () => { panelVisible = false; },
      });
    }
    if (panelVisible) {
      panelVisible = false;
      pintar(() => { panelVista.hide(); });
      return;
    }
    panelVisible = true;
    pintarPanel();
  }

  function alCambiarModo(id, fila) {
    const todos = store.merge(repoTargets, deviceTargets);
    const nuevo = store.toggleMode(modoDe(todos[id]), fila);

    // Un registro device es una capa de AJUSTES sobre el repo: se funde por
    // campo, así que escribir solo `mode` deja intacto todo lo demás.
    deviceTargets[id] = Object.assign({}, deviceTargets[id] || {}, { mode: nuevo });
    registrar(`overlay: '${id}' pasa a ${nuevo}`);

    pintarPanel();
    refrescarColor();
    suscriptoresModo.forEach((cb) => { cb(id, nuevo); });
    // Persistir bloquea (`files.write`): al worker, como todo lo demás.
    encolar([{ type: 'SAVE_DEVICE' }]);
  }

  // --- comandos ------------------------------------------------------------
  //
  // `onCommand` recibe el comando CRUDO. Lo que el overlay hace además por su
  // cuenta es lo que solo él puede hacer: es dueño de las dos llaves que el
  // watcher consulta (`isRunning`/`isCancelled`) y del interruptor maestro.
  function onCommand(cb) {
    suscriptores.push(cb);
  }

  function onModeChange(cb) {
    suscriptoresModo.push(cb);
  }

  function emitirComando(nombre) {
    registrar(`overlay: comando ${nombre}`);
    manejarComando(nombre);
    suscriptores.forEach((cb) => { cb(nombre); });
  }

  function manejarComando(nombre) {
    if (nombre === 'record') {
      empezarGrabacion();
      return;
    }
    if (nombre === 'run') {
      // Rearmar es parte de ▶: si no, el run siguiente nacería ya cancelado y
      // el watcher pararía en su primera vuelta por la regla 1.
      ejecutando = true;
      cancelado = false;
      return;
    }
    if (nombre === 'stop') {
      cancelado = true;
      ejecutando = false;
      return;
    }
    if (nombre === 'panel') {
      alternarPanel();
      return;
    }
    if (nombre === 'dryRun') {
      settings.dryRun = !settings.dryRun;
      registrar(`overlay: dryRun ${settings.dryRun ? 'encendido' : 'APAGADO'}`);
      refrescarColor();
      return;
    }
    if (nombre === 'salir') {
      // Cancelar ANTES de soltar: el bucle corre en un worker y mira
      // `isCancelled` en cada vuelta. Cerrarle la interfaz sin avisarle lo
      // dejaria dando vueltas contra unas vistas que ya no existen.
      cancelado = true;
      ejecutando = false;
      registrar('overlay: salir — se cierra la interfaz y con ella el script');
      release();
    }
  }

  function isRunning() { return ejecutando; }
  function isCancelled() { return cancelado; }

  // --- estado de la burbuja ------------------------------------------------
  //
  // Descarta el texto igual al último: el watcher publica en cada transición y
  // repintar por frame es trabajo del hilo de interfaz a cambio de nada.
  function setStatus(texto) {
    if (texto === ultimoEstado) return;
    ultimoEstado = texto;
    if (!burbuja) return;
    pintar(() => {
      const vista = vistaDe(burbuja, 'estado');
      if (vista) vista.setText(texto);
    });
  }

  // --- arranque ------------------------------------------------------------
  //
  // `floaty.window` LANZA sin permiso de superposición, así que comprobarlo es
  // condición para crear nada. Denegado: se abren los ajustes UNA vez (es la
  // única vía por la que el permiso puede llegar a concederse) y se sale con
  // `false`. No se vuelve a comprobar: el usuario no ha tenido ocasión de
  // tocar nada todavía, así que un segundo `hasPermission()` solo devolvería
  // lo mismo, y encadenarlos es exactamente el reintento que §S prohíbe.
  function crearBurbuja() {
    burbuja = floaty.window(LAYOUT_BURBUJA);
    burbuja.setPosition(0, 300);
    burbuja.exitOnClose();
    COMANDOS.forEach((nombre) => {
      enlazar(burbuja, nombre, () => { emitirComando(nombre); });
    });
    registrar('overlay: burbuja creada');
  }

  function start() {
    if (burbuja) return true;

    if (!floaty.hasPermission()) {
      floaty.requestPermission();
      toast('Sin permiso de superposición: no puedo mostrar la burbuja');
      registrar('overlay: permiso de superposición denegado, saliendo sin reintento');
      return false;
    }

    // Carga única de la capa device. El store en memoria es la fuente de
    // verdad del run; `store-fs` persiste como efecto y nadie relee el JSON.
    deviceTargets = storeFs.loadDevice(settings.deviceStorePath) || {};

    crearBurbuja();
    refrescarColor();

    // AutoJS6 termina el script en cuanto `main()` retorna: la ventana `floaty`
    // NO lo mantiene vivo por si sola. `exitOnClose()` hace lo contrario —matar
    // el script cuando se cierra la burbuja— y solo tiene sentido si algo mas lo
    // sostiene. Ese algo es un temporizador pendiente, que es lo que mantiene
    // vivo el bucle del runtime; el ejemplo oficial de `floaty` sobrevive sus
    // 1,5 s por el `setTimeout` que lo cierra, no por la ventana.
    //
    // Comprobado en dispositivo el 2026-09-14: «overlay: burbuja creada» y en la
    // linea siguiente «terminó en 8,363 segundos», sin error y sin burbuja.
    latido = setInterval(() => {}, LATIDO_MS);
    return true;
  }

  function release() {
    cerrarPicker();
    if (panelVista && panelVisible) {
      panelVisible = false;
      pintar(() => { panelVista.hide(); });
    }
    if (burbuja) {
      burbuja.close();
      burbuja = null;
    }
    // Sin esto el script sobrevive a su propia interfaz: el latido solo existe
    // para que no muera mientras la burbuja esta en pantalla.
    if (latido !== null) {
      clearInterval(latido);
      latido = null;
    }
    registrar('overlay: liberado');
  }

  return {
    start: start,
    setStatus: setStatus,
    onCommand: onCommand,
    onModeChange: onModeChange,
    isRunning: isRunning,
    isCancelled: isCancelled,
    release: release,
  };
}

// La forma del id, que es una sola para las dos capas del store: la fija
// `add-tap-task.md` §Rules regla 1 y la comparte `target-store.slugify`.
const ID_MIN = 3;
const ID_MAX = 32;

// Los cinco controles de la burbuja. El id del control ES el comando que
// emite: una sola lista, y el layout no puede desalinearse del dispatch.
const COMANDOS = ['record', 'run', 'stop', 'dryRun', 'panel', 'salir'];

// Acciones de MotionEvent que la máquina entiende. Los enteros son los de
// `android.view.MotionEvent`; los nombres, la forma en que un doble puede
// escribir lo mismo sin traerse Android a Node.
// ACTION_CANCEL (3) NO está: aborta el gesto, y tratarlo como UP cerraría un
// rectángulo que el usuario no llegó a soltar.
const TIPOS_TOQUE = {
  0: 'DOWN', 1: 'UP', 2: 'MOVE',
  DOWN: 'DOWN', UP: 'UP', MOVE: 'MOVE',
  ACTION_DOWN: 'DOWN', ACTION_UP: 'UP', ACTION_MOVE: 'MOVE',
};

// El picker: un lienzo a pantalla completa que se come los toques, con el
// único control que puede quedar accesible mientras graba.
const LAYOUT_PICKER = [
  // Fondo EXPLICITO y casi transparente. Sin declararlo, el picker salia gris
  // opaco y tapaba la pantalla entera: comprobado en dispositivo el 2026-09-15,
  // con el juego invisible debajo — y recuadrar lo que no se ve no se puede.
  // El tinte no es decoracion: es la unica senal de que el selector esta
  // armado y comiendose los toques.
  // UN solo cambio sobre el layout que inflaba: el `bg` del frame. La version
  // anterior traia tres a la vez —`gravity` en el frame, `bg` en el canvas y
  // tamano explicito en el boton— y el dispositivo devolvio «view must not be
  // null» en `setTouchable`, es decir, el layout no llego a inflarse. Cual de
  // los tres lo rompio no se sabe, y por eso vuelven los tres.
  '<frame id="raiz" bg="#22000000">',
  // `lienzo` es SOLO la superficie que recibe los toques: nadie dibuja en el.
  // Cuando era un `<canvas>` pintaba su fondo por defecto —gris opaco— y tapaba
  // el juego, que es lo unico que hay que ver para poder recuadrarlo
  // (comprobado en dispositivo el 2026-09-15, tambien con `bg` en el frame:
  // el gris venia del canvas, no del frame). Un `<frame>` vacio no pinta nada y
  // recibe los toques igual.
  '<frame id="lienzo" w="*" h="*"/>',
  // Tamano EXPLICITO. Sin el, este boton se estiraba a toda la ventana, y como
  // un `Button` de Android trae fondo propio, ESE era el rectangulo gris que
  // tapaba el juego — con el ✕ centrado dentro y el borde del juego asomando
  // por los insets de su fondo. No era un ✕ mal colocado sobre una pantalla
  // gris: el ✕ ERA la pantalla gris. Medido el 2026-09-15 con una `rawWindow`
  // sin fondo declarado, que salio transparente: el gris no lo pinta la
  // ventana, lo pintaba esta vista.
  '<button id="cancelar" text="✕" w="48" h="48"/>',
  '</frame>',
].join('');

// Los cinco controles llevan ancho EXPLICITO. Sin el, un `<button>` de Android
// arrastra su minWidth de 64dp mas los insets de su fondo, y los cinco no caben
// en el ancho que mide la ventana `floaty`: comprobado en dispositivo el
// 2026-09-14, se veian `●` `▶` `■` y medio control, con `dryRun` y `panel`
// fuera de pantalla — es decir, sin panel y sin poder apagar el dryRun.
const LADO_CONTROL = 38;

const LAYOUT_BURBUJA = [
  '<vertical id="raiz" bg="#cc000000" padding="4">',
  '<text id="estado" textSize="10sp" textColor="#ffffff"/>',
  '<horizontal>',
  boton('record', '●'),
  boton('run', '▶'),
  boton('stop', '■'),
  boton('dryRun', '🛡'),
  boton('panel', '☰'),
  boton('salir', '✕'),
  '</horizontal>',
  '</vertical>',
].join('');

function boton(id, texto) {
  return `<button id="${id}" text="${texto}" w="${LADO_CONTROL}" h="${LADO_CONTROL}" textSize="15sp" padding="0"/>`;
}

module.exports = { createOverlay: createOverlay };
