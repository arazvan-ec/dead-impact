'use strict';

// Adaptador de toque: la última línea antes de que el dispositivo reciba un
// gesto de verdad. Objeto plano, sin factory — no tiene nada que recordar.
//
// `press(x, y, durationMs)` de AutoJS6 es un toque mantenido; la duración la
// decide `toTap()` (Stream A) dentro del rango humanizado del target, igual
// que el jitter del punto. Aquí no se humaniza ni se decide nada: si esto
// tuviera política, el `dryRun` del runner dejaría de ser una simulación fiel.
//
// Los píxeles son enteros: `press` espera coordenadas de pantalla y el jitter
// puede haber dejado decimales.
function tap(orden) {
  press(Math.round(orden.point.x), Math.round(orden.point.y), orden.durationMs);
}

module.exports = { tap: tap };
