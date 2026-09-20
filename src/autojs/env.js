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
  // Una captura de prueba aqui cuesta un frame y convierte eso en un aviso
  // antes de pintar la burbuja. Y dice ADEMAS algo que ningun log tenia: si la
  // proyeccion estaba viva en el instante de concederla.
  //
  // El Image de `captureScreen()` NO se recicla nunca (doc de AutoJS6), ni
  // siquiera este.
  // AVISA, no aborta. La prueba nacio como gate, y dejo de tener sentido en
  // cuanto se supo que la proyeccion es POR HILO: este fallo en el hilo
  // principal es recuperable, porque `screen.capture()` pide la proyeccion en
  // el suyo y reintenta. Comprobado en dispositivo el 2026-09-15: con el gate
  // puesto, el script no arrancaba por un fallo que el bucle ya arregla solo.
  //
  // Se conserva porque sigue siendo la unica medida de si la proyeccion nace
  // viva, y eso es lo que separa «no hay permiso» de «hay que pedirla aqui».
  //
  // Y se AVISA por toast cuando falla, no solo por consola. Esa era la primera
  // linea del log del owner del 2026-09-20, y ese run acabo con 375 frames sin
  // ver la pantalla: cuando esta prueba falla, el bucle puede arrancar ciego y
  // no hay nada mas en la sesion que lo anuncie a tiempo. En el movil nadie
  // esta mirando la consola de AutoJS6 — el mismo motivo por el que un settings
  // invalido se avisa por toast en `main.js`.
  //
  // Sigue sin abortar: la proyeccion es POR HILO y el bucle la vuelve a pedir
  // en el suyo, asi que este fallo es RECUPERABLE. Lo que el 2026-09-20 enseño
  // es que recuperable no es garantizado —esa re-peticion salio denegada— y lo
  // que no puede es pasar desapercibido.
  try {
    if (images.captureScreen()) registrar('env: captura de prueba OK');
    else {
      avisar('La captura de pantalla no responde: si el bucle no ve nada,'
        + ' reinicia AutoJS6 y concede la captura otra vez');
      registrar('env: la captura de prueba no devuelve nada; el bucle la pedirá en su hilo');
    }
  } catch (error) {
    avisar('La captura de pantalla no responde: si el bucle no ve nada,'
      + ' reinicia AutoJS6 y concede la captura otra vez');
    registrar(`env: la captura de prueba falla aquí (${error.message}); el bucle la pedirá en su hilo`);
  }

  const deviceRes = { width: device.width, height: device.height };
  registrar(`env: listo — resolución del dispositivo ${deviceRes.width}x${deviceRes.height}`);
  return { deviceRes: deviceRes };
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

module.exports = { ensureReady: ensureReady, deviceRes: deviceRes };
