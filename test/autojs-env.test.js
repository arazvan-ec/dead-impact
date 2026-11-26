'use strict';

// `src/autojs/env.js` toca globals de AutoJS6, así que en Node solo se ejecuta
// con los globals falsos de `test/mocks/autojs-globals.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const RUTA_ENV = path.join(__dirname, '..', 'src', 'autojs', 'env.js');

// `env.js` lee los globals en cada llamada, no al requerirse, pero el require
// se hace dentro de cada test para que el módulo nunca se cargue sin mocks.
function cargarEnv() {
  delete require.cache[require.resolve(RUTA_ENV)];
  return require(RUTA_ENV);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

test('ensureReady espera al servicio de accesibilidad antes de nada', () => {
  conMocks({}, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.equal(spies.auto.waitFor, 1, 'auto.waitFor() debe invocarse');
  });
});

test('con permiso de captura concedido devuelve la resolución del dispositivo', () => {
  conMocks({ requestScreenCapture: true, device: { width: 1440, height: 3200 } }, (spies) => {
    const resultado = cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.deepEqual(resultado, { deviceRes: { width: 1440, height: 3200 } });
    assert.equal(spies.images.requestScreenCapture, 1);
  });
});

test('con permiso denegado avisa por toast y devuelve null, sin reintentar', () => {
  conMocks({ requestScreenCapture: false }, (spies) => {
    const avisos = [];
    const resultado = cargarEnv().ensureReady({
      toast: (mensaje) => avisos.push(mensaje),
      log: spies.log,
    });
    assert.equal(resultado, null, 'sin permiso de captura no hay entorno utilizable');
    assert.equal(spies.images.requestScreenCapture, 1, 'exactamente un intento, sin reintento');
    assert.equal(avisos.length, 1, 'el usuario tiene que enterarse por toast');
    assert.match(avisos[0], /captura/i);
  });
});

test('el permiso se pide una sola vez por llamada aunque el global mienta con undefined', () => {
  conMocks({ requestScreenCapture: () => undefined }, (spies) => {
    const resultado = cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.equal(resultado, null, 'cualquier valor falsy es denegación');
    assert.equal(spies.images.requestScreenCapture, 1);
  });
});

test('registra por log lo que ha resuelto, para poder depurar el arranque', () => {
  conMocks({ device: { width: 1080, height: 2400 } }, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });
    assert.ok(spies.logs.length > 0, 'el arranque debe dejar rastro en el log');
    assert.ok(
      spies.logs.some((linea) => /1080/.test(String(linea)) && /2400/.test(String(linea))),
      `el log debe incluir la resolución resuelta; fue: ${JSON.stringify(spies.logs)}`,
    );
  });
});

// --- la captura de prueba ---------------------------------------------------
//
// `requestScreenCapture()` puede devolver `true` con una proyección que Android
// ya no acepta: comprobado en dispositivo el 2026-09-14, con `captureScreen()`
// lanzando un SecurityException después. Creerse el booleano traslada el fallo
// al primer frame real — dentro del bucle, en un worker y detrás del ▶.

test('ensureReady captura una vez de prueba antes de darse por listo', () => {
  conMocks({}, (spies) => {
    const listo = cargarEnv().ensureReady({ toast: () => {}, log: spies.log });

    assert.notEqual(listo, null);
    assert.equal(spies.images.captureScreen, 1, 'el permiso concedido se comprueba capturando');
    const orden = spies.eventos.map((e) => e.nombre !== undefined ? e.nombre : e);
    assert.ok(JSON.stringify(orden).indexOf('images.requestScreenCapture') <
      JSON.stringify(orden).indexOf('images.captureScreen'),
      'primero el permiso, después la prueba');
  });
});

// La medida que desatascó la semana. Dispositivo, 2026-09-20 — Android 16 (SDK
// 36), AutoJS6 6.7.0: la proyección pedida SIN opciones devuelve `true` y luego
// da 0 de 5 capturas, todas con «Don't re-use the resultData…»; pedida con
// `{oneShot: false}`, 5 de 5. El modo por defecto monta y desmonta un
// VirtualDisplay por captura y Android lo prohíbe desde la segunda. Cabe en un
// parámetro, y sin él el bucle no ve la pantalla ni una vez.
test('ensureReady pide la proyección en el modo que aguanta más de una captura', () => {
  conMocks({}, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });

    assert.equal(spies.images.requestScreenCapture, 1, 'se pide una vez, no se reintenta');
    assert.deepEqual(spies.images.requestScreenCaptureArgs, [{ oneShot: false }],
      'sin `oneShot: false` la concesión sirve para UNA captura y el bucle se queda ciego');
  });
});

// La prueba AVISA, no aborta. Nació como gate y dejó de tener sentido al saber
// que la proyección es por hilo: este fallo en el principal es recuperable,
// porque `screen.capture()` la pide en el suyo. Comprobado en dispositivo el
// 2026-09-15 — con el gate puesto, el script no arrancaba por algo que el bucle
// ya arregla solo.
//
// Lo que SÍ cambia el 2026-09-20, y es una corrección de este mismo contrato:
// el aviso sale por toast y no solo por consola. Hasta aquí este caso afirmaba
// «no es un problema del owner: es una nota para el log», y el dispositivo lo
// desmintió — en ese run la re-petición del bucle salió DENEGADA, así que el
// fallo no era recuperable, y el owner gastó 50 s y dos rondas de ▶ contra un
// bucle que no veía nada. Recuperable no es lo mismo que garantizado: esta
// línea es el único aviso que llega a tiempo, y en el móvil nadie está mirando
// la consola de AutoJS6.
test('ensureReady vuelve a pedir la proyección cuando la primera no vale', () => {
  // Lo que midió la sonda en el móvil el 2026-09-20: la PRIMERA concesión da
  // una proyección que no captura, y la SEGUNDA, seguida, sí. Aquí es el único
  // sitio del run donde se puede pedir — AutoJS6 está delante y el diálogo
  // puede salir. Desde el bucle, con el juego en pantalla, sale denegada.
  let intentos = 0;
  conMocks({
    captureScreen: function () {
      intentos += 1;
      if (intentos === 1) throw new Error('Don\'t re-use the resultData to retrieve the same projection');
      return mocks.crearImagen({ width: 2316, height: 1080 });
    },
  }, (spies) => {
    const avisos = [];
    const listo = cargarEnv().ensureReady({ toast: (t) => { avisos.push(t); }, log: spies.log });

    assert.notEqual(listo, null);
    assert.equal(spies.images.requestScreenCapture, 2, 'se pide otra vez, que es lo que la arregla');
    assert.deepEqual(spies.images.requestScreenCaptureArgs, [{ oneShot: false }, { oneShot: false }],
      'y las dos veces en el modo que aguanta más de una captura');
    assert.ok(spies.logs.some((l) => /la segunda captura de prueba OK/.test(l)),
      `el log distingue cuál de las dos valió: ${spies.logs.join(' | ')}`);
    assert.deepEqual(avisos, [], 'si la segunda vale, no hay nada que avisar: el run arranca sano');
  });
});

test('ensureReady avisa por toast si tampoco vale la segunda, y sigue', () => {
  conMocks({
        captureScreen: function () {
      throw new Error('Don\'t re-use the resultData to retrieve the same projection instance');
    },
  }, (spies) => {
    const avisos = [];
    const listo = cargarEnv().ensureReady({ toast: (t) => { avisos.push(t); }, log: spies.log });

    assert.notEqual(listo, null, 'abortar aquí sería abortar por algo que a veces se recupera');
    assert.equal(spies.images.requestScreenCapture, 2, 'un reintento, no un bucle de diálogos');
    assert.equal(avisos.length, 1, 'el owner se entera antes de pulsar ▶, no después de 375 frames');
    assert.match(avisos[0], /fuerza la detención de AutoJS6/,
      'y el aviso dice lo único accionable que queda cuando ni la segunda vale');
  });
});

test('ensureReady avisa también si la captura de prueba devuelve vacío', () => {
  conMocks({ captureScreen: function () { return null; } }, (spies) => {
    const avisos = [];
    const listo = cargarEnv().ensureReady({ toast: (t) => { avisos.push(t); }, log: spies.log });

    assert.notEqual(listo, null);
    assert.equal(avisos.length, 1, 'vacío y excepción son el mismo problema para quien mira la pantalla');
    assert.ok(spies.logs.some((l) => /no devuelve nada/.test(l)));
  });
});

test('el frame de la captura de prueba NO se recicla', () => {
  let frame = null;
  conMocks({
    captureScreen: function () {
      frame = mocks.crearImagen({ width: 1080, height: 2316 });
      return frame;
    },
  }, (spies) => {
    cargarEnv().ensureReady({ toast: () => {}, log: spies.log });

    assert.notEqual(frame, null, 'hubo captura de prueba');
    // La doc de AutoJS6 lo prohíbe para el Image de `captureScreen()`, y esta
    // captura no es una excepción por ser de prueba.
    assert.equal(frame.recycled, false,
      'el Image de captureScreen() no se recicla nunca, tampoco el de la prueba');
  });
});

// La resolución cambia con la orientación, así que medirla una vez al arrancar
// y escalar contra ella todo el run es escalar contra una pantalla que ya no
// existe. Comprobado en dispositivo el 2026-09-15: arranque en vertical
// (1080x2316) y grabación en horizontal (plantilla `@2316x1080`).
test('deviceRes mide la pantalla EN EL MOMENTO, no la del arranque', () => {
  conMocks({ device: { width: 1080, height: 2316 } }, (spies) => {
    const env = cargarEnv();
    const alArrancar = env.ensureReady({ toast: () => {}, log: spies.log });
    assert.deepEqual(alArrancar.deviceRes, { width: 1080, height: 2316 });

    // El móvil gira: el juego va en horizontal.
    globalThis.device = { width: 2316, height: 1080 };

    assert.deepEqual(env.deviceRes(), { width: 2316, height: 1080 },
      'leer la de hace minutos escalaría la region al revés');
  });
});

test('guardarLogEn copia la consola en el fichero pedido, con hora y rotación', () => {
  conMocks({}, (spies) => {
    cargarEnv().guardarLogEn('logs/dead-impact.log');
    assert.equal(spies.console.setGlobalLogConfig.length, 1);
    const config = spies.console.setGlobalLogConfig[0];
    assert.equal(config.file, 'logs/dead-impact.log');
    assert.match(config.filePattern, /%d\{HH:mm:ss\.SSS\} %m%n/);
    assert.ok(config.maxFileSize > 0 && config.maxBackupSize > 0, 'sin rotación el fichero crece sin límite');
  });
});
