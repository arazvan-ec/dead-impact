'use strict';

// `src/autojs/screen.js` toca globals de AutoJS6: en Node solo se ejecuta con
// los globals falsos de `test/mocks/autojs-globals.js`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const RUTA_SCREEN = path.join(__dirname, '..', 'src', 'autojs', 'screen.js');

function cargarScreen() {
  delete require.cache[require.resolve(RUTA_SCREEN)];
  return require(RUTA_SCREEN);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

const TARGET = { template: 'assets/templates/close-loot-bag@1080x2400.png', threshold: 0.85 };
const REGION = [100, 200, 300, 400];

// --- capture ---------------------------------------------------------------

test('capture devuelve el frame que da AutoJS6', () => {
  const frame = mocks.crearImagen({ width: 8, height: 8, nombre: 'frame' });
  conMocks({ captureScreen: () => frame }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.capture(), frame);
    assert.equal(spies.images.captureScreen, 1);
  });
});

test('capture propaga null: un frame perdido no es un error', () => {
  conMocks({ captureScreen: () => null }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.capture(), null);
  });
});

// --- match -----------------------------------------------------------------

test('match devuelve el mejor candidato del motor, sin aplicar el umbral del target', () => {
  const mejor = { point: { x: 640, y: 1200 }, similarity: 0.62 };
  const peor = { point: { x: 10, y: 20 }, similarity: 0.51 };
  conMocks({
    matchTemplate: () => mocks.crearResultado([peor, mejor]),
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });

    const resultado = screen.match(frame, TARGET, REGION);

    assert.deepEqual(resultado, { point: { x: 640, y: 1200 }, similarity: 0.62 },
      'devuelve el mejor candidato aunque 0.62 < threshold 0.85: el umbral es política de la máquina');
  });
});

test('match pasa la región tal cual y pide un solo candidato con un suelo por debajo de cualquier umbral', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);

    assert.equal(spies.images.matchTemplate.length, 1);
    const opciones = spies.images.matchTemplate[0].options;
    assert.deepEqual(opciones.region, REGION, 'la región llega ya escalada, sin tocar');
    assert.equal(opciones.max, 1, 'solo interesa el mejor candidato');
    assert.ok(opciones.threshold > 0 && opciones.threshold < TARGET.threshold,
      `el suelo del motor (${opciones.threshold}) debe quedar por debajo del umbral del target`);
  });
});

test('match sin candidatos devuelve null', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    assert.equal(screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION), null);
  });
});

test('match sin región no manda el campo region al motor', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, null);
    assert.equal('region' in spies.images.matchTemplate[0].options, false);
  });
});

// Antes esto LANZABA, y el aviso explícito era la razón. Pero lanzar aquí
// tumbaba el run entero: comprobado en dispositivo el 2026-09-15 — con
// `close-loot-bag` sin su PNG, el bucle se paraba en la primera vuelta y con él
// todas las demás automatizaciones, incluidas las que sí tuvieran plantilla.
// El aviso se mantiene; lo que se va es el run-killing. Es lo que
// `docs/BACKLOG.md` describía desde el principio y el código no cumplía.
test('plantilla ausente: avisa y no detecta, sin tumbar el run', () => {
  conMocks({ read: () => null, matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    const encontrado = screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);

    assert.equal(encontrado, null, 'sin plantilla no hay match, como un frame sin el objetivo');
    assert.equal(spies.images.matchTemplate.length, 0,
      'ni se llama al motor: pasarle una plantilla nula es pedirle que reviente por dentro');
    assert.ok(spies.logs.some((l) => l.indexOf('plantilla ausente') !== -1),
      'silencioso escondería una ruta mal escrita para siempre');
    assert.match(String(spies.images.read[0]), /close-loot-bag@1080x2400\.png$/);
  });
});

test('plantilla ausente: el aviso sale UNA vez, no una por frame', () => {
  conMocks({ read: () => null, matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    for (let i = 0; i < 5; i += 1) {
      screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);
    }

    const avisos = spies.logs.filter((l) => l.indexOf('plantilla ausente') !== -1);
    assert.equal(avisos.length, 1, 'un aviso por frame deja el log inservible');
    assert.equal(spies.images.read.length, 1, 'ni se reintenta leer el fichero en cada vuelta');
  });
});

test('la plantilla se lee una sola vez por ruta, aunque se busque en cada frame', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    for (let i = 0; i < 5; i += 1) {
      screen.match(mocks.crearImagen({ width: 8, height: 8 }), TARGET, REGION);
    }
    assert.deepEqual(spies.images.read, [TARGET.template], 'images.read una vez, no cinco');
    assert.equal(spies.images.matchTemplate.length, 5);
  });
});

test('dos targets con plantillas distintas se cachean por separado', () => {
  const otro = { template: 'assets/templates/otro@1080x2400.png', threshold: 0.9 };
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });
    screen.match(frame, TARGET, REGION);
    screen.match(frame, otro, REGION);
    screen.match(frame, TARGET, REGION);
    assert.deepEqual(spies.images.read, [TARGET.template, otro.template]);
  });
});

// --- release ---------------------------------------------------------------

test('release recicla cada plantilla UNA vez y jamás un frame de captureScreen', () => {
  const plantillas = {};
  const frame = mocks.crearImagen({ width: 8, height: 8, nombre: 'frame' });
  conMocks({
    captureScreen: () => frame,
    read: (ruta) => {
      plantillas[ruta] = mocks.crearImagen({ width: 4, height: 4, nombre: ruta });
      return plantillas[ruta];
    },
    matchTemplate: () => mocks.crearResultado([]),
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.capture();
    screen.match(frame, TARGET, REGION);
    screen.match(frame, TARGET, REGION);

    screen.release();
    screen.release();

    assert.equal(plantillas[TARGET.template].recycleCount, 1, 'la plantilla se recicla exactamente una vez');
    assert.equal(frame.recycleCount, 0, 'un frame de captureScreen NUNCA se recicla');
  });
});

test('tras release, un match vuelve a leer la plantilla en vez de usar una reciclada', () => {
  conMocks({ matchTemplate: () => mocks.crearResultado([]) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 8, height: 8 });
    screen.match(frame, TARGET, REGION);
    screen.release();
    screen.match(frame, TARGET, REGION);
    assert.deepEqual(spies.images.read, [TARGET.template, TARGET.template]);
  });
});

// --- regionDiff ------------------------------------------------------------

const NEGRO = 0xff000000;
const BLANCO = 0xffffffff;

// Imagen `ancho`x`alto` donde `pintar(x, y)` decide el color de cada píxel.
function imagenPintada(ancho, alto, pintar, nombre) {
  const pixels = new Array(ancho * alto);
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) pixels[y * ancho + x] = pintar(x, y);
  }
  return mocks.crearImagen({ width: ancho, height: alto, pixels: pixels, nombre: nombre });
}

test('regionDiff sin frame previo devuelve null', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const img = imagenPintada(4, 4, () => NEGRO);
    assert.equal(screen.regionDiff(null, img, [0, 0, 4, 4]), null);
  });
});

test('regionDiff de dos imágenes idénticas es 0', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, (x, y) => (x + y) % 2 ? NEGRO : BLANCO, 'prev');
    const img = imagenPintada(4, 4, (x, y) => (x + y) % 2 ? NEGRO : BLANCO, 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 4, 4]), 0);
  });
});

test('regionDiff de dos imágenes opuestas es 1', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, () => NEGRO, 'prev');
    const img = imagenPintada(4, 4, () => BLANCO, 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 4, 4]), 1);
  });
});

test('regionDiff con la mitad de los píxeles cambiados es 0.5', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, () => NEGRO, 'prev');
    const img = imagenPintada(4, 4, (x, y) => (y < 2 ? BLANCO : NEGRO), 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 4, 4]), 0.5);
  });
});

test('regionDiff solo mira dentro de la región: un cambio fuera no cuenta', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(8, 8, () => NEGRO, 'prev');
    const img = imagenPintada(8, 8, (x, y) => (x >= 4 ? BLANCO : NEGRO), 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 4, 8]), 0, 'la mitad izquierda no ha cambiado');
    assert.equal(screen.regionDiff(prev, img, [4, 0, 4, 8]), 1, 'la mitad derecha ha cambiado entera');
  });
});

test('regionDiff hace UNA llamada Java por imagen, nunca un pixel por muestra', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(16, 16, () => NEGRO, 'prev');
    const img = imagenPintada(16, 16, () => BLANCO, 'img');

    screen.regionDiff(prev, img, [0, 0, 16, 16]);

    assert.equal(prev.getPixelsCalls.length, 1, 'una sola lectura del frame anterior');
    assert.equal(img.getPixelsCalls.length, 1, 'una sola lectura del frame actual');
    assert.equal(spies.buffers.length, 2, 'un buffer int[] por imagen, reservado del lado Java');
    spies.buffers.forEach((buffer) => {
      assert.equal(buffer.tipo, 'int', 'el buffer tiene que ser un int[] real: Rhino no escribe de vuelta en un array JS');
      assert.equal(buffer.longitud, 16 * 16);
    });
    assert.equal(typeof images.pixel, 'undefined', 'ni siquiera está disponible images.pixel: si se usara, reventaría');
  });
});

test('regionDiff con el mismo Image en prev e img es 0 sin tocar Java', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    // `captureScreen()` puede devolver el mismo objeto dos veces seguidas
    // (la doc habla de ~16ms): eso es «no ha cambiado nada», no un diff.
    const frame = imagenPintada(4, 4, () => NEGRO, 'frame');
    assert.equal(screen.regionDiff(frame, frame, [0, 0, 4, 4]), 0);
    assert.equal(frame.getPixelsCalls.length, 0, 'no hace falta ninguna llamada Java');
  });
});

test('regionDiff recorta la región a los límites de la imagen en vez de reventar', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, () => NEGRO, 'prev');
    const img = imagenPintada(4, 4, () => BLANCO, 'img');
    // getPixels de Android lanza si el recorte se sale; una región mal
    // escalada no puede tumbar el bucle de escaneo.
    assert.equal(screen.regionDiff(prev, img, [2, 2, 100, 100]), 1);
    assert.deepEqual(
      { x: img.getPixelsCalls[0].x, y: img.getPixelsCalls[0].y, w: img.getPixelsCalls[0].width, h: img.getPixelsCalls[0].height },
      { x: 2, y: 2, w: 2, h: 2 },
    );
  });
});

test('regionDiff con una región vacía o fuera de la imagen devuelve null', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, () => NEGRO, 'prev');
    const img = imagenPintada(4, 4, () => BLANCO, 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 0, 4]), null, 'ancho 0: nada que observar');
    assert.equal(screen.regionDiff(prev, img, [10, 10, 4, 4]), null, 'entera fuera de la imagen');
  });
});

test('regionDiff usa el solape cuando los dos frames no miden lo mismo', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(4, 4, () => NEGRO, 'prev');
    const img = imagenPintada(8, 8, () => BLANCO, 'img');
    assert.equal(screen.regionDiff(prev, img, [0, 0, 8, 8]), 1);
    assert.equal(prev.getPixelsCalls[0].width, 4, 'el recorte se limita a lo que existe en ambas');
  });
});

test('regionDiff redondea una región fraccionaria: getPixels no acepta decimales', () => {
  conMocks({}, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const prev = imagenPintada(8, 8, () => NEGRO, 'prev');
    const img = imagenPintada(8, 8, () => BLANCO, 'img');
    assert.equal(screen.regionDiff(prev, img, [1.4, 2.6, 3.5, 2.2]), 1);
    const llamada = img.getPixelsCalls[0];
    assert.deepEqual(
      { x: llamada.x, y: llamada.y, w: llamada.width, h: llamada.height },
      { x: 1, y: 3, w: 4, h: 2 },
    );
  });
});

// --- la proyección de captura es POR HILO ----------------------------------
//
// Comprobado en dispositivo el 2026-09-15 con un script suelto: dos capturas
// seguidas en el hilo principal funcionan; la PRIMERA desde un worker lanza
// SecurityException; y pedir la proyección dentro del worker y volver a
// capturar funciona. Los dos que capturan en este proyecto —el bucle y el
// worker de efectos del grabador— corren en workers.

function capturaQueFallaHasta(veces, frame) {
  let fallos = 0;
  return function () {
    if (fallos < veces) {
      fallos += 1;
      throw new Error('Don\'t re-use the resultData to retrieve the same projection instance');
    }
    return frame;
  };
}

// Los frames de estos tests son MINUSCULOS y se comparan con `===`, nunca con
// `assert.equal`. Un frame a resolución real son 2,5 millones de píxeles, y al
// fallar la igualdad Node se pone a serializar ese array para pintar el diff:
// el test deja de fallar y pasa a parecer que se cuelga.
test('capture: si la captura lanza, pide la proyección en este hilo y reintenta', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  conMocks({ captureScreen: capturaQueFallaHasta(1, frame) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    assert.ok(screen.capture() === frame, 'el frame llega tras re-pedir la proyección');
    assert.equal(spies.images.requestScreenCapture, 1, 'se pide UNA vez, no por las buenas');
    assert.ok(spies.logs.some((l) => l.indexOf('captura recuperada') !== -1));
  });
});

// El camino mudo de `capture`: `captureScreen()` devuelve vacío SIN lanzar, el
// bucle lo trata como TICK —ni un miss, no es un error— y sigue a toda
// velocidad sin mirar nada. En el log del 2026-09-17 eso fueron 225 frames en
// 25 s con una sola captura real, y el log no lo decía por ningún sitio: solo
// se veía un latido repitiendo los mismos ceros.
test('capture: una racha de frames vacíos se dice una vez, y se dice cuando vuelve', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  let vacias = 3;
  conMocks({ captureScreen: () => (vacias-- > 0 ? null : frame) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    assert.equal(screen.capture(), null);
    assert.equal(screen.capture(), null);
    assert.equal(screen.capture(), null);
    const avisos = spies.logs.filter((l) => /devuelve vacío/.test(l));
    assert.equal(avisos.length, 1,
      `una linea por racha: a 10 frames por segundo, una por frame entierra el log`);

    assert.ok(screen.capture() === frame, 'y cuando vuelve, vuelve');
    const vuelta = spies.logs.filter((l) => /la captura vuelve tras 3 frames vacíos/.test(l));
    assert.equal(vuelta.length, 1,
      `cuántos se perdieron mide cuánto tiempo estuvo el bucle sin ver: ${spies.logs.join(' | ')}`);
    assert.equal(spies.images.requestScreenCapture, 0,
      'un vacío no es una excepción: no se re-pide la proyección ni sale el diálogo del sistema');
  });
});

// Y la re-petición del bucle pide el mismo modo. Si pidiera el de por defecto,
// recuperaría la captura para UN frame y el siguiente volvería a fallar — que es
// exactamente la forma que tenían los logs del owner: una captura recuperada y
// después nada durante cientos de frames.
test('capture: al re-pedir la proyección también pide `oneShot: false`', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  conMocks({ captureScreen: capturaQueFallaHasta(1, frame) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    assert.ok(screen.capture() === frame);
    assert.deepEqual(spies.images.requestScreenCaptureArgs, [{ oneShot: false }],
      'una proyección de una sola captura deja al bucle ciego en el frame siguiente');
  });
});

// El latido decia «N frames, 0 taps, 0 misses» tanto si el bucle habia mirado N
// veces sin ver nada como si no habia llegado a mirar ni una. Son dos averias
// distintas —una es de umbral o de plantilla, la otra es de captura— y esa
// ambiguedad se llevo dos sesiones enteras. `stats()` la parte.
test('capture: lleva la cuenta de lo que hace, para que el latido pueda decirlo', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  let guion = ['imagen', 'vacia', 'lanza', 'imagen'];
  let i = 0;
  conMocks({
    captureScreen: function () {
      const paso = guion[i]; i += 1;
      if (paso === 'lanza') throw new Error('Cannot create VirtualDisplay with non-current MediaProjection');
      return paso === 'imagen' ? frame : null;
    },
    requestScreenCapture: () => false,
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    for (let n = 0; n < 4; n += 1) screen.capture();

    assert.deepEqual(screen.stats(), { llamadas: 4, imagenes: 2, vacias: 1, fallos: 1 },
      'cuatro llamadas: dos imágenes, una vacía y una que lanzó');
  });
});

test('capture: la cuenta que devuelve `stats()` no se puede tocar desde fuera', () => {
  conMocks({ captureScreen: () => mocks.crearImagen({ width: 2, height: 2 }) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    screen.capture();

    const copia = screen.stats();
    copia.imagenes = 999;
    assert.equal(screen.stats().imagenes, 1, 'es una copia: quien la lee no lleva la cuenta');
  });
});

test('capture: no re-pide cuando la captura va bien', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  conMocks({ captureScreen: () => frame }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    screen.capture();
    screen.capture();

    assert.equal(spies.images.requestScreenCapture, 0,
      'pedir la proyección sin necesidad puede sacar el diálogo del sistema');
  });
});

test('capture: si sigue fallando tras re-pedirla, devuelve frame perdido', () => {
  conMocks({ captureScreen: capturaQueFallaHasta(99, null) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    assert.equal(screen.capture(), null, 'un frame perdido, no una excepción que tumbe el bucle');
  });
});

// Pedir la proyeccion no solo devuelve `false`: lanza. Android saca su dialogo
// desde una Activity, y con AutoJS6 en segundo plano —la burbuja encima del
// juego, que es el caso normal de este repo— no hay a quien sacarlo y la
// peticion revienta por timeout. Dispositivo, 2026-09-17: «TimeoutException:
// Start activity to request screen capture timeout (5000ms). Make sure that the
// app is in foreground», grabando con ● desde fuera de AutoJS6. Ese throw se
// colaba por `capture()`, que promete `Image|null`, y tumbaba al worker del
// grabador dejando la interfaz oculta.
test('capture: si pedir la proyección lanza, es un frame perdido y no una excepción', () => {
  conMocks({
    captureScreen: capturaQueFallaHasta(99, null),
    requestScreenCapture: () => {
      throw new Error('Start activity to request screen capture timeout (5000ms).'
        + ' Make sure that the app is in foreground');
    },
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    assert.equal(screen.capture(), null, 'frame perdido: quien llama sigue vivo');
    assert.ok(spies.logs.some((l) => /en primer plano/.test(l)),
      `y queda dicho qué hacer, que desde el log es lo único accionable: ${spies.logs.join(' | ')}`);
  });
});

test('capture: deja de re-pedir tras unos cuantos intentos', () => {
  conMocks({ captureScreen: capturaQueFallaHasta(99, null) }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    for (let i = 0; i < 10; i += 1) screen.capture();

    assert.equal(spies.images.requestScreenCapture, 3,
      'una captura rota de verdad no puede sacar el diálogo del sistema una vez por frame');
  });
});

// El presupuesto es para los fallos SEGUIDOS, no para los arranques. Cada hilo
// nuevo que captura (cada ▶, cada flujo) falla su primera captura a propósito y
// la recupera re-pidiendo la proyección: eso no puede gastar nada. Con el
// contador por proceso, el cuarto arranque dejaba la captura muerta hasta
// reiniciar AutoJS6.
test('capture: muchos hilos nuevos seguidos siguen capturando, cada uno con su re-petición', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  let hiloNuevo = false;
  conMocks({
    // Un hilo nuevo falla en su primera captura y luego va bien.
    captureScreen: function () {
      if (hiloNuevo) {
        hiloNuevo = false;
        throw new Error('Don\'t re-use the resultData to retrieve the same projection instance');
      }
      return frame;
    },
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    for (let arranque = 0; arranque < 10; arranque += 1) {
      hiloNuevo = true;
      assert.ok(screen.capture() === frame, `el arranque ${arranque + 1} se quedó sin captura`);
      assert.ok(screen.capture() === frame);
    }
    assert.equal(spies.images.requestScreenCapture, 10, 'una re-petición por hilo nuevo');
  });
});

// Y el tope sigue valiendo para lo que lo justifica: una proyección denegada o
// muerta no recupera nunca, así que ahí los fallos sí se acumulan. Que los hilos
// sanos de antes no lo vacíen es el mismo contrato visto del otro lado.
test('capture: denegaciones seguidas siguen parando en el tope aunque antes hubiera hilos sanos', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  let rota = false;
  conMocks({
    captureScreen: function () {
      if (rota) throw new Error('Cannot create VirtualDisplay with non-current MediaProjection');
      return frame;
    },
    requestScreenCapture: () => !rota,
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    for (let i = 0; i < 5; i += 1) screen.capture();

    rota = true;
    for (let i = 0; i < 20; i += 1) assert.equal(screen.capture(), null);

    assert.equal(spies.images.requestScreenCapture, 3,
      'un permiso denegado no puede sacar el diálogo del sistema una vez por frame');
  });
});

// Y tampoco puede escribir una línea por frame. Con la proyección muerta el
// bucle pasa por aquí unas 11 veces por segundo, y el log del owner del
// 2026-09-17 llegó con 375 frames y nada entre latidos: cuando el único
// instrumento que queda hay que recortarlo para poder leerlo, ya no es un
// instrumento. El aviso importa una vez; después importa cuánto lleva así.
test('capture: sin reintentos de permiso se avisa una vez, no una por frame', () => {
  const frame = mocks.crearImagen({ width: 2, height: 2 });
  let rotas = 20;
  conMocks({
    captureScreen: function () {
      if (rotas-- > 0) throw new Error('Cannot create VirtualDisplay with non-current MediaProjection');
      return frame;
    },
    requestScreenCapture: () => false,
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });

    for (let i = 0; i < 15; i += 1) assert.equal(screen.capture(), null);
    const avisos = spies.logs.filter((l) => /sin reintentos de permiso/.test(l));
    assert.equal(avisos.length, 1, `una por racha, no 15: ${avisos.length} líneas`);
    assert.match(avisos[0], /reinicia AutoJS6/,
      'y dice lo único accionable: la proyección no se recupera sola');

    // El resto de la racha, y después vuelve.
    for (let i = 0; i < 5; i += 1) screen.capture();
    assert.ok(screen.capture() === frame);
    const vuelta = spies.logs.filter((l) => /frames sin proyección/.test(l));
    assert.equal(vuelta.length, 1, `la vuelta también se dice: ${spies.logs.join(' | ')}`);
    // 17 y no 20: los tres primeros fallos se los llevan los reintentos de
    // permiso, que son otra cosa y ya dejan su propia línea cada uno.
    assert.match(vuelta[0], /17 frames sin proyección/,
      'con el recuento, que es lo que mide cuánto tiempo estuvo el bucle ciego');
  });
});


// --- matchText --------------------------------------------------------------

function caja(label, left, top, right, bottom) {
  return { label: label, confidence: 0.9, bounds: { left: left, top: top, right: right, bottom: bottom } };
}

function textoCon(cajas, cuerpo) {
  const recortes = [];
  conMocks({
    clip: () => { const r = mocks.crearImagen({ width: 4, height: 4, nombre: 'recorte' }); recortes.push(r); return r; },
    ocrDetect: () => cajas,
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    cuerpo(screen, spies, recortes);
  });
}

test('matchText encuentra el texto sin importar mayúsculas, acentos ni espacios', () => {
  textoCon([caja('  Cámara   de  Ahumadéro ', 10, 20, 110, 60)], (screen) => {
    const frame = mocks.crearImagen({ width: 2316, height: 1080 });
    const m = screen.matchText(frame, 'camara de AHUMADERO', [100, 200, 600, 100]);
    assert.equal(m.similarity, 1);
  });
});

test('matchText acepta el sufijo de nivel: «AHUMADERO • III» contiene «ahumadero»', () => {
  textoCon([caja('AHUMADERO • III', 0, 0, 100, 40)], (screen) => {
    const frame = mocks.crearImagen({ width: 2316, height: 1080 });
    assert.ok(screen.matchText(frame, 'Ahumadero', [0, 0, 500, 100]));
  });
});

test('matchText devuelve null si ninguna caja contiene el texto', () => {
  textoCon([caja('ALMACEN', 0, 0, 100, 40)], (screen) => {
    const frame = mocks.crearImagen({ width: 2316, height: 1080 });
    assert.equal(screen.matchText(frame, 'Recoger', [0, 0, 500, 100]), null);
  });
});

test('matchText: el point es el centro de la caja en píxeles del dispositivo (offset de la región)', () => {
  textoCon([caja('Recoger', 10, 20, 110, 60)], (screen) => {
    const frame = mocks.crearImagen({ width: 2316, height: 1080 });
    const m = screen.matchText(frame, 'recoger', [100, 200, 600, 100]);
    assert.deepEqual(m.point, { x: 160, y: 240 });
  });
});

test('matchText recorta a la región antes del OCR, recicla el recorte y no el frame', () => {
  textoCon([caja('Recoger', 0, 0, 10, 10)], (screen, spies, recortes) => {
    const frame = mocks.crearImagen({ width: 2316, height: 1080 });
    screen.matchText(frame, 'Recoger', [100, 200, 600, 100]);

    assert.deepEqual(spies.images.clip.map((c) => [c.x, c.y, c.w, c.h]), [[100, 200, 600, 100]]);
    assert.equal(spies.ocr.detect.length, 1);
    assert.equal(spies.ocr.detect[0].img, recortes[0], 'el OCR ve el recorte, no el frame');
    assert.equal(recortes[0].recycleCount, 1);
    assert.equal(frame.recycled, false, 'el frame de captureScreen no se recicla nunca');
  });
});

test('matchText recicla el recorte aunque el OCR lance', () => {
  const recortes = [];
  conMocks({
    clip: () => { const r = mocks.crearImagen({ width: 4, height: 4 }); recortes.push(r); return r; },
    ocrDetect: () => { throw new Error('ocr roto'); },
  }, (spies) => {
    const screen = cargarScreen().createScreen({ log: spies.log });
    const frame = mocks.crearImagen({ width: 100, height: 100 });
    assert.throws(() => screen.matchText(frame, 'x', [0, 0, 50, 50]), /ocr roto/);
    assert.equal(recortes[0].recycleCount, 1);
  });
});

test('matchText sin región no pasa OCR a pantalla completa', () => {
  textoCon([caja('Recoger', 0, 0, 10, 10)], (screen, spies) => {
    const frame = mocks.crearImagen({ width: 100, height: 100 });
    assert.equal(screen.matchText(frame, 'Recoger', null), null);
    assert.equal(spies.ocr.detect.length, 0);
  });
});

test('matchText limita la región a la imagen y descarta la que queda fuera', () => {
  textoCon([], (screen, spies) => {
    const frame = mocks.crearImagen({ width: 100, height: 100 });
    screen.matchText(frame, 'x', [80, 80, 500, 500]);
    assert.deepEqual([spies.images.clip[0].w, spies.images.clip[0].h], [20, 20]);
    assert.equal(screen.matchText(frame, 'x', [200, 0, 50, 50]), null);
    assert.equal(spies.ocr.detect.length, 1, 'la región fuera de la imagen ni se recorta');
  });
});
