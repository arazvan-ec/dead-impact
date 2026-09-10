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
};
