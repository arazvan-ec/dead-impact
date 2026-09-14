'use strict';

// Adaptador de arranque: lo único que sabe si el dispositivo está en
// condiciones de automatizar. Toca globals de AutoJS6 (`auto`, `images`,
// `device`), así que en Node solo se ejecuta con
// `test/mocks/autojs-globals.js` instalado.

// ensureReady({toast, log}) -> {deviceRes: {width, height}} | null
//
// 1. `auto.waitFor()` bloquea hasta que el servicio de accesibilidad está
//    concedido (AutoJS6 abre los ajustes por su cuenta).
// 2. `images.requestScreenCapture()` pide el permiso de captura. Si el usuario
//    lo deniega devolvemos null SIN reintentar: reintentar solo repite el
//    diálogo y el parpadeo de pantalla negra que la doc advierte.
// 3. Con permiso, la resolución nativa sale de `device.width/height`. Es la
//    referencia contra la que se escalan las coordenadas escritas en
//    `baseResolution`; los puntos de match ya llegan en píxeles nativos.
function ensureReady(deps) {
  const avisar = deps.toast;
  const registrar = deps.log;

  auto.waitFor();

  if (!images.requestScreenCapture()) {
    avisar('Sin permiso de captura de pantalla: no puedo automatizar');
    registrar('env: permiso de captura denegado, abortando sin reintento');
    return null;
  }

  // Ese `true` puede ser MENTIRA. Comprobado en dispositivo el 2026-09-14:
  // `requestScreenCapture()` devuelve `true` con una proyeccion que Android ya
  // no acepta, y `captureScreen()` lanza un SecurityException. Creerse el
  // booleano traslada el fallo al primer frame REAL — que ocurre dentro del
  // bucle, en un worker, detras del ▶ y a veces minutos despues de arrancar.
  //
  // Una captura de prueba aqui cuesta un frame y convierte eso en un aviso
  // antes de pintar la burbuja. Y dice ADEMAS algo que ningun log tenia: si la
  // proyeccion estaba viva en el instante de concederla.
  //
  // El Image de `captureScreen()` NO se recicla nunca (doc de AutoJS6), ni
  // siquiera este.
  try {
    if (!images.captureScreen()) {
      avisar('La captura de pantalla no devuelve nada: relanza el script');
      registrar('env: captura de prueba vacía pese al permiso concedido, abortando');
      return null;
    }
  } catch (error) {
    avisar('La captura de pantalla no funciona: relanza el script');
    registrar(`env: la captura falla pese al permiso concedido — ${error.message}`);
    return null;
  }
  registrar('env: captura de prueba OK');

  const deviceRes = { width: device.width, height: device.height };
  registrar(`env: listo — resolución del dispositivo ${deviceRes.width}x${deviceRes.height}`);
  return { deviceRes: deviceRes };
}

module.exports = { ensureReady: ensureReady };
