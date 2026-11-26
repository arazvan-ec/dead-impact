'use strict';

// Adaptador de pantalla: captura, match de plantilla y diferencia de región.
// Es el único sitio que habla con el motor de imágenes de AutoJS6, así que en
// Node solo se ejecuta con `test/mocks/autojs-globals.js` instalado.
//
// Reparto de responsabilidades: aquí NO hay política. `match` devuelve siempre
// el mejor candidato que dé el motor con su similitud; quien decide si eso
// cuenta como acierto (el `threshold` del target) es la máquina de estados.
// Así el log puede enseñar la similitud real de los frames que aún no llegan
// al umbral, que es justo lo que hace falta para tunearlo en el móvil.

// Suelo que se le pide al motor. `images.matchTemplate` exige un `threshold`
// (su default es 0.9) y descarta por debajo, así que un umbral alto aquí
// escondería precisamente los frames que hay que mirar para fijar el del
// target. El suelo tiene que quedar por debajo de cualquier umbral razonable
// sin llegar a 0: por debajo de 0.5 el motor devuelve ruido y cada candidato
// cuesta tiempo de CPU en el bucle de escaneo.
const UMBRAL_SUELO = 0.5;

// Cuantas re-peticiones de la proyeccion de captura SEGUIDAS sin recuperar la
// captura se aguantan antes de rendirse. La proyeccion es POR HILO (ver
// `capture`) y cada hilo nuevo que captura —cada ▶, cada flujo— empieza
// fallando una vez a proposito: esa primera re-peticion es el camino sano, y
// al recuperar la captura el contador vuelve a 0. El tope existe solo para el
// bucle de verdad: un permiso denegado, o una proyeccion que sigue muerta tras
// re-pedirla, no puede sacar el dialogo del sistema una vez por frame. Antes el
// contador era por proceso y no se reiniciaba: tres arranques y la captura
// moria hasta reiniciar AutoJS6.
const MAX_REPETICIONES_PERMISO = 3;

// createScreen({log}) -> {capture, match, matchText, regionDiff, stats, release}
function createScreen(deps) {
  const registrar = deps.log;

  // Plantillas cacheadas por ruta: `images.read()` lee de disco y crea un
  // Image, y hacerlo en cada frame del bucle de escaneo es fuga de memoria
  // asegurada. Estas SÍ se reciclan, en `release()`.
  const plantillas = {};

  // Re-peticiones de la proyeccion SIN recuperar la captura, seguidas (ver
  // `trasFallarLaCaptura`). Se pone a 0 al recuperarla.
  let repeticiones = 0;
  // Frames perdidos SIN excepción, seguidos. Se cuentan porque ese camino no
  // decía nada y es el que más caro sale (ver `capture`).
  let vaciosSeguidos = 0;
  // Cuenta de lo que hace `capture()`, para que el latido pueda decirlo. Sin
  // esto, «225 frames, 0 taps, 0 misses» no distingue «he capturado 225 veces y
  // no habia nada» de «no he capturado ni una»: en los dos casos el bucle sale
  // con cero de todo, y esa ambiguedad se ha llevado dos sesiones enteras.
  const cuenta = { llamadas: 0, imagenes: 0, vacias: 0, fallos: 0 };
  // Fallos seguidos con los reintentos de permiso ya agotados. Mismo motivo que
  // el anterior, al revés: ese camino decía DEMASIADO (ver `trasFallarLaCaptura`).
  let rendidosSeguidos = 0;

  // Rutas de plantilla que ya se sabe que no estan, para avisar una sola vez.
  const ausentes = {};

  // Una plantilla ausente devuelve `null`, NO lanza. Lanzar aqui tumbaba el run
  // entero: comprobado en dispositivo el 2026-09-15, con `close-loot-bag` sin
  // su PNG (falta calibrarlo, Job 7 de #11) el bucle se paraba en la primera
  // vuelta — y con el se paraban todas las demas automatizaciones, incluidas
  // las que el owner acabara de grabar y si tienen plantilla. `docs/BACKLOG.md`
  // ya describia el comportamiento correcto («avisa y continua con las demas»);
  // el codigo no lo cumplia.
  //
  // El aviso sale UNA vez por ruta: en el bucle de escaneo, una por frame seria
  // el log inservible.
  function plantillaDe(target) {
    const ruta = target.template;
    if (plantillas[ruta]) return plantillas[ruta];
    if (ausentes[ruta]) return null;

    const leida = images.read(ruta);
    if (!leida) {
      ausentes[ruta] = true;
      registrar(`screen: plantilla ausente ${ruta} — esa automatización no detectará nada`);
      return null;
    }

    plantillas[ruta] = leida;
    registrar(`screen: plantilla cargada ${ruta}`);
    return plantillas[ruta];
  }

  // capture() -> Image|null. null es un frame perdido, no un error: el runner
  // lo trata como TICK y sigue. El Image de `captureScreen()` NO se recicla
  // nunca (lo dice la doc de AutoJS6) y no se guarda de un frame a otro salvo
  // como `prev` de `regionDiff`, que es responsabilidad del runner.
  function capture() {
    cuenta.llamadas += 1;
    try {
      const frame = images.captureScreen();
      // `captureScreen()` puede devolver vacío SIN lanzar, y ese era el camino
      // mudo: el bucle lo trata como TICK —frame perdido, ni un miss, no es un
      // error— y sigue a toda velocidad. En el log del 2026-09-17 eso son 225
      // frames en 25 s con UNA sola captura real: ninguna automatización llegó
      // a mirar la pantalla, y lo único que se veía era un latido repitiendo
      // los mismos ceros. Un frame perdido suelto no es noticia; doscientos
      // seguidos son la avería entera, así que se dice el primero de cada racha
      // y se dice cuándo vuelve.
      if (frame) {
        if (vaciosSeguidos > 0) {
          registrar(`screen: la captura vuelve tras ${vaciosSeguidos} frames vacíos`);
          vaciosSeguidos = 0;
        }
        if (rendidosSeguidos > 0) {
          registrar(`screen: la captura vuelve tras ${rendidosSeguidos} frames sin proyección`);
          rendidosSeguidos = 0;
        }
        cuenta.imagenes += 1;
        return frame;
      }
      cuenta.vacias += 1;
      vaciosSeguidos += 1;
      if (vaciosSeguidos === 1) {
        registrar('screen: captureScreen() devuelve vacío sin lanzar — frame perdido;'
          + ' si no vuelve, el bucle escanea sin ver nada');
      }
      return null;
    } catch (error) {
      cuenta.fallos += 1;
      const recuperado = trasFallarLaCaptura(error);
      if (recuperado) cuenta.imagenes += 1;
      return recuperado;
    }
  }

  // stats() -> {llamadas, imagenes, vacias, fallos}. Copia, no el objeto vivo:
  // quien lo lee no puede tocar la cuenta.
  function stats() {
    return {
      llamadas: cuenta.llamadas,
      imagenes: cuenta.imagenes,
      vacias: cuenta.vacias,
      fallos: cuenta.fallos,
    };
  }

  // La proyeccion de captura es POR HILO: quien captura tiene que haberla
  // pedido en SU hilo. Comprobado en dispositivo el 2026-09-15 con un script
  // suelto — dos capturas seguidas en el hilo principal funcionan, la primera
  // desde un worker lanza SecurityException, y pedirla dentro del worker y
  // volver a capturar funciona.
  //
  // Se re-pide aqui en vez de exigir que cada worker lo haga al nacer porque
  // capturan dos (el bucle y el de efectos del grabador), el segundo se crea
  // tarde y bajo demanda, y cablearlo en cada uno deja el hueco abierto para
  // el tercero que venga. Un `null` es un frame perdido, que el bucle ya trata
  // como TICK y acaba parando por `maxConsecutiveMisses`.
  function trasFallarLaCaptura(error) {
    if (repeticiones >= MAX_REPETICIONES_PERMISO) {
      // UNA vez por racha, no una por frame. Con la proyección muerta el bucle
      // pasa por aquí a ~11 frames por segundo y esta línea se repetía tantas
      // veces que se llevaba el log por delante — el del owner del 2026-09-17
      // llegó con 375 frames y ni una sola línea entre latidos, que es lo que
      // pasa cuando el único log que queda hay que recortarlo para poder
      // leerlo. El aviso importa una vez; lo que importa después es CUÁNTO
      // lleva así, y eso lo dice el recuento al volver.
      rendidosSeguidos += 1;
      if (rendidosSeguidos === 1) {
        registrar(`screen: captura fallida y sin reintentos de permiso (${error.message}).`
          + ' El bucle seguirá sin ver nada: para el script, reinicia AutoJS6 y'
          + ' concede la captura otra vez');
      }
      return null;
    }

    repeticiones += 1;
    registrar(`screen: la captura ha fallado (${error.message}); pidiendo la proyección en este hilo`);

    // Pedir la proyeccion no solo devuelve `false`: LANZA. Android saca el
    // dialogo del sistema desde una Activity, y si AutoJS6 no esta en primer
    // plano —que es el caso normal de este repo: la burbuja encima del juego—
    // no hay a quien sacarlo y la peticion revienta por timeout a los 5 s.
    // Comprobado en dispositivo el 2026-09-17 a las 22:08:49, grabando con ●
    // desde fuera de AutoJS6: «TimeoutException: Start activity to request
    // screen capture timeout (5000ms). Make sure that the app is in foreground».
    //
    // `capture()` promete `Image|null` y ese throw cruzaba la frontera: se lo
    // comia el worker del grabador, que se quedo sin ejecutar el `SHOW_OVERLAY`
    // y dejo la interfaz oculta y muerta. Un permiso que no se puede pedir es un
    // frame perdido como cualquier otro; lo que no puede ser es una excepcion.
    let concedida;
    try {
      // Mismo `{ oneShot: false }` que en `env.js`, y por el mismo motivo: sin
      // el, esta re-peticion devuelve una proyeccion que sirve para UNA captura
      // y el bucle vuelve a quedarse ciego en el frame siguiente.
      concedida = images.requestScreenCapture({ oneShot: false });
    } catch (fallo) {
      registrar(`screen: no se pudo pedir la proyección (${fallo.message});`
        + ' Android solo la concede con AutoJS6 en primer plano, frame perdido');
      return null;
    }
    if (!concedida) {
      registrar('screen: permiso de captura denegado al re-pedirlo, frame perdido');
      return null;
    }

    try {
      const frame = images.captureScreen();
      if (frame) {
        registrar('screen: captura recuperada tras pedir la proyección en este hilo');
        rendidosSeguidos = 0;
        // Recuperar es lo que distingue un hilo nuevo de una proyeccion rota:
        // el presupuesto es para los fallos seguidos, no para los arranques.
        repeticiones = 0;
      }
      return frame ? frame : null;
    } catch (segundo) {
      registrar(`screen: la captura sigue fallando tras re-pedirla (${segundo.message}), frame perdido`);
      return null;
    }
  }

  // match(img, target, region) -> {point: {x, y}, similarity} | null
  //
  // `region` llega ya escalada a píxeles del dispositivo; el punto que
  // devuelve el motor también es nativo y no se escala en ningún sitio.
  // `best()` es un método del MatchingResult (verificado en docs.autojs6.com).
  function match(img, target, region) {
    const plantilla = plantillaDe(target);
    // Sin plantilla no hay match posible. Es lo mismo que un frame sin el
    // objetivo en pantalla, y el bucle ya sabe tratarlo.
    if (!plantilla) return null;

    const opciones = { threshold: UMBRAL_SUELO, max: 1 };
    if (region) opciones.region = region;

    const resultado = images.matchTemplate(img, plantilla, opciones);
    if (!resultado) return null;

    const mejor = resultado.best();
    if (!mejor || !mejor.point) return null;

    return {
      point: { x: mejor.point.x, y: mejor.point.y },
      similarity: mejor.similarity,
    };
  }

  // Minúsculas fuera, acentos fuera, espacios colapsados. A mano y no con
  // `String.prototype.normalize`: Rhino no garantiza que exista, y la tabla
  // cubre lo que el juego escribe (español).
  const SIN_ACENTO = { 'Á': 'A', 'À': 'A', 'Ä': 'A', 'Â': 'A', 'É': 'E', 'È': 'E', 'Ë': 'E', 'Ê': 'E',
    'Í': 'I', 'Ì': 'I', 'Ï': 'I', 'Î': 'I', 'Ó': 'O', 'Ò': 'O', 'Ö': 'O', 'Ô': 'O',
    'Ú': 'U', 'Ù': 'U', 'Ü': 'U', 'Û': 'U', 'Ñ': 'N', 'Ç': 'C' };

  function normalizarTexto(texto) {
    return String(texto).toUpperCase()
      .replace(/[ÁÀÄÂÉÈËÊÍÌÏÎÓÒÖÔÚÙÜÛÑÇ]/g, (letra) => SIN_ACENTO[letra])
      .replace(/\s+/g, ' ')
      .trim();
  }

  // matchText(img, text, region) -> {point, similarity, text, confidence} | null
  //
  // Reconoce por TEXTO: recorta `region` ([x, y, w, h], píxeles del dispositivo,
  // como en `match`), pasa OCR solo a ese recorte y devuelve la primera caja
  // cuyo texto CONTIENE `text` ya normalizado (el título del juego lleva sufijo
  // de nivel, «AHUMADERO • III»). El OCR es lento: sin región no se mira nada,
  // jamás se pasa a pantalla completa.
  //
  // `similarity` es 1 en un acierto: la inclusión de texto no tiene grado, y así
  // el corredor usa el mismo `isHit` que con plantillas. La confianza del motor
  // va aparte. `point` es el centro de la caja, en píxeles del dispositivo.
  //
  // El `Image` del frame no se recicla (norma de `captureScreen()`); el recorte
  // SÍ, siempre: uno perdido por frame agota la memoria del móvil.
  function matchText(img, text, region) {
    if (!img || !region) return null;
    const buscado = normalizarTexto(text);
    if (buscado === '') return null;

    const x = Math.max(0, Math.round(region[0]));
    const y = Math.max(0, Math.round(region[1]));
    const w = Math.min(Math.round(region[2]), img.width - x);
    const h = Math.min(Math.round(region[3]), img.height - y);
    if (w <= 0 || h <= 0) return null;

    const recorte = images.clip(img, x, y, w, h);
    if (!recorte) return null;
    let cajas;
    try {
      cajas = ocr.detect(recorte);
    } finally {
      if (recorte !== img) recorte.recycle();
    }
    if (!cajas) return null;

    for (let i = 0; i < cajas.length; i += 1) {
      const caja = cajas[i];
      if (!caja || !caja.bounds || normalizarTexto(caja.label).indexOf(buscado) === -1) continue;
      return {
        point: {
          x: Math.round(x + (caja.bounds.left + caja.bounds.right) / 2),
          y: Math.round(y + (caja.bounds.top + caja.bounds.bottom) / 2),
        },
        similarity: 1,
        text: caja.label,
        confidence: caja.confidence,
      };
    }
    return null;
  }

  // Recorte efectivo: la región pedida, limitada a lo que existe en las DOS
  // imágenes. `Bitmap.getPixels` lanza si el recorte se sale de los límites, y
  // una región mal escalada no puede tumbar el bucle de escaneo. Devuelve null
  // si no queda nada que observar.
  function recorteComun(prev, img, region) {
    const ancho = Math.min(prev.width, img.width);
    const alto = Math.min(prev.height, img.height);

    // Enteros: `getPixels` no acepta coordenadas fraccionarias.
    const x = Math.max(0, Math.round(region[0]));
    const y = Math.max(0, Math.round(region[1]));
    const w = Math.min(Math.round(region[2]), ancho - x);
    const h = Math.min(Math.round(region[3]), alto - y);

    if (w <= 0 || h <= 0) return null;
    return { x: x, y: y, width: w, height: h };
  }

  // Lee de golpe los píxeles del recorte: UNA llamada Java por imagen.
  //
  // El buffer se reserva como `int[]` de Java a propósito. Sobre Rhino, pasar
  // un array de JavaScript a un método que espera `int[]` convierte una copia,
  // así que lo que `getPixels` escriba (es un parámetro de salida) no volvería
  // al lado JavaScript y el diff saldría siempre 0.
  function leerRegion(img, recorte) {
    const total = recorte.width * recorte.height;
    const buffer = java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, total);
    // stride = ancho del recorte: el buffer sale empaquetado fila a fila.
    img.getBitmap().getPixels(buffer, 0, recorte.width, recorte.x, recorte.y, recorte.width, recorte.height);
    return buffer;
  }

  // regionDiff(prev, img, region) -> number|null
  //
  // Fracción [0,1] de píxeles de la región que han cambiado respecto al frame
  // anterior. Es la única señal de «ha pasado algo» cuando el tap va por
  // fallback y no hay plantilla que verificar; el umbral de ruido lo pone la
  // máquina, aquí solo se mide.
  //
  // `null` cuando no hay con qué comparar. Nunca `images.pixel(x, y)` por
  // muestra: son miles de saltos a Java por frame en un bucle que corre cada
  // pocos cientos de ms.
  function regionDiff(prev, img, region) {
    if (!prev || !img || !region) return null;
    // `captureScreen()` puede devolver el mismo Image dos veces seguidas (la
    // doc habla de ~16ms): mismo objeto es «no ha cambiado nada», y no hace
    // falta gastar dos llamadas Java para averiguarlo.
    if (prev === img) return 0;

    const recorte = recorteComun(prev, img, region);
    if (!recorte) return null;

    const anteriores = leerRegion(prev, recorte);
    const actuales = leerRegion(img, recorte);

    let distintos = 0;
    for (let fila = 0; fila < recorte.height; fila += 1) {
      const base = fila * recorte.width;
      for (let columna = 0; columna < recorte.width; columna += 1) {
        if (anteriores[base + columna] !== actuales[base + columna]) distintos += 1;
      }
    }

    return distintos / (recorte.width * recorte.height);
  }

  // release(): recicla cada plantilla UNA vez. Se saca del caché antes de
  // reciclar, así un segundo `release()` no puede reciclar dos veces la misma
  // imagen ni depender de que ImageWrapper exponga un `recycled` fiable.
  function release() {
    Object.keys(plantillas).forEach((ruta) => {
      const plantilla = plantillas[ruta];
      delete plantillas[ruta];
      if (plantilla) plantilla.recycle();
    });
    registrar('screen: plantillas liberadas');
  }

  return {
    capture: capture,
    match: match,
    matchText: matchText,
    regionDiff: regionDiff,
    stats: stats,
    release: release,
  };
}

module.exports = { createScreen: createScreen };
