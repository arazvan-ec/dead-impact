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
};
