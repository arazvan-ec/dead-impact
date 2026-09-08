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
};
