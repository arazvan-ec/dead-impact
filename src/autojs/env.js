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

  const deviceRes = { width: device.width, height: device.height };
  registrar(`env: listo — resolución del dispositivo ${deviceRes.width}x${deviceRes.height}`);
  return { deviceRes: deviceRes };
}

module.exports = { ensureReady: ensureReady };
