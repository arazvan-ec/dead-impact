'use strict';

// El trazo de un paso de joystick: qué puntos y qué duración se le pasan a
// `gesture` para que el personaje ande `ms` en la dirección `dir`.
//
// MEDIDO en el móvil el 2026-11-26 (`tools/sonda-caminar.js` y sus capturas):
// arrastrar el dedo del centro al borde durante todo el gesto (lo que hacía el
// grabador de rutas) no movió al personaje; llevarlo al borde en 100 ms y
// MANTENERLO ahí lo movió ~250 px en 600 ms, igual apoyando en un punto que en
// otro. Lo que cuenta es la forma, no el punto de apoyo.
//
// `gesture` reparte la duración a lo largo del CAMINO a velocidad constante:
// repetir un punto no añade tiempo. Por eso «mantener» se escribe como un
// vaivén de VAIVEN px en el borde, con la longitud justa para ocupar el tiempo
// que falta. JS puro: lo usa `src/autojs/flow-runner.js`, inyectado desde
// `main.js`.

const TRAZO_VAIVEN_PX = 2;

// trazoDeJoystick(centro, dir, radio, ms, llegadaMs) -> {ms, puntos}
//   centro: {x, y} donde se apoya el dedo; dir: {dx, dy} (se normaliza);
//   radio: px hasta el borde; ms: duración total; llegadaMs: cuánto tarda en
//   llegar al borde (si es >= ms, no hay tiempo de mantener).
function trazoDeJoystick(centro, dir, radio, ms, llegadaMs) {
  const largo = Math.sqrt(dir.dx * dir.dx + dir.dy * dir.dy);
  const desde = [Math.round(centro.x), Math.round(centro.y)];
  const borde = [
    Math.round(centro.x + (dir.dx / largo) * radio),
    Math.round(centro.y + (dir.dy / largo) * radio),
  ];
  // Sin rampa válida el vaivén sale NaN y el trazo se queda en dos puntos: el
  // arrastre lento que NO anda. Mejor fallar a la vista que andar en silencio.
  if (!(llegadaMs > 0) || !(ms > 0) || !(radio > 0) || !(largo > 0)) {
    throw new Error('joystick-trazo: ms, llegadaMs, radio y dir deben ser > 0 (ms=' + ms
      + ', llegadaMs=' + llegadaMs + ', radio=' + radio + ')');
  }
  const llegada = Math.min(llegadaMs, ms);
  const puntos = [desde, borde];
  // Velocidad del dedo en la ida, y la misma en el vaivén: así el tramo de
  // ida ocupa exactamente `llegada` ms del total.
  const velocidad = radio / llegada;
  const vaivenes = Math.round((velocidad * (ms - llegada)) / TRAZO_VAIVEN_PX);
  for (let k = 0; k < vaivenes; k += 1) {
    puntos.push(k % 2 === 0 ? [borde[0] + TRAZO_VAIVEN_PX, borde[1]] : borde);
  }
  return { ms: ms, puntos: puntos };
}

module.exports = { trazoDeJoystick: trazoDeJoystick, VAIVEN_PX: TRAZO_VAIVEN_PX };
