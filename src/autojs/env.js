'use strict';

// Adaptador de arranque: lo único que sabe si el dispositivo está en
// condiciones de automatizar. Toca globals de AutoJS6 (`auto`, `images`,
// `device`), así que en Node solo se ejecuta con
// `test/mocks/autojs-globals.js` instalado.

// ensureReady({toast, log}) -> {deviceRes: {width, height}} | null
//
// 1. `auto.waitFor()` bloquea hasta que el servicio de accesibilidad está
//    concedido (AutoJS6 abre los ajustes por su cuenta).
// 2. `images.requestScreenCapture({oneShot: false})` pide el permiso de captura
//    en el modo que aguanta mas de una captura (ver abajo). Si el usuario
//    lo deniega devolvemos null SIN reintentar: reintentar solo repite el
//    diálogo y el parpadeo de pantalla negra que la doc advierte.
// 3. Con permiso, la resolución nativa sale de `device.width/height`. Es la
//    referencia contra la que se escalan las coordenadas escritas en
//    `baseResolution`; los puntos de match ya llegan en píxeles nativos.
function ensureReady(deps) {
  const avisar = deps.toast;
  const registrar = deps.log;

  auto.waitFor();

  // `{ oneShot: false }` NO es decoracion: es la diferencia entre que el bucle
  // vea la pantalla o no la vea. Medido en dispositivo el 2026-09-20 (Android
  // 16, SDK 36, AutoJS6 6.7.0): pedida sin opciones, la proyeccion devuelve
  // `true` y luego 0 de 5 capturas, todas con «Don't re-use the resultData…»;
  // pedida asi, 5 de 5. El modo por defecto monta y desmonta un VirtualDisplay
  // por captura, y Android lo prohibe desde la segunda; con `oneShot: false` se
  // monta uno y se lee de el, que es lo que hace un grabador de pantalla.
  if (!images.requestScreenCapture({ oneShot: false })) {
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
  // Una captura de prueba aqui cuesta un frame y lo convierte en un aviso antes
  // de pintar la burbuja. El Image de `captureScreen()` NO se recicla nunca
  // (doc de AutoJS6), ni siquiera este.
  //
  // Y si falla, se PIDE OTRA VEZ. Aqui, y solo aqui, porque este es el unico
  // momento del run en el que AutoJS6 esta en primer plano: el dialogo de la
  // proyeccion lo saca una Activity, asi que desde el bucle —con el juego
  // delante— la peticion sale denegada y no hay nada que hacer. Medido con la
  // sonda el 2026-09-20: la PRIMERA peticion devolvio una proyeccion que daba
  // 0 de 5 capturas, y la SEGUNDA, seguida, dio 5 de 5. Un reintento, no un
  // bucle: si la segunda tampoco vale, insistir solo repite el dialogo y el
  // parpadeo de pantalla negra que la doc advierte.
  let viva = pruebaDeCaptura(registrar, 'la captura de prueba');
  if (!viva) {
    registrar('env: la proyección no sirve; pidiéndola otra vez, que es lo que aquí sí se puede');
    if (images.requestScreenCapture({ oneShot: false })) {
      viva = pruebaDeCaptura(registrar, 'la segunda captura de prueba');
    } else {
      registrar('env: la segunda petición salió denegada');
    }
  }

  // AVISA, no aborta. La prueba nacio como gate y dejo de tener sentido en
  // cuanto se supo que la proyeccion es POR HILO: `screen.capture()` la pide en
  // el suyo. Comprobado en dispositivo el 2026-09-15 — con el gate puesto, el
  // script no arrancaba por algo que el bucle arregla solo a veces.
  //
  // Pero el aviso va por TOAST, porque en el movil nadie esta mirando la
  // consola y esto predice un run entero sin ver la pantalla: el del 2026-09-20
  // acabo con 375 frames y ni una imagen. Recuperable no es garantizado.
  if (!viva) {
    avisar('La captura de pantalla no responde ni tras pedirla dos veces:'
      + ' fuerza la detención de AutoJS6 y vuelve a abrirlo');
  }

  const deviceRes = { width: device.width, height: device.height };
  registrar(`env: listo — resolución del dispositivo ${deviceRes.width}x${deviceRes.height}`);
  return { deviceRes: deviceRes };
}

// Una captura de prueba: devuelve si la proyeccion esta VIVA, no si hay
// permiso. Son cosas distintas y confundirlas ha costado una semana.
function pruebaDeCaptura(registrar, que) {
  try {
    if (images.captureScreen()) {
      registrar(`env: ${que} OK`);
      return true;
    }
    registrar(`env: ${que} no devuelve nada`);
  } catch (error) {
    registrar(`env: ${que} falla aquí (${error.message})`);
  }
  return false;
}

// deviceRes() -> {width, height}
//
// La resolucion CAMBIA con la orientacion, asi que medirla una vez al arrancar
// y usarla para todo el run es escalar contra una pantalla que ya no existe.
// Comprobado en dispositivo el 2026-09-15: el script arranco en vertical
// (1080x2316) y la grabacion salio en horizontal (plantilla `@2316x1080`), asi
// que la `region` de esa automatizacion se habria escalado al reves.
//
// Se vuelve a medir al arrancar el bucle. No cubre girar el movil A MITAD de
// un run —eso es otro problema y tiene su propia respuesta— pero si el caso
// normal: dejar el script puesto y entrar al juego, que lo gira.
function deviceRes() {
  return { width: device.width, height: device.height };
}

// guardarLogEn(ruta): todo lo que el script escribe por consola se copia
// también en `ruta` (relativa al directorio del script), con la hora de cada
// línea. Es para que el owner pase el log como un fichero en vez de copiarlo de
// la pantalla de AutoJS6. Rota a 1 MB y guarda 3 copias, así que no crece sin
// límite. Firma verificada en `aj6-int-console.d.ts` (commit 58af960).
function guardarLogEn(ruta) {
  console.setGlobalLogConfig({
    file: ruta,
    filePattern: '%d{HH:mm:ss.SSS} %m%n',
    maxFileSize: 1024 * 1024,
    maxBackupSize: 3,
  });
}

module.exports = { ensureReady: ensureReady, deviceRes: deviceRes, guardarLogEn: guardarLogEn };
