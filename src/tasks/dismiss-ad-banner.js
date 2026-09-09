'use strict';

// Registro de la tarea: qué target automatiza y cómo se comprueba que el tap
// surtió efecto. Schema en `.claude/flywheel/DATA.md`.
//
// Alta generada por `/flywheel-run add-tap-task` — ensayo del contrato.

module.exports = {
  // Debe coincidir con la clave de `src/config/targets.js` (invariante que
  // comprueba `effective()`).
  targetId: 'dismiss-ad-banner',

  // El aspa de cierre desaparece con el banner, así que su ausencia en el
  // frame posterior al cooldown ES la confirmación del tap.
  verify: 'target-gone',

  // Sin overrides: valen los tres stops de `settings.js`.
  stops: {},
};
