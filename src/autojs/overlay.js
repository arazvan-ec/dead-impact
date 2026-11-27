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

// Cada cuantos latidos el latido DICE que sigue ahi. Hasta aqui no decia nada,
// y ese silencio es justo lo que impide leer el log del movil cuando la burbuja
// desaparece: un log que calla no distingue «el sistema ha ocultado la ventana y
// el script sigue vivo» de «el proceso ha muerto y con el la ventana». Son dos
// averias distintas —una se arregla en los ajustes del movil y la otra no— y
// desde fuera se ven igual. Con la linea, la ultima marca de tiempo lo dice.
const LATIDOS_POR_LINEA = 30;

// createOverlay(deps) -> {start, setStatus, onCommand, onModeChange, onFlowSelected,
//   setFlowActive, isRunning, isCancelled, isReleased, withoutBubble,
//   isPanelOpen, release}
// `deps.routePad` (opcional) es el panel de rutas de `route-pad.js`: 🧭 lo abre,
// ■ lo para y soltar la interfaz lo cierra.
// `deps.places` (opcional) es el 📍 de `places.js`: `mark(sinBurbuja)` guarda el
// sitio actual; el overlay solo pone la burbuja a un lado mientras captura.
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
  // Latidos dados desde `start`. Es lo que convierte el latido en un reloj
  // legible desde el log del movil: sin el, la linea de vida no puede decir
  // cuanto lleva viva la burbuja.
  let pulsos = 0;
  // Repintados que se ha comido una ventana que no responde. Es un contador y no
  // un booleano porque lo que cuenta es CUANTOS: con el bucle en marcha, el
  // estado se publica en cada transicion, y una linea por intento enterraria el
  // log justo cuando hay que leerlo.
  let repintadosPerdidos = 0;
  let picker = null;
  // El marco de previsualización y el último rectángulo pintado en él. El
  // segundo no es una caché: un MOVE por fotograma con el dedo quieto repetiría
  // la misma reposición de ventana 60 veces por segundo.
  let marco = null;
  let marcoRect = null;
  // `floaty` no tiene lectura de posición, así que la de la burbuja se lleva
  // aquí: es el origen desde el que suma cada arrastre.
  let burbujaPos = null;
  let arrastre = null;
  let deviceTargets = {};
  let ejecutando = false;
  let cancelado = false;
  // Flujos (docs/plans/campamento-flows.md, PR-2). `flujoActivo` es la llave
  // del kill-switch de la tecla: bajar volumen solo cancela cuando hay un flujo
  // en marcha, y solo entonces se le quita al volumen su función. `eligiendo`
  // evita dos diálogos de selección a la vez. `teclaArmada` dice si
  // `events.observeKey()` aceptó: si no, ■ es la única parada.
  let flujoActivo = false;
  let eligiendo = false;
  let marcandoSitio = false;
  let teclaArmada = false;
  let liberado = false;
  let ultimoEstado = null;
  let estadoGrabacion = null;
  let ultimoFrame = null;
  const suscriptores = [];
  // Suscriptores al cambio de modo. Es un canal aparte del de comandos porque
  // lleva datos (que id y a que modo) y porque quien lo necesita es el bucle,
  // no la interfaz: el watcher relee `cfg.mode` en cada vuelta y sin este aviso
  // el cfg que tiene en la mano no se entera de lo que toco el panel.
  const suscriptoresModo = [];
  // Quien arranca el flujo elegido en la burbuja. Canal aparte del de comandos
  // por lo mismo que el de modos: lleva un dato (el id) y quien lo necesita es
  // `main.js`, que es el que sabe cargar, validar y correr.
  const suscriptoresFlujo = [];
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
  //
  // Y un solo sitio donde contener lo que lance. `ui.run` POSTEA al hilo de la
  // interfaz: lo que se rompa dentro del callback no vuelve por el `return` de
  // esta función, así que ningún `try` de quien llama puede verlo — en el
  // dispositivo se va como excepción no capturada del hilo de la interfaz, que
  // se lleva el script entero sin dejar rastro en el log. Es una muerte
  // silenciosa por construcción, y es exactamente la forma del fallo que se está
  // persiguiendo: `setPosition` sobre una ventana que el sistema ya ha quitado
  // de encima lanza `IllegalArgumentException` («View not attached to window
  // manager»), y eso pasa justo al abrir el juego, cuando la pantalla gira y el
  // latido reacota por primera vez desde el arranque.
  //
  // Capturar aquí cambia «el script muere sin decir nada» por «la interfaz se
  // queda como estaba y el log lo cuenta». En Node no se ve la diferencia
  // —`ui.run` del doble ejecuta inline y la excepción sí volvería—: por eso lo
  // que la suite puede fijar es DÓNDE se captura, no qué pasa en el hilo.
  //
  // Se dice UNA vez por racha, y se dice tambien cuando la racha termina. Que la
  // ventana deje de responder y vuelva a responder al rato es la firma de esta
  // averia —el sistema la tapa mientras el juego manda y la devuelve al salir—,
  // asi que las dos horas juntas valen mas que cualquiera de las dos sola.
  function pintar(fn) {
    ui.run(() => {
      try {
        fn();
        if (repintadosPerdidos === 0) return;
        registrar(`overlay: la ventana vuelve a responder (${repintadosPerdidos}`
          + ' repintados perdidos)');
        repintadosPerdidos = 0;
      } catch (error) {
        repintadosPerdidos += 1;
        if (repintadosPerdidos === 1) {
          registrar(`overlay: no se pudo repintar (${error.message})`);
        }
      }
    });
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

    abrirMarco();

    registrar('overlay: picker abierto (pantalla completa, consume los toques)');
  }

  // El marco nace con el picker —en el hilo de la interfaz, que es de donde
  // viene el ●— y no en el primer MOVE: ese llega desde el worker cuando lo
  // dispara la vuelta de la captura, y crear ventanas fuera del hilo de la
  // interfaz es exactamente la clase de cosa que en este repo solo se descubre
  // en el móvil. Nace con tamaño 0, que en `floaty` es la forma de estar
  // oculto (lo mismo que hace `ocultar()`).
  //
  // Su try/catch es propio y NO el de `empezarGrabacion`: que falle el picker
  // aborta la grabación —sin él, grabar pulsaría el juego—, pero que falle el
  // marco solo quita la previsualización.
  function abrirMarco() {
    try {
      marco = floaty.rawWindow(LAYOUT_MARCO);
      // `setSize(0, 0)` es lo PRIMERO que se hace, y el orden es la
      // salvaguarda: una `rawWindow` recién creada ya está en pantalla con su
      // tamaño por defecto, así que cualquier llamada que se ponga delante deja
      // un rectángulo verde sobre el juego si lanza. Y `setTouchable` es
      // exactamente la que el dispositivo vio lanzar («view must not be null»,
      // 2026-09-14) con un layout que no llegó a inflarse.
      marco.setSize(0, 0);
      marco.setPosition(0, 0);
      // El marco no se come los toques: el picker tiene que seguir viendo el
      // arrastre que lo dibuja.
      marco.setTouchable(false);
    } catch (error) {
      // Cerrar lo que SÍ se creó. Sin esto, `marco = null` deja una ventana
      // abierta, visible y sin referencia: no la alcanzan ni `ocultarMarco`, ni
      // `cerrarMarco`, ni `release()`, y sale dentro de la plantilla.
      if (marco) {
        try {
          marco.close();
        } catch (alCerrar) {
          registrar(`overlay: el marco tampoco se pudo cerrar (${alCerrar.message})`);
        }
      }
      marco = null;
      marcoRect = null;
      registrar(`overlay: el marco no abrió (${error.message}); se graba sin previsualización`);
    }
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
    cerrarMarco();
    soltarFrame();
    pintar(() => { cerrando.close(); });
    registrar('overlay: picker cerrado');
  }

  // --- marco: la única señal de qué se está recuadrando --------------------
  //
  // El picker no dibuja nada —su lienzo es un `<frame>` vacío desde que el
  // `<canvas>` resultó ser quien pintaba el gris opaco (2026-09-14)— y con él se
  // fue la vista previa que `recorder-machine` da por hecha («el overlay lee
  // `state.rect`»). Sin marco el arrastre es a CIEGAS: lo primero que dice qué
  // se recuadró es el self-test, cuando ya no hay nada que corregir. Comprobado
  // con el owner el 2026-09-16.
  //
  // Es una ventana propia y no una vista dentro del picker porque una `floaty`
  // se mueve y se redimensiona con `setPosition`/`setSize` —lo único que este
  // repo ha visto funcionar en el dispositivo— mientras que reposicionar una
  // vista hija en caliente exige atributos de layout que nadie ha probado aquí.
  function pintarMarco(rect) {
    // Sin marco se graba igual, solo que a ciegas: `abrirMarco` ya lo dijo.
    if (!marco) return;
    if (marcoRect && marcoRect[0] === rect[0] && marcoRect[1] === rect[1]
        && marcoRect[2] === rect[2] && marcoRect[3] === rect[3]) {
      return;
    }

    marcoRect = rect;
    const ventana = marco;
    pintar(() => {
      ventana.setPosition(rect[0], rect[1]);
      ventana.setSize(rect[2], rect[3]);
    });
  }

  // Ocultar es poner el tamaño a cero, no cerrar: `floaty` no tiene show/hide y
  // el tamaño ES la visibilidad (lo mismo que hace `ocultar()` con la burbuja).
  // Cerrarlo y reabrirlo dejaría la creación de ventanas colgando de un hilo
  // que no es el de la interfaz.
  // Incondicional a propósito: la guarda por `marcoRect` ahorraba un `ui.run` y
  // abría una carrera. `marcoRect` se escribe fuera del `ui.run` y el tamaño se
  // aplica dentro, así que un `pintarMarco` del hilo de la interfaz cruzado con
  // un `ocultarMarco` del worker puede dejar `marcoRect` en null con la ventana
  // todavía visible — y el `ocultar()` siguiente, el de antes de capturar, se
  // saldría por esa guarda. Un `ui.run` de más no vale la salvaguarda más cara
  // del repo.
  function ocultarMarco() {
    if (!marco) return;
    marcoRect = null;
    const ventana = marco;
    pintar(() => { ventana.setSize(0, 0); });
  }

  function cerrarMarco() {
    if (!marco) return;
    const cerrando = marco;
    marco = null;
    marcoRect = null;
    pintar(() => { cerrando.close(); });
  }

  // Cuadrado centrado en el punto de acción: grande para verse sobre el juego,
  // pequeño para no tapar justo lo que se va a pulsar.
  function rectDelPunto(punto) {
    // En dp convertidos, como el margen de la burbuja: un lado fijo en píxeles
    // sale del tamaño de un dedo en un móvil denso y de un cartel en uno que no.
    const lado = Math.round(LADO_PUNTO * densidad());
    const mitad = Math.round(lado / 2);
    return [punto.x - mitad, punto.y - mitad, lado, lado];
  }

  // El ultimo punto marcado, que es el que el marco señala. Desde
  // `tap-sequence` la maquina lleva una LISTA de puntos de accion en vez de uno
  // suelto: leer el ultimo es lo que mantiene el marco enseñando el punto
  // recien tocado tanto en una grabacion de un toque como a mitad de secuencia.
  function ultimoPunto(estado) {
    const puntos = estado.actionPoints;
    if (!puntos || !puntos.length) return null;
    return puntos[puntos.length - 1];
  }

  // El marco lo dicta el STATE y nunca el evento: la máquina ya normaliza el
  // rectángulo en cada MOVE (regla 2) y deja escrito que el overlay lo lee de
  // ahí. Normalizarlo otra vez aquí sería una segunda copia de esa política, y
  // la que se quedaría atrás.
  function sincronizarMarco() {
    const estado = estadoGrabacion;
    if (!estado) return ocultarMarco();

    if (estado.phase === 'PICK_TRIGGER') {
      // Solo mientras el dedo sigue abajo: sin `origin` no hay arrastre en
      // curso y el `rect` que queda es el del intento anterior.
      if (estado.origin && estado.rect) return pintarMarco(estado.rect);
      return ocultarMarco();
    }

    // En PICK_ACTION el recuadro tiene que seguir viéndose: la diferencia entre
    // tocar DENTRO (pulsar el propio disparador, que lo sigue allá donde
    // aparezca) y tocar FUERA (un punto fijo) es la decisión que se toma en
    // esta fase, y sin ver el rectángulo se toma a ojo.
    if (estado.phase === 'PICK_ACTION' && estado.rect) return pintarMarco(estado.rect);

    // Elegido el punto, el marco pasa a señalar DÓNDE se va a pulsar: es la
    // única confirmación de que el toque se registró donde el owner creía. Un
    // punto nulo es «pulsar el propio disparador», y entonces lo que hay que
    // enseñar es el rectángulo.
    if (FASES_CON_PUNTO[estado.phase] && estado.rect) {
      const punto = ultimoPunto(estado);
      return pintarMarco(punto ? rectDelPunto(punto) : estado.rect);
    }

    return ocultarMarco();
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

    // ANTES de encolar los efectos, y no después: el `UP` que cierra el
    // rectángulo emite `HIDE_OVERLAY` + `CAPTURE`, y un marco que siguiera en
    // pantalla saldría dentro del PNG. Es el mismo fallo que el orden de esos
    // dos efectos evita para la burbuja, así que se cierra por las dos vías
    // —aquí por cambio de fase y en `ocultar()` por si acaso—.
    //
    // Y en try/catch: pintar es una AYUDA, y una excepción de `floaty` aquí
    // —entre el state ya avanzado y el `encolar`— dejaría la grabación sin su
    // `HIDE_OVERLAY`+`CAPTURE`, colgada con el picker comiéndose los toques.
    try {
      sincronizarMarco();
    } catch (error) {
      registrar(`overlay: no se pudo pintar el marco (${error.message}); la grabación sigue`);
    }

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
      } catch (error) {
        // Lo que se ejecuta aqui es TODO lo bloqueante —capturar, preguntar,
        // escribir el PNG, escribir el JSON— y cualquiera de esas cosas puede
        // lanzar en el movil. Sin esta red, el efecto que lanza se lleva la
        // interfaz con el: el `HIDE_OVERLAY` de la regla 3 ya ha puesto la
        // burbuja y el picker a tamano CERO, y el `SHOW_OVERLAY` que los
        // devuelve vive en un efecto posterior que ya no se ejecuta. Lo que
        // queda en pantalla es nada, y debajo un picker que sigue vivo
        // comiendose cada toque: sin burbuja, sin ■ y sin forma de salir.
        //
        // Comprobado en dispositivo el 2026-09-17: pedir la proyeccion de
        // captura desde fuera de AutoJS6 lanzo por timeout en mitad del
        // `CAPTURE`, y el owner se quedo sin interfaz con el script vivo
        // («overlay: vivo 30s» seguia latiendo). El throw concreto ya no ocurre
        // —lo arregla `screen.capture()`—, pero la clase entera sigue ahi.
        //
        // Se deshace la grabacion ENTERA, no se reintenta: a medio camino, la
        // maquina tiene un estado que ya no se corresponde con lo que hay en
        // pantalla, y lo unico que el owner puede hacer es volver a pulsar ●.
        registrar(`overlay: la grabación se ha parado por un error (${error.message})`);
        toast('La grabación se ha parado: vuelve la burbuja');
        cola.length = 0;
        // Un 📍 encolado detrás del efecto que lanzó se acaba de descartar con
        // la cola, y con él el `finally` de `marcarSitioAhora` que baja el
        // cerrojo: sin esto 📍 quedaba bloqueado hasta reiniciar.
        marcandoSitio = false;
        mostrar();
        cerrarPicker();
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
    // El marco es overlay como la burbuja: si sobrevive a este paso, sale
    // dentro de la plantilla. No basta con que `sincronizarMarco` lo haya
    // cerrado ya en la transición; esto es lo que lo garantiza venga de donde
    // venga el `HIDE_OVERLAY`.
    ocultarMarco();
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

  // El selector de flujos: la lista sale de `deps.flows()` (que ya viene
  // validada: aquí no se ofrece nada que no pueda correr) y se enseña con
  // `dialogs.select`, que desde un hilo que no es el de la interfaz BLOQUEA y
  // devuelve el índice elegido, o -1 si se cancela. Solo un índice de verdad
  // arranca nada: cualquier otra cosa (-1, undefined) es cancelar.
  function elegirFlujo() {
    try {
      const lista = typeof deps.flows === 'function' ? deps.flows() : [];
      if (!lista || lista.length === 0) {
        registrar('overlay: flujos — no hay ninguno válido en data/flows/');
        toast('No hay flujos válidos en data/flows/');
        return;
      }
      const indice = dialogs.select('Flujos', lista.map((flujo) => flujo.title));
      if (typeof indice !== 'number' || indice < 0 || indice >= lista.length) {
        registrar('overlay: flujos — selección cancelada');
        return;
      }
      const elegido = lista[indice];
      registrar(`overlay: flujo elegido '${elegido.id}'`);
      // Rearmar es parte de arrancar, como en ▶: un ■ anterior dejó `cancelado`
      // en true y el flujo nacería ya parado. La llave del kill-switch se alza
      // aquí y no cuando `main.js` lo lance, para que no haya hueco en el que se
      // pueda elegir otro.
      cancelado = false;
      ejecutando = true;
      setFlowActive(true);
      suscriptoresFlujo.forEach((cb) => { cb(elegido.id); });
    } finally {
      eligiendo = false;
    }
  }

  function ejecutarEfecto(efecto) {
    if (efecto.type === 'HIDE_OVERLAY') return ocultar();
    if (efecto.type === 'SHOW_OVERLAY') return mostrar();
    if (efecto.type === 'CAPTURE') return capturar();
    // La pregunta que cierra la lista de puntos de una secuencia. Es lo unico
    // que puede cerrarla: la maquina no sabe cuantos puntos hay, y el picker no
    // distingue «otro punto» de «ya termine» mirando un toque.
    //
    // Por dialogo y no por un control nuevo en el picker: el layout del picker
    // es el que el dispositivo ya rechazo una vez por traer una vista de mas
    // («view must not be null»), mientras que `prompts.confirm` es el camino
    // que la pregunta del verify ya recorre en el movil.
    //
    // El texto vive aqui, como el del verify: en la maquina viven los AVISOS
    // del flujo (spec §N), y las preguntas las redacta quien abre el dialogo.
    if (efecto.type === 'ASK_MORE') {
      const otro = deps.prompts.confirm('¿Hay otro punto que pulsar después?');
      entra({ type: 'MORE', more: otro === true });
      return undefined;
    }
    if (efecto.type === 'ASK_VERIFY') {
      const gone = deps.prompts.confirm('¿El disparador desaparece al pulsarlo?');
      entra({ type: 'VERIFY', gone: gone === true });
      return undefined;
    }
    if (efecto.type === 'ASK_NAME') return pedirNombre();
    if (efecto.type === 'PICK_FLOW') return elegirFlujo();
    if (efecto.type === 'MARK_PLACE') return marcarSitioAhora();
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
    // La línea de la burbuja, que es overlay NUESTRO: `HIDE_OVERLAY` la retira
    // antes de capturar y un toast del sistema no (ver `recorder-machine`
    // §avisos de progreso). Se registra igual que el toast: en el móvil nadie
    // mira el log, pero al depurar es lo único que queda de lo que se vio.
    if (efecto.type === 'STATUS') {
      setStatus(efecto.text);
      registrar(`overlay: estado ${efecto.text}`);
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
    // Lo que el panel ENSEÑA, no lo que debería enseñar. Un panel vacío y uno
    // cuyas filas no responden al toque se ven igual desde fuera —el owner
    // pulsa y no pasa nada— y hasta aquí el log no los distinguía: conmutar
    // deja línea, no conmutar no dejaba ninguna. Con esta, la ausencia de
    // `'<id>' pasa a …` después de ver las filas señala al toque, y un panel
    // sin filas se delata solo.
    registrar(`overlay: panel con ${filas.length} filas`
      + (filas.length ? ` (${filas.map((f) => `${f.id}=${f.mode}`).join(', ')})` : ''));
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

  function onFlowSelected(cb) {
    suscriptoresFlujo.push(cb);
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
      // ■ también corta una prueba del panel de rutas (entre pasos). Es un
      // aviso y no la bandera `cancelado`: esa se queda puesta hasta el próximo
      // ▶, y una prueba posterior nacería ya parada.
      if (deps.routePad) deps.routePad.stop();
      return;
    }
    if (nombre === 'panel') {
      alternarPanel();
      return;
    }
    if (nombre === 'flujos') {
      // Dos flujos a la vez serían dos dueños de los taps; y un segundo diálogo
      // encima del primero no tiene sentido. Un toast aquí es el único aviso que
      // se puede dar: el flujo en curso ya ocupa la línea de estado.
      if (flujoActivo) {
        registrar('overlay: flujos — ya hay un flujo en marcha, ■ lo para');
        toast('Ya hay un flujo en marcha: ■ lo para');
        return;
      }
      // Con el panel 🧭 abierto, una ruta lanzada desde ⛓ caminaría a la vez
      // que las flechas del panel: dos dueños del joystick. Se cierra primero.
      if (deps.routePad && deps.routePad.isOpen()) {
        registrar('overlay: flujos — el panel 🧭 está abierto, ciérralo primero');
        setStatus('Cierra el panel 🧭 antes de elegir un flujo');
        return;
      }
      if (eligiendo) return;
      eligiendo = true;
      // `dialogs.select` bloquea hasta que el owner contesta: al worker, como
      // todo lo bloqueante, y nunca al hilo de la interfaz.
      encolar([{ type: 'PICK_FLOW' }]);
      return;
    }
    if (nombre === 'rutas') {
      abrirRutas();
      return;
    }
    if (nombre === 'sitio') {
      marcarSitio();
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

  // 🧭: el panel de flechas para grabar rutas. Grabar es MOVER de verdad al
  // personaje, así que con 🛡 encendido no abre nada y lo dice: `dryRun` sigue
  // suprimiendo todos los gestos sin excepción, y un panel que parece grabar pero
  // no mueve apuntaría una ruta que nadie ha caminado. Va por la línea de estado
  // y no por toast (ver `TEXTO_RUTAS_DRYRUN` y LEARNINGS sobre toasts).
  function abrirRutas() {
    if (!deps.routePad) {
      registrar('overlay: rutas — sin panel de rutas cableado');
      return;
    }
    if (settings.dryRun !== false) {
      registrar('overlay: rutas — 🛡 encendido, no se abre: grabar es mover de verdad');
      setStatus(TEXTO_RUTAS_DRYRUN);
      return;
    }
    if (flujoActivo) {
      registrar('overlay: rutas — hay un flujo en marcha, ■ lo para');
      setStatus(TEXTO_RUTAS_FLUJO);
      return;
    }
    deps.routePad.open(densidad());
  }

  // 📍: guardar el sitio donde está el personaje. Solo mira el minimapa (ni un
  // gesto), así que vale con 🛡 encendido. Con un flujo en marcha no: el
  // personaje se estaría moviendo y la captura competiría con la del corredor.
  // `marcandoSitio` cubre todo el tiempo que el worker está dentro, nombre
  // incluido: una segunda pulsación encolada preguntaría otra vez al terminar.
  function marcarSitio() {
    if (!deps.places) {
      registrar('overlay: sitio — sin módulo de sitios cableado');
      return;
    }
    if (flujoActivo) {
      registrar('overlay: sitio — hay un flujo en marcha, ■ lo para');
      setStatus(TEXTO_SITIO_FLUJO);
      return;
    }
    // El panel ☰ y el pad 🧭 son ventanas encima del juego y NO se ocultan al
    // capturar (solo la burbuja): pueden tapar el minimapa y salir dentro de la
    // referencia o de la búsqueda. Más simple que ocultarlos: no se mira con ellos.
    if (panelVisible) {
      registrar('overlay: sitio — el panel ☰ está abierto, ciérralo primero');
      setStatus(TEXTO_SITIO_PANEL);
      return;
    }
    if (deps.routePad && deps.routePad.isOpen()) {
      registrar('overlay: sitio — el panel 🧭 está abierto, ciérralo primero');
      setStatus(TEXTO_SITIO_RUTAS);
      return;
    }
    if (marcandoSitio) {
      registrar('overlay: sitio — ya hay un 📍 en curso');
      return;
    }
    marcandoSitio = true;
    encolar([{ type: 'MARK_PLACE' }]);
  }

  // Con la burbuja oculta: se arrastra a cualquier parte, también encima del
  // minimapa, y saldría dentro de la referencia. Mismo orden que `capturar`:
  // ocultar, esperar a que el compositor la retire, y solo entonces mirar.
  function sinBurbuja(fn) {
    ocultar();
    try {
      sleep(MS_TRAS_OCULTAR);
      return fn();
    } finally {
      mostrar();
    }
  }

  // Corre en el worker. Lo que lance NO puede llegar a la red de `arrancarWorker`,
  // que está pensada para la grabación y la daría por parada.
  function marcarSitioAhora() {
    // Se vuelve a mirar al ejecutar: un 📍 encolado detrás del selector ⛓ se
    // ejecutaría con el flujo recién elegido moviendo al personaje.
    if (flujoActivo) {
      marcandoSitio = false;
      registrar('overlay: 📍 descartado, empezó un flujo mientras esperaba');
      setStatus(TEXTO_SITIO_FLUJO);
      return;
    }
    try {
      deps.places.mark(sinBurbuja);
    } catch (error) {
      registrar(`overlay: 📍 ha fallado (${error.message})`);
      setStatus('📍 Ha fallado: mira el log');
    } finally {
      marcandoSitio = false;
    }
  }

  function isRunning() { return ejecutando; }
  function isCancelled() { return cancelado; }
  function isReleased() { return liberado; }

  // --- kill-switch de la tecla ------------------------------------------------
  //
  // ■ es una vista de la burbuja y la burbuja puede quedar tapada, o el dedo no
  // llegar a tiempo con el juego en pantalla; bajar volumen es la parada que se
  // alcanza a ciegas. Es API verificada contra `aj6-int-events.d.ts`:
  // `events.observeKey()`, `events.onKeyDown(tecla, cb)` y
  // `events.setKeyInterceptionEnabled(tecla, bool)`.
  //
  // `observeKey()` LANZA si el servicio de accesibilidad no tiene activada la
  // observación de teclas (ajuste de AutoJS6), y el script tiene que arrancar
  // igual: sin tecla, ■ sigue siendo la parada. Se arma aquí, en el hilo
  // principal (el que llama a `start()`), porque los listeners se despachan en
  // el bucle de eventos del hilo que los registró y el del flujo bloquea.
  function armarTeclaDeParada() {
    try {
      events.observeKey();
      events.onKeyDown(TECLA_DE_PARADA, () => {
        // Fuera de un flujo la tecla no cancela nada: es el volumen del juego.
        if (!flujoActivo) return;
        cancelado = true;
        registrar('overlay: bajar volumen — se cancela el flujo');
      });
      teclaArmada = true;
      registrar('overlay: tecla de parada armada (bajar volumen)');
    } catch (error) {
      teclaArmada = false;
      registrar(`overlay: sin tecla de parada (${error.message}); ■ es la única forma de parar un flujo.`
        + ' Activa la observación de teclas de AutoJS6 en sus ajustes de accesibilidad');
    }
  }

  // `main.js` lo baja cuando el flujo termina; el overlay lo sube al elegirlo.
  // La intercepción solo vive mientras dura el flujo: dejarla puesta le quitaría
  // al owner el volumen del móvil todo el tiempo que el script esté vivo.
  function setFlowActive(activo) {
    flujoActivo = activo === true;
    if (!teclaArmada) return;
    try {
      events.setKeyInterceptionEnabled(TECLA_DE_PARADA, flujoActivo);
    } catch (error) {
      registrar(`overlay: no se pudo ${flujoActivo ? 'interceptar' : 'soltar'} la tecla de parada (${error.message})`);
    }
  }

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
    const d = densidad();
    burbujaPos = {
      x: Math.round(POSICION_BURBUJA.x * d),
      y: Math.round(POSICION_BURBUJA.y * d),
    };
    burbuja.setPosition(burbujaPos.x, burbujaPos.y);
    burbuja.exitOnClose();
    COMANDOS.forEach((nombre) => {
      enlazar(burbuja, nombre, () => { emitirComando(nombre); });
    });

    // El asa es la LÍNEA DE ESTADO, no la ventana entera: los ocho controles
    // consumen su propio toque, así que un listener en la raíz solo recibiría
    // lo que cae fuera de ellos — pero eso es un detalle de Android que no se
    // puede afirmar desde Node. La línea de estado es una vista con límites
    // propios, y por eso esto se puede probar aquí y no solo en el móvil.
    const asa = vistaDe(burbuja, 'estado');
    if (!asa) throw new Error("overlay: el layout de la burbuja no declara 'estado'");
    asa.setOnTouchListener(alArrastrarBurbuja);
    setStatus(TEXTO_ASA);

    registrar('overlay: burbuja creada');
  }

  // --- mover la burbuja ----------------------------------------------------
  //
  // `floaty.window` no trae arrastre, así que la burbuja nacía clavada en
  // (0, 300) y tapaba lo que hubiera debajo para siempre. Con el juego en
  // horizontal eso es el tercio izquierdo de un panel, y recuadrar lo que la
  // burbuja tapa no se puede: comprobado con el owner el 2026-09-16, sobre la
  // pantalla que quería automatizar.
  //
  // Se implementa con las dos primitivas que este repo YA ha visto funcionar en
  // el dispositivo: `setOnTouchListener` sobre una vista hija (la del picker) y
  // `setPosition` sobre la ventana (la de aquí arriba). AutoJS6 declara además
  // `setAdjustEnabled`, pero eso es otra cosa: mete la ventana en SU modo de
  // ajuste —uno en el que se entra y se sale, y en el que la ventana se mueve
  // sola— y entonces `burbujaPos` deja de ser lo que se ve. Si algún día se usa,
  // la posición hay que leerla con `getX()/getY()` y no llevarla aquí.
  function alArrastrarBurbuja(a, b) {
    const bruto = b === undefined ? a : b;
    const evento = traducirToque(bruto);

    // Un evento que no se traduce es el FIN del gesto, no un evento a ignorar:
    // Android manda `ACTION_CANCEL` justo cuando la ventana se mueve bajo el
    // dedo, que es lo que hace este arrastre, y los de multitáctil traen el
    // índice del puntero en los bits altos. Reteniendo el ancla vieja, el MOVE
    // siguiente movería la burbuja por el salto entre ese ancla y otro dedo.
    //
    // No se consume: devolver `true` a ciegas dejaría a Android sin el gesto y
    // a la burbuja sin saber por qué.
    if (!evento || !burbujaPos) {
      arrastre = null;
      return false;
    }

    if (evento.type === 'DOWN') {
      // El ancla se COPIA. Con la referencia, el día que `moverBurbuja` mutara
      // `burbujaPos` en vez de reasignarlo, el ancla se movería con el dedo y
      // el arrastre se aceleraría solo, sin que nada lo viera.
      arrastre = { x: evento.x, y: evento.y, origen: { x: burbujaPos.x, y: burbujaPos.y } };
      return true;
    }

    // Un MOVE sin DOWN previo no es un arrastre de esta vista: sin ancla, el
    // salto sería a la posición absoluta del dedo.
    if (!arrastre) return false;

    if (evento.type === 'MOVE') {
      moverBurbuja(arrastre.origen.x + (evento.x - arrastre.x),
        arrastre.origen.y + (evento.y - arrastre.y));
      return true;
    }

    arrastre = null;
    return true;
  }

  // Arrastrarla fuera de la pantalla dejaría la interfaz inalcanzable, y con
  // ella el ■ y el 🛡 — las dos cosas que paran taps reales. Por eso la
  // posición se acota a que siempre quede un control tocable.
  //
  // La medida se lee en cada movimiento y no se cachea: la resolución cambia
  // con la orientación, y este repo ya pagó una vez por escalar contra una
  // pantalla que había dejado de existir.
  // Los layouts de AutoJS6 se escriben en dp y `setPosition`, `setSize` y
  // `device.width/height` son PÍXELES. Con el margen escrito en dp la burbuja
  // se iba de la pantalla igual —en un móvil de densidad 3, «48» dejaba visible
  // menos de medio botón, y la promesa de que ■ y 🛡 seguían a mano era falsa—.
  // La conversión sale de `device.density`, que el snapshot de la API declara —
  // pero declara el nombre, no la UNIDAD, y ahí estaba el fallo: en el móvil del
  // owner `device.density` vale **450**, que son puntos por pulgada
  // (`densityDpi`), no el factor de escala de Android (2,8125). Tomarlo por el
  // factor multiplica cada dp por 150. Evidencia del 2026-09-17: el log decía
  // `burbuja en 0,25200` con la pantalla en 2316x1080, y 25200 es exactamente
  // `MARGEN_SISTEMA` (56 dp) × 450 — el suelo del acotado, 24 pantallas por
  // debajo del borde. Se veía un instante al crearse, en la posición por defecto
  // de la ventana, y desaparecía en cuanto `setPosition` la mandaba ahí abajo.
  // Parecía cosa del juego porque es cuando uno mira.
  //
  // Android define `density = densityDpi / 160`, así que la conversión es exacta.
  // Se aceptan las dos unidades porque desde aquí no hay forma de saber cuál
  // devuelve cada versión o cada ROM, y el rango las separa sin ambigüedad: no
  // existe un factor de escala por encima de `LIMITE_ESCALA` (el mayor real ronda
  // 4) ni un dpi por debajo (el menor ronda 120).
  function densidad() {
    const bruto = device.density;
    if (typeof bruto !== 'number' || !(bruto > 0)) return DENSIDAD_SUPUESTA;
    return bruto > LIMITE_ESCALA ? bruto / DPI_POR_ESCALA : bruto;
  }

  function margenBurbuja() {
    const d = densidad();
    return {
      // Hasta el 🛡 incluido: con el ■, es lo que para taps reales.
      x: Math.round(((LADO_CONTROL * 4) + PADDING_BURBUJA) * d),
      // Y de alto, la burbuja entera: una fila de botones por debajo del borde
      // no se puede pulsar.
      y: Math.round((ALTO_ASA + LADO_CONTROL + (PADDING_BURBUJA * 2)) * d),
    };
  }

  // La pantalla GIRA, y hasta aquí el acotado solo se aplicaba mientras se
  // arrastraba: una burbuja dejada abajo del todo en vertical queda ENTERA
  // fuera de una pantalla horizontal —asa incluida, así que no hay forma de
  // traerla de vuelta— y con ella se van ■, 🛡 y ✕ con automatizaciones quizá
  // en `act`. Es el caso normal de este repo: dejar el script puesto y entrar
  // al juego, que lo gira.
  //
  // Lo vigila el latido, que ya existía para mantener vivo el script y no hacía
  // nada más. Reacotar es comparar dos números; mover, solo si cambia.
  function reacotarBurbuja() {
    if (!burbuja || !burbujaPos || arrastre) return;
    moverBurbuja(burbujaPos.x, burbujaPos.y);
  }

  function moverBurbuja(x, y) {
    const margen = margenBurbuja();
    // El suelo de `y` no es 0: es la franja del sistema. Arrastrarla ahí arriba
    // la deja tan inalcanzable como sacarla de la pantalla, solo que sin
    // parecerlo — la burbuja se ve, y los toques se los queda Android.
    const suelo = Math.round(MARGEN_SISTEMA * densidad());
    const destino = {
      x: acotar(x, 0, Math.max(0, device.width - margen.x)),
      y: acotar(y, suelo, Math.max(suelo, device.height - margen.y)),
    };
    if (burbujaPos.x === destino.x && burbujaPos.y === destino.y) return;

    burbujaPos = destino;
    const ventana = burbuja;
    pintar(() => { ventana.setPosition(destino.x, destino.y); });
  }

  function acotar(valor, minimo, maximo) {
    if (valor < minimo) return minimo;
    return valor > maximo ? maximo : valor;
  }

  // Un latido. Nunca puede lanzar: de este temporizador cuelga que el script
  // siga vivo, asi que lo que se rompa dentro se cuenta y no se propaga.
  //
  // Hace dos cosas, y la segunda es la que faltaba: reacotar la burbuja por si
  // la pantalla ha girado, y dejar constancia periodica de que el script sigue
  // corriendo. La linea de vida no es decoracion —es el unico instrumento que
  // tiene el owner para saber, cuando la burbuja desaparece, si lo que se ha ido
  // es la VENTANA (el sistema la oculta sobre el juego; el log sigue latiendo) o
  // el PROCESO (el ROM lo ha matado; el log se corta en seco). Antes de esto el
  // log del movil no distinguia una de otra: callaba en los dos casos.
  function pulsar() {
    try {
      reacotarBurbuja();
    } catch (error) {
      registrar(`overlay: no se pudo reacotar la burbuja (${error.message})`);
    }
    pulsos += 1;
    // El PRIMER latido habla, y luego se espacia. Una linea que tarda 30 s en
    // llegar no sirve contra un sintoma que dura dos: cuando la burbuja
    // desaparece «en nada», lo que hay que poder separar es «el script ni
    // llego a latir» de «latio y murio despues», y eso se decide en el primer
    // segundo. De paso confirma que el movil esta corriendo esta version.
    if (pulsos !== 1 && pulsos % LATIDOS_POR_LINEA !== 0) return;
    const donde = burbujaPos ? `${burbujaPos.x},${burbujaPos.y}` : 'sin posicion';
    registrar(`overlay: vivo ${Math.round((pulsos * LATIDO_MS) / 1000)}s`
      + ` · burbuja en ${donde}`);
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
    armarTeclaDeParada();

    // AutoJS6 termina el script en cuanto `main()` retorna: la ventana `floaty`
    // NO lo mantiene vivo por si sola. `exitOnClose()` hace lo contrario —matar
    // el script cuando se cierra la burbuja— y solo tiene sentido si algo mas lo
    // sostiene. Ese algo es un temporizador pendiente, que es lo que mantiene
    // vivo el bucle del runtime; el ejemplo oficial de `floaty` sobrevive sus
    // 1,5 s por el `setTimeout` que lo cierra, no por la ventana.
    //
    // Comprobado en dispositivo el 2026-09-14: «overlay: burbuja creada» y en la
    // linea siguiente «terminó en 8,363 segundos», sin error y sin burbuja.
    pulsos = 0;
    latido = setInterval(pulsar, LATIDO_MS);
    return true;
  }

  function release() {
    liberado = true;
    // Soltar la tecla ANTES de cerrar nada: con la burbuja ya cerrada y la
    // intercepción puesta, el volumen quedaría sin función hasta que el sistema
    // limpie el script.
    if (flujoActivo) setFlowActive(false);
    // El panel de rutas es una ventana `floaty` más: sin cerrarla sobreviviría
    // a la burbuja, como el picker y el marco.
    if (deps.routePad) deps.routePad.close();
    cerrarPicker();
    // `cerrarPicker` ya lo cierra, pero solo si había picker: soltar la
    // interfaz tiene que soltarlo TODO, venga de donde venga la llamada.
    cerrarMarco();
    if (panelVista && panelVisible) {
      panelVisible = false;
      pintar(() => { panelVista.hide(); });
    }
    if (burbuja) {
      // Por `pintar` y NO directo: `cerrarPicker`/`cerrarMarco` postean sus
      // cierres, y `burbuja.close()` dispara `exitOnClose()`, que mata el
      // script. Llamado directo, el script puede morir antes de que esos
      // callbacks corran y dejar picker y marco en pantalla sin dueño — el
      // `FloatyService` los sobrevive. En la misma cola, la burbuja va la
      // última porque es la que apaga la luz.
      const ventana = burbuja;
      burbuja = null;
      burbujaPos = null;
      pintar(() => { ventana.close(); });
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
    onFlowSelected: onFlowSelected,
    setFlowActive: setFlowActive,
    isRunning: isRunning,
    isCancelled: isCancelled,
    isReleased: isReleased,
    // Para «ir a» (`go-to.js`): captura con la burbuja oculta, como 📍, y si el
    // panel ☰ (que no se oculta) está tapando el minimapa.
    withoutBubble: sinBurbuja,
    isPanelOpen: function () { return panelVisible; },
    release: release,
  };
}

// La forma del id, que es una sola para las dos capas del store: la fija
// `add-tap-task.md` §Rules regla 1 y la comparte `target-store.slugify`.
const ID_MIN = 3;
const ID_MAX = 32;

// Los nueve controles de la burbuja. El id del control ES el comando que
// emite: una sola lista, y el layout no puede desalinearse del dispatch.
const COMANDOS = ['record', 'run', 'stop', 'dryRun', 'flujos', 'rutas', 'sitio', 'panel', 'salir'];

// La tecla que para un flujo. Una de las cinco de `events.keys` (`home`, `menu`,
// `back`, `volume_up`, `volume_down`): bajar volumen porque se alcanza con el
// pulgar sin mirar y, a diferencia de `back` o `home`, no cambia de pantalla.
const TECLA_DE_PARADA = 'volume_down';

// Los avisos de 🧭 cuando no abre. Cortos: caben en la línea de estado.
const TEXTO_RUTAS_DRYRUN = '🧭 necesita 🛡 apagado: grabar mueve de verdad';
const TEXTO_RUTAS_FLUJO = '🧭 no con un flujo en marcha: ■ lo para';
const TEXTO_SITIO_FLUJO = '📍 no con un flujo en marcha: ■ lo para';
const TEXTO_SITIO_PANEL = '📍 cierra el panel ☰ antes: tapa el minimapa';
const TEXTO_SITIO_RUTAS = '📍 cierra el panel 🧭 antes: tapa el minimapa';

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

// El marco de previsualización: una ventana entera que ES el rectángulo. Se
// pinta con un relleno translúcido y no con un contorno de cuatro bordes porque
// un layout con varias vistas hijas es justo lo que el dispositivo rechazó el
// 2026-09-14 («view must not be null»: el layout no llegó a inflarse). Aquí ese
// riesgo se paga con alfa: al 20% se sigue viendo lo que hay debajo, que es lo
// único que hace falta para ajustar el recuadro.
const LAYOUT_MARCO = '<frame id="raiz" bg="#3300e676"/>';

// Lado del cuadrado que señala el punto de acción, en dp (se convierte a
// píxeles con la densidad del dispositivo, como todo lo que sale de un layout).
const LADO_PUNTO = 40;

// Fases en las que el marco ya no enseña el recuadro sino el punto elegido.
// Son las que viven entre un toque de acción y el final de la grabación:
// mientras el owner contesta las preguntas, lo que tiene que poder mirar es
// dónde va a pulsar.
//
// `ASK_MORE` es la de una secuencia a medias, y es donde más falta hace: ahí se
// pregunta «¿otro punto?» y lo único que permite contestar con criterio es ver
// dónde cayó el que se acaba de marcar. Sin ella el marco volvería al recuadro
// en cuanto el punto se registra, y los pasos 2..N se marcarían a ciegas —que
// es justo lo que el marco existe para evitar en el paso 1—.
const FASES_CON_PUNTO = { ASK_MORE: true, ASK_VERIFY: true, ASK_NAME: true, SAVING: true };

// Dónde nace la burbuja, en dp (como todo lo que sale de un layout; se
// convierte con la densidad). Nacía en píxeles y pegada al borde: en un móvil
// denso eso la dejaba dentro de la franja de la barra de estado, donde el
// sistema se queda los toques y bajar el dedo abre las notificaciones en vez de
// pulsar el control. Comprobado con el owner el 2026-09-16: no se podía pulsar.
const POSICION_BURBUJA = { x: 8, y: 120 };

// Franja superior que NUNCA se ocupa, en dp. La barra de estado y el gesto de
// las notificaciones viven ahí y ganan siempre: una burbuja dentro de esa
// franja es una interfaz que no responde, y con ella se van ■ y 🛡. No es
// simétrico con los otros bordes a propósito — abajo y a los lados el sistema
// no intercepta el toque, así que ahí sí se puede aparcar pegada.
const MARGEN_SISTEMA = 56;

// Densidad que se supone si `device.density` no viniera: la de un móvil normal
// de hoy. Suponer 1 —es decir, tratar los dp como píxeles— es justo el error
// que dejaba la burbuja medio fuera de la pantalla.
const DENSIDAD_SUPUESTA = 3;

// La frontera entre las dos unidades que `device.density` puede traer: por
// encima es un dpi (`densityDpi`) y por debajo un factor de escala. Hay sitio de
// sobra entre las dos —el factor más alto de un móvil real ronda 4 y el dpi más
// bajo que define Android es 120—, así que el umbral no tiene que afinarse.
const LIMITE_ESCALA = 16;

// Lo que Android llama `DENSITY_DEFAULT`: la densidad de referencia con la que
// se define el dp, y por tanto el divisor que convierte un dpi en factor.
const DPI_POR_ESCALA = 160;

// Texto inicial de la línea de estado, que además de estado es el asa. Vacía no
// se puede agarrar: sin texto y sin alto explícito el `<text>` mide cero.
const TEXTO_ASA = 'arrastra aquí para mover';

// Los ocho controles llevan ancho EXPLICITO. Sin el, un `<button>` de Android
// arrastra su minWidth de 64dp mas los insets de su fondo, y los cinco no caben
// en el ancho que mide la ventana `floaty`: comprobado en dispositivo el
// 2026-09-14, se veian `●` `▶` `■` y medio control, con `dryRun` y `panel`
// fuera de pantalla — es decir, sin panel y sin poder apagar el dryRun.
const LADO_CONTROL = 38;

// Las otras dos medidas de la burbuja, en dp. Están aquí y no dentro del layout
// porque son las mismas con las que se acota el arrastre: escritas dos veces,
// el día que cambie el layout el acotado sigue prometiendo lo de antes.
const PADDING_BURBUJA = 4;
const ALTO_ASA = 24;

const LAYOUT_BURBUJA = [
  `<vertical id="raiz" bg="#cc000000" padding="${PADDING_BURBUJA}">`,
  // Alto EXPLÍCITO: esta línea es además el asa con la que se mueve la burbuja,
  // y un `<text>` vacío mide cero — no habría nada que agarrar mientras el
  // bucle no publique estado, que es justo cuando hace falta apartarla para
  // grabar.
  `<text id="estado" textSize="10sp" textColor="#ffffff" h="${ALTO_ASA}"/>`,
  '<horizontal>',
  boton('record', '●'),
  boton('run', '▶'),
  boton('stop', '■'),
  boton('dryRun', '🛡'),
  boton('flujos', '⛓'),
  boton('rutas', '🧭'),
  boton('sitio', '📍'),
  boton('panel', '☰'),
  boton('salir', '✕'),
  '</horizontal>',
  '</vertical>',
].join('');

function boton(id, texto) {
  return `<button id="${id}" text="${texto}" w="${LADO_CONTROL}" h="${LADO_CONTROL}" textSize="15sp" padding="0"/>`;
}

module.exports = { createOverlay: createOverlay };
