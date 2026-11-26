'use strict';

// Registro de la tarea: qué target automatiza y cómo se comprueba que el tap
// surtió efecto. Schema en `docs/flywheel-legacy/DATA.md`.
//
// Es deliberadamente declarativo y sin lógica: añadir una automatización es
// una entrada en `targets.js` + su PNG + un fichero como este + su registro en
// `main.js`. `src/core/` no se toca nunca para ello.

module.exports = {
  // Debe coincidir con la clave de `src/config/targets.js` (invariante que
  // comprueba `effective()`).
  targetId: 'close-loot-bag',

  // La bolsa de loot se cierra al tocar su botón, así que el propio botón
  // desapareciendo ES la confirmación: 'target-gone' hace que la máquina mire
  // el frame siguiente al cooldown y solo dé el tap por bueno si ya no está.
  verify: 'target-gone',

  // Sin overrides: los tres stops de `settings.js` valen para esta tarea. Se
  // declara explícito para que se vea que la decisión está tomada.
  stops: {},
};
