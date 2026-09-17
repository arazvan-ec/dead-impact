'use strict';

// Ahumadero: cuando su panel está abierto, encarga la receta seleccionada y
// cierra. Es una secuencia de dos puntos ciegos —«Crear» y «✕ CERRAR»—
// disparada por el título del panel; la secuencia vive en la entrada de
// `targets.js`, aquí solo se declara qué target automatiza y cómo se comprueba.

module.exports = {
  // Debe coincidir con la clave de `src/config/targets.js` (invariante que
  // comprueba `effective()`).
  targetId: 'craft-and-close-smoker',

  // El último paso cierra el panel, así que el título desapareciendo ES la
  // confirmación de que la secuencia entera surtió efecto. Si el panel sigue
  // ahí tras el cooldown, algo falló —el «Crear» no entró, o el cierre cayó
  // fuera— y la máquina no lo da por bueno.
  verify: 'target-gone',

  // Sin overrides: los tres stops de `settings.js` valen para esta tarea.
  stops: {},
};
