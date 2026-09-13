'use strict';

// Fixtures compartidas por las suites de `overlay-config-mode`. No es una
// suite: el nombre NO lleva `.test.` a propósito, igual que `test/mocks/`, para
// que el glob `test/*.test.js` de `run-tests.sh` no lo recoja como suite vacía.
//
// Aquí vive solo lo que varias suites escribirían igual y a mano: la entrada
// grabada de ocho campos, unos settings completos y el congelador profundo.
// Los fixtures que prueban UN módulo siguen siendo locales a su fichero —la
// nota de `config-validate.test.js` sigue en pie—: estos settings son un doble
// de la forma, no la config real del repo, y por eso NO se derivan de
// `src/config/settings.js`. Atarlos convertiría cada cambio de un default de
// producción en un cambio de expectativa en suites que no lo miran.
//
// Corre en Node 22, no en Rhino: la norma de sintaxis de `test/rhino-compat`
// aplica a `src/` y `main.js`, no aquí.

// En los dos constructores el override es **superficial** (`Object.assign`),
// la misma convención que `cfg(extra)` de `runner.test.js`: pasar `stops` o
// `baseResolution` sustituye el objeto entero, no funde sus claves. Cada
// llamada devuelve objetos nuevos, así que el que recibe puede mutarlos.

// Settings con la forma que espera `effective()`, con los defaults de
// producción incluido `dryRun: true`: la salvaguarda del spec también es el
// default del doble, y un test que quiera gestos reales tiene que pedirlo.
function settingsFalsos(over) {
  const base = {
    baseResolution: { width: 1080, height: 2400 },
    scanIntervalMs: 400,
    cooldownMs: 800,
    tapDurationMs: { min: 60, max: 140 },
    jitterPx: 3,
    dryRun: true,
    stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 },
    fallbackAfterMisses: 8,
    fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
    logEveryFrames: 25,
    deviceStorePath: 'data/targets.json',
    statusRefreshMs: 1000,
    idleIntervalMs: 1000,
    regionMarginPx: 24,
    minRectPx: 24,
    defaultThreshold: 0.85,
    defaultActionName: 'Pulsar automáticamente',
  };
  return Object.assign(base, over || {});
}

// La entrada que el grabador persiste: los ocho campos, ninguno de más. No
// lleva `fallback` —prohibido en la capa device— ni `actionName` ni `stops`,
// que `effective()` resuelve desde settings.
//
// Los números son coherentes entre sí, y esa coherencia es la que hace útil el
// fixture: el rectángulo EXACTO del arrastre es [672, 1344, 384, 432] —lo que
// recorta la plantilla—, y `region` es ese rectángulo con `regionMarginPx` (24)
// de margen, recortado a la pantalla. Son dos cosas distintas y aquí se ven
// como tales. `tapAt: null` = pulsar el punto del match; un caso con punto
// grabado se pide con `entradaGrabada({ tapAt: { x: 864, y: 1560 } })`.
function entradaGrabada(over) {
  const base = {
    template: 'assets/templates/bolsa-de-loot@1080x2400.png',
    region: [648, 1320, 432, 480],
    threshold: 0.85,
    mode: 'detect',
    name: 'Bolsa de loot',
    tapAt: null,
    baseResolution: { width: 1080, height: 2400 },
    task: { targetId: 'bolsa-de-loot', verify: 'target-gone' },
  };
  return Object.assign(base, over || {});
}

// Congela el objeto y todo lo que cuelga de el: si una funcion que se declara
// pura intentara mutar su entrada (el state, su cfg, la ventana de ruido), en
// modo estricto lanzaria. Vivia dentro de `task-machine.test.js`, sin exportar.
function congelarProfundo(valor) {
  if (valor === null || typeof valor !== 'object') return valor;
  Object.getOwnPropertyNames(valor).forEach((clave) => congelarProfundo(valor[clave]));
  return Object.freeze(valor);
}

module.exports = { settingsFalsos, entradaGrabada, congelarProfundo };
