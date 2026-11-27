'use strict';

// Defaults del proceso. Capa 1 del merge de `effective()`: un target puede
// pisar cooldownMs y fallbackAfterMisses, y una task los stops.
//
// Cualquier cambio aquí lo vigila `test/config.test.js`: dryRun y los tres
// stops son salvaguardas del spec, no preferencias.

module.exports = {
  // Resolución en la que están expresadas las coordenadas de `targets.js`
  // (region y fallback). Los puntos de match llegan en px nativos del
  // dispositivo y no se escalan nunca.
  baseResolution: { width: 1080, height: 2400 },

  scanIntervalMs: 400,
  cooldownMs: 800,
  tapDurationMs: { min: 60, max: 140 },
  jitterPx: 3,

  // Salvaguarda: sin taps reales hasta que el owner lo desactive a mano en
  // dispositivo. En el móvil, siempre una pasada con dryRun antes.
  dryRun: true,

  // Salvaguarda: los tres stops están siempre activos, en todo evento.
  stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 },

  // Fallos seguidos antes de recurrir al tap por coordenadas. Siempre menor
  // que stops.maxConsecutiveMisses (invariante de `effective()`).
  fallbackAfterMisses: 8,

  fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
  logEveryFrames: 25,

  // --- overlay-config-mode: grabar y gobernar automatizaciones en el movil ---

  // Capa device del store. La capa repo es `targets.js`; las dos tienen la
  // misma forma y se funden por campo. El esquema persistido lo fija DATA.md.
  deviceStorePath: 'data/targets.json',

  // Refresco maximo de la burbuja para lo que NO es transicion (la similarity,
  // que cambia cada frame). Las transiciones —TAP, verify, STOP, cambio de fase
  // o de modo— publican siempre: al reves el throttle se tragaria un TAP.
  statusRefreshMs: 1000,

  // Vuelta en vacio del watcher: sin ningun detector vencido no se captura.
  idleIntervalMs: 1000,

  // Grabacion. `regionMarginPx` es el margen que separa los dos rectangulos:
  // la plantilla es el rectangulo EXACTO, la region es el rectangulo con este
  // margen recortado a pantalla. `minRectPx` es el lado minimo que distingue un
  // arrastre de un toque suelto, que no debe arrancar una grabacion.
  regionMarginPx: 24,
  minRectPx: 24,

  // Lo que el grabador escribe en cada entrada nueva. `defaultActionName` es
  // solo el texto de la fila 2 del panel; `effective()` lo hereda cuando la
  // entrada no trae `actionName` propio.
  defaultThreshold: 0.85,
  defaultActionName: 'Pulsar automáticamente',

  // --- flujos (docs/plans/campamento-flows.md, PR-2) ---

  // Dónde están los flujos, un `*.json` por flujo (`data/flows/`). Relativa al
  // directorio del script, como `deviceStorePath`.
  flowsDir: 'data/flows',

  // Copia en fichero de todo el log, para pasárselo a quien depura. Relativa al
  // directorio del script: en el móvil queda en `<carpeta>/logs/`.
  logFile: 'logs/dead-impact.log',

  // Espera tras la acción de un nodo y antes de la siguiente captura: con un
  // frame viejo, el candidato que acaba de irse se reconocería otra vez. Es
  // también la espera inicial del corredor, para que la vuelta del watcher que
  // estaba en vuelo termine antes de su primer gesto. SIN MEDIR en el móvil.
  flowSettleMs: 600,

  // Cada cuánto mira el corredor si se ha pedido parar durante una espera: es
  // la cota de la latencia de ■ y de la tecla de bajar volumen.
  flowKillPollMs: 100,

  // Joystick de caminar (acción `walk`), en píxeles del dispositivo (2316x1080).
  // Medido sobre el vídeo del owner del 2026-11-26 (1030x480, factor 2,25): el
  // joystick en reposo está centrado en (163, 347) y su aro mide ~58 px de
  // radio. Es flotante (nace donde se apoya el dedo), así que basta con que el
  // centro caiga en la mitad izquierda. Medido sobre vídeo comprimido, no sobre
  // captura nativa: puede bailar unos píxeles. `docs/research/campamento-video.md`.
  flowJoystick: { center: { x: 367, y: 781 }, radius: 130 },

  // Cuánto tarda el dedo en llegar al borde del joystick en un paso; el resto
  // del paso lo mantiene ahí. MEDIDO el 2026-11-26 con `tools/sonda-caminar.js`:
  // 100 ms y mantener movió al personaje ~250 px en 600 ms; arrastrar despacio
  // durante todo el paso no lo movió.
  flowJoystickRampMs: 100,

  // --- rutas (docs/plans/campamento-flows.md, PR-4a) ---

  // Dónde están las rutas grabadas, un `<id>.json` por ruta. Relativa al
  // directorio del script, como `flowsDir`.
  routesDir: 'data/routes',

  // Duraciones que ofrece el panel de flechas (ms por paso) y la que arranca
  // elegida. Un paso es un `gesture` de esa duración sobre el joystick, y el
  // corredor no puede interrumpirlo a medias: las tres cortas son para poder
  // parar entre pasos. El techo es 800 ms y no 1000, la decisión de PR-2: un
  // gesto empezado no se interrumpe, y ■ tiene que parar en menos de 1 s.
  routeStepMs: [300, 600, 800],
  routeDefaultStepMs: 600,

  // --- sitios (docs/plans/campamento-flows.md, PR-4b) ---

  // Dónde se guardan los sitios, un `<id>.json` por sitio, y la imagen de
  // referencia contra la que se localiza (el minimapa del primer 📍). Relativas
  // al directorio del script, como `routesDir`.
  placesDir: 'data/places',
  placesReferencePath: 'data/places/referencia.png',

  // El minimapa del juego. TODO medido en el móvil del owner el 2026-11-27 con
  // `tools/sonda-minimapa.js` (no se rederiva: se copia de la sonda).
  minimap: {
    // La pantalla para la que valen las medidas. En otra resolución (vertical,
    // otro móvil) el recorte caería en cualquier parte: 📍 se niega a guardar.
    screen: { width: 2316, height: 1080 },
    // Interior del minimapa, en px del dispositivo.
    rect: { x: 108, y: 32, w: 277, h: 273 },
    // Tres trozos de 80x80 del minimapa actual, en coordenadas del minimapa y
    // lejos de la flecha del personaje, que está fija hacia (138, 136) y
    // engañaría a la búsqueda. Los dos primeros son los de la sonda; el tercero
    // se añade porque la sonda midió 8 px de discrepancia entre dos y con dos no
    // hay desempate.
    //
    // La referencia puede ser de cualquier tamaño: la del primer 📍 es un
    // minimapa (277x273) y la del Campamento entero, cosida aparte, mide ~450x455.
    // La posición sale en coordenadas de la referencia (dónde cae la esquina del
    // minimapa vivo dentro de ella). La tabla de abajo es el PEOR caso, la
    // referencia de un solo minimapa; una mayor solo lo ensancha.
    //
    // Hasta dónde puede irse el personaje del punto de la referencia antes de que
    // un trozo se salga de ella: un trozo en (ox, oy) de 80x80 cabe en la
    // referencia de 277x273 con 15 px de margen si el desplazamiento está en
    // [15 - ox, 182 - ox] en x y en [15 - oy, 178 - oy] en y. Un solo trozo no
    // puede cubrir los cuatro sentidos hasta ~90 px (haría falta ox y oy entre 90
    // y 107, o sea encima de la flecha), así que se reparten:
    //
    //   trozo           izq   der   arr   abajo   (px de desplazamiento)
    //   A (30, 60)       15   152    45    118
    //   B (150, 150)    135    32   135     28
    //   C (100, 30)      85    82    15    148
    //   segundo mejor    85    82    45    118    <- hasta ahí coinciden dos
    //
    // C va arriba y centrado: es el hueco que deja un cuarto trozo seguro a 26 px
    // de la flecha (B está a ~14), y de los dos huecos sin flecha (arriba y
    // abajo) arriba deja la peor dirección en 45 px y abajo la dejaría en 28.
    // Lo vigila `test/minimap-locate.test.js`.
    patches: [
      { x: 30, y: 60, w: 80, h: 80 },
      { x: 150, y: 150, w: 80, h: 80 },
      { x: 100, y: 30, w: 80, h: 80 },
    ],
    // `images.findImage` con la misma configuración que la sonda: `level: 0` es
    // búsqueda a resolución completa (en automático, con un trozo de 80 px la
    // búsqueda gruesa trabajaría a ~20 px y los iconos y la niebla perderían el
    // sitio bueno).
    findThreshold: 0.7,
    findLevel: 0,
    // Dos trozos coinciden si difieren a lo sumo esto en cada eje.
    agreeTolerancePx: 3,
    // Antes de mirar el minimapa se descarta una captura y se espera `settleMs`:
    // la primera tras volver al juego sale cortada (`sonda-caminar`, y la sonda
    // del minimapa descarta una y espera 500 ms antes de su referencia).
    settleMs: 500,
    // La referencia se toma DOS veces con esta pausa entre medias, y las dos
    // tienen que localizarse entre sí en (0, 0) ±`referenceTolerancePx`.
    referenceGapMs: 150,
    referenceTolerancePx: 1,
  },

  // --- ir a un sitio (docs/plans/campamento-flows.md, PR-4b-2) ---
  //
  // Las constantes del planificador `src/core/navigate.js`. Medido en el móvil
  // del owner el 2026-11-27: 800 ms de joystick son ~23 px de minimapa en
  // vertical y ~28 en horizontal, o sea 30-35 ms/px, y la localización tiene
  // ~1 px de ruido.
  navigate: {
    // ms de joystick por px de minimapa, y los topes de un paso: corto, porque a
    // ciegas deriva (150 es lo mínimo que mueve algo; 600 deja a ■ responder).
    msPerPx: 32,
    minStepMs: 150,
    maxStepMs: 600,
    // Llegado: a ≤ esto del sitio (el doble del ruido de localización).
    arrivePx: 2,
    // Un paso que avanza menos de esta fracción de lo esperado cuenta como
    // bloqueado; `maxBlocked` seguidos, atascado.
    blockedFraction: 0.3,
    maxBlocked: 3,
    // Por debajo de este avance esperado (px) un paso no se juzga: el ruido de
    // ~1 px lo confundiría con un bloqueo.
    minJudgePx: 5,
    // Localizaciones fallidas seguidas antes de darse por perdido.
    maxLost: 3,
    // Red de seguridad: el Campamento mide ~450 px, a ~19 px por paso largo
    // son ~25 pasos; esto deja holgura sin dejar el bucle suelto.
    maxSteps: 60,
    maxMs: 120000,
    // Pausa tras cada paso antes de volver a mirar el minimapa: que el
    // personaje deje de moverse y el frame no sea el de antes del gesto.
    settleMs: 300,
  },
};
