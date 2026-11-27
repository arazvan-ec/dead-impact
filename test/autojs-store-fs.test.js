'use strict';

// `src/autojs/store-fs.js` toca globals de AutoJS6 (`files`, `images`): en Node
// solo se ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// El FS del doble se comporta como el del móvil en lo que aquí importa:
// `files.read` de un fichero ausente LANZA, y una ruta relativa y la misma bajo
// `files.cwd()` son EL MISMO fichero. Las dos cosas están cubiertas abajo
// porque son justo las que hacen fácil implementar mal `loadDevice`.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const fixtures = require('./fixtures.js');

const RUTA_STORE_FS = path.join(__dirname, '..', 'src', 'autojs', 'store-fs.js');

function cargarStoreFs() {
  delete require.cache[require.resolve(RUTA_STORE_FS)];
  return require(RUTA_STORE_FS);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

// La ruta de la capa device tal y como la declara `settings.deviceStorePath`:
// relativa, que es la forma en la que la recibirá el adaptador en el móvil.
const RUTA = 'data/targets.json';

// --- loadDevice: el fichero no existe --------------------------------------

test('loadDevice: un fichero que no existe es un store vacío, no un error', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), {});
  });
});

test('loadDevice: el fichero ausente se detecta sin dejar que `files.read` lance', () => {
  // El doble lanza en `read` si el fichero no está, igual que el móvil. Que
  // este caso no lance es la mitad del contrato; la otra mitad es que no se
  // llegue a leer a ciegas, que es lo que lo hace robusto y no casual.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.doesNotThrow(() => store.loadDevice(RUTA));
    assert.deepEqual(spies.files.exists, [RUTA], 'tiene que preguntar por exists');
  });
});

// --- loadDevice: contenido que no sirve ------------------------------------

test('loadDevice: JSON inválido devuelve {} y lo registra, sin lanzar', () => {
  const roto = '{"bolsa-de-loot": {"mode": "detect"';
  conMocks({ files: { 'data/targets.json': roto } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    let cargado;
    assert.doesNotThrow(() => { cargado = store.loadDevice(RUTA); });
    assert.deepEqual(cargado, {});
    assert.equal(spies.logs.length, 1, 'un JSON roto tiene que dejar rastro');
    assert.match(spies.logs[0], /data\/targets\.json/);
  });
});

test('loadDevice: un texto que NO es un objeto devuelve {} y lo registra', () => {
  // `JSON.parse` acepta estos cuatro sin rechistar, y los cuatro dejarían al
  // resto del sistema iterando sobre algo que no es un mapa de targets.
  const noObjetos = ['null', '[]', '42', '"bolsa-de-loot"', 'true'];

  noObjetos.forEach((texto) => {
    conMocks({ files: { 'data/targets.json': texto } }, (spies) => {
      const store = cargarStoreFs().createStoreFs({ log: spies.log });

      let cargado;
      assert.doesNotThrow(() => { cargado = store.loadDevice(RUTA); }, `no debe lanzar con ${texto}`);
      assert.deepEqual(cargado, {}, `${texto} no es un mapa de targets`);
      assert.equal(spies.logs.length, 1, `${texto} tiene que dejar rastro`);
    });
  });
});

test('loadDevice: un fichero vacío no lanza y devuelve {}', () => {
  conMocks({ files: { 'data/targets.json': '' } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), {});
  });
});

// --- loadDevice: el camino bueno -------------------------------------------

test('loadDevice: un store válido se devuelve entero, con todos sus campos', () => {
  const entrada = fixtures.entradaGrabada();
  const contenido = JSON.stringify({ 'bolsa-de-loot': entrada }, null, 2);

  conMocks({ files: { 'data/targets.json': contenido } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadDevice(RUTA), { 'bolsa-de-loot': entrada });
    assert.deepEqual(spies.logs, [], 'el camino bueno no registra nada');
  });
});

test('loadDevice: la ruta relativa y la misma bajo `cwd()` son el mismo store', () => {
  // El móvil resuelve lo relativo contra `files.cwd()`. Que el adaptador no
  // normalice por su cuenta es lo que hace que `settings.deviceStorePath` y una
  // ruta absoluta apunten a la misma entrada, y no a dos stores distintos.
  const entrada = fixtures.entradaGrabada();
  const contenido = JSON.stringify({ 'bolsa-de-loot': entrada }, null, 2);

  conMocks({ cwd: '/sdcard/dead-impact', files: { 'data/targets.json': contenido } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(
      store.loadDevice('/sdcard/dead-impact/data/targets.json'),
      store.loadDevice(RUTA),
    );
  });
});

// --- saveDevice: nunca un write a medias -----------------------------------

test('saveDevice: escribe COMPLETO a un temporal y lo mueve encima del destino', () => {
  // La salvaguarda del spec no es «escribir bien», es que el destino no pueda
  // quedar a medias: se publica con un movimiento, que es atómico en el FS.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const targets = { 'bolsa-de-loot': fixtures.entradaGrabada() };

    store.saveDevice(RUTA, targets);

    assert.equal(spies.files.writes.length, 1, 'un solo write, y no al destino');
    assert.notEqual(spies.files.writes[0].ruta, RUTA, 'el destino no se escribe directamente');
    // El destino va ABSOLUTO: `files.move` no resuelve el suyo contra el
    // directorio del script (solo el origen), asi que uno relativo apunta a la
    // raiz del sistema y el move falla. Es el fallo que el dispositivo dio el
    // 2026-09-14 en cada conmutacion del panel.
    assert.equal(spies.files.moves.length, 1);
    assert.equal(spies.files.moves[0].origen, spies.files.writes[0].ruta);
    assert.equal(spies.files.moves[0].destino.charAt(0), '/',
      'un destino relativo no lo resuelve nadie y el move devuelve false');
    assert.equal(spies.files.moves[0].destino, files.path(RUTA));
    assert.equal(spies.files.contenido(RUTA), spies.files.writes[0].contenido);
  });
});

test('saveDevice: el orden es escribir el temporal ANTES de moverlo', () => {
  // Al revés —mover y luego escribir— el destino existiría vacío durante un
  // instante, que es exactamente el estado a medias que esto evita.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveDevice(RUTA, { 'bolsa-de-loot': fixtures.entradaGrabada() });

    const secuencia = spies.eventos
      .filter((evento) => evento.tipo === 'files.write' || evento.tipo === 'files.move')
      .map((evento) => evento.tipo);
    assert.deepEqual(secuencia, ['files.write', 'files.move']);
  });
});

test('saveDevice: el temporal no sobrevive a un guardado correcto', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveDevice(RUTA, { 'bolsa-de-loot': fixtures.entradaGrabada() });

    assert.deepEqual(spies.files.rutas(), ['/sdcard/dead-impact/data/targets.json']);
  });
});

test('saveDevice: una entrada nueva no borra las anteriores', () => {
  // El store se escribe entero en cada cambio, así que «no perder lo de antes»
  // depende de que quien guarda parta de lo cargado. El round-trip es la prueba.
  const previas = {
    'bolsa-de-loot': fixtures.entradaGrabada(),
    'cofre': fixtures.entradaGrabada({ name: 'Cofre', template: 'assets/templates/cofre@1080x2400.png' }),
  };
  const contenido = `${JSON.stringify(previas, null, 2)}\n`;

  conMocks({ files: { 'data/targets.json': contenido } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    const targets = store.loadDevice(RUTA);
    targets['puerta'] = fixtures.entradaGrabada({ name: 'Puerta', mode: 'off' });
    store.saveDevice(RUTA, targets);

    const releido = store.loadDevice(RUTA);
    assert.deepEqual(Object.keys(releido).sort(), ['bolsa-de-loot', 'cofre', 'puerta']);
    assert.deepEqual(releido['bolsa-de-loot'], previas['bolsa-de-loot']);
    assert.deepEqual(releido['cofre'], previas['cofre']);
  });
});

test('saveDevice: formato con dos espacios y salto final — el diff en git es el contrato', () => {
  // D2: el sync móvil → repo se revisa leyendo el diff. En una línea, el owner
  // no puede ver qué grabó, así que el formato es funcional y no cosmético.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const targets = { 'bolsa-de-loot': fixtures.entradaGrabada() };

    store.saveDevice(RUTA, targets);

    const texto = spies.files.contenido(RUTA);
    assert.equal(texto, `${JSON.stringify(targets, null, 2)}\n`);
    assert.ok(texto.endsWith('}\n'), 'tiene que terminar en un salto de línea');
    assert.ok(texto.indexOf('\n  "bolsa-de-loot"') !== -1, 'indentado a dos espacios');
  });
});

test('saveDevice → loadDevice: round-trip sin pérdida', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const targets = {
      'bolsa-de-loot': fixtures.entradaGrabada(),
      'cofre': fixtures.entradaGrabada({ name: 'Cofre', mode: 'act', tapAt: { x: 864, y: 1560 } }),
    };

    store.saveDevice(RUTA, targets);

    assert.deepEqual(store.loadDevice(RUTA), targets);
  });
});

test('saveDevice: un store vacío se guarda como {} y se relee como {}', () => {
  // Es el estado inicial que el repo trackea: tiene que poder escribirse.
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveDevice(RUTA, {});

    assert.equal(spies.files.contenido(RUTA), '{}\n');
    assert.deepEqual(store.loadDevice(RUTA), {});
  });
});

test('saveDevice: si el movimiento falla, el destino NO se toca y queda registrado', () => {
  // `files.move` del doble devuelve false si el origen no está. Con el destino
  // ya poblado, lo que se comprueba es lo que de verdad importa: un guardado
  // fallido no se lleva por delante lo que ya había grabado el owner.
  const previo = `${JSON.stringify({ 'bolsa-de-loot': fixtures.entradaGrabada() }, null, 2)}\n`;

  conMocks({ files: { 'data/targets.json': previo } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const moveReal = files.move;
    files.move = function () { return false; };

    let resultado;
    try {
      resultado = store.saveDevice(RUTA, { 'cofre': fixtures.entradaGrabada({ name: 'Cofre' }) });
    } finally {
      files.move = moveReal;
    }

    assert.equal(resultado, false, 'un guardado que no se publica no puede decir que sí');
    assert.equal(spies.files.contenido(RUTA), previo, 'el destino sigue como estaba');
    assert.equal(spies.logs.length, 1, 'un guardado perdido tiene que dejar rastro');
    assert.equal(spies.files.removes.length, 1, 'el temporal no se queda por ahí');
  });
});

// --- saveTemplate: el recorte se recicla; el frame, JAMÁS -------------------

// `images.clip` crea una imagen NUEVA. El doble, sin override, devuelve el
// mismo objeto que se le pasa, así que un recorte de verdad hay que pedirlo:
// con el default, «reciclar el recorte» y «reciclar el frame» serían la misma
// llamada y el test no distinguiría el acierto del error que busca.
function conRecorte(frame, recorte, cuerpo) {
  conMocks({
    captureScreen: () => frame,
    clip: () => recorte,
  }, cuerpo);
}

const RECT = [672, 1344, 384, 432];
const RUTA_PNG = 'assets/templates/bolsa-de-loot@1080x2400.png';

test('saveTemplate: recorta el rectángulo EXACTO y lo guarda como png de calidad 100', () => {
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
  const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });

  conRecorte(frame, recorte, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveTemplate(frame, RECT, RUTA_PNG);

    assert.equal(spies.images.clip.length, 1);
    assert.deepEqual(spies.images.clip[0], { img: frame, x: 672, y: 1344, w: 384, h: 432 });
    assert.equal(spies.images.save.length, 1);
    assert.deepEqual(spies.images.save[0], {
      img: recorte, ruta: RUTA_PNG, formato: 'png', calidad: 100,
    });
  });
});

test('saveTemplate: recicla el recorte UNA vez y no toca el frame', () => {
  // La fuga que close-loot-bag dejó documentada: el Image de `captureScreen()`
  // no se recicla nunca, y en Node no se nota porque nada se queda sin memoria.
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
  const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });

  conRecorte(frame, recorte, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveTemplate(frame, RECT, RUTA_PNG);

    assert.equal(recorte.recycleCount, 1, 'el recorte se recicla exactamente una vez');
    assert.equal(frame.recycled, false, 'el frame de captureScreen NO se recicla jamás');
    assert.equal(frame.recycleCount, 0);
  });
});

test('saveTemplate: si `clip` devolviera el propio frame, no se recicla nada', () => {
  // Red de seguridad de la regla anterior: reciclar «el recorte» solo es seguro
  // mientras el recorte sea otra imagen. Es justo lo que hace el doble por
  // defecto, y lo que dejaría el frame reciclado a mitad de grabación.
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });

  conMocks({ clip: (img) => img }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveTemplate(frame, RECT, RUTA_PNG);

    assert.equal(frame.recycled, false);
    assert.equal(frame.recycleCount, 0);
  });
});

test('saveTemplate: el recorte se recicla aunque `images.save` lance', () => {
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
  const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });

  conMocks({
    clip: () => recorte,
    save: () => { throw new Error('sin espacio en disco'); },
  }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.throws(() => store.saveTemplate(frame, RECT, RUTA_PNG), /sin espacio/);
    assert.equal(recorte.recycleCount, 1, 'el recorte no se queda colgado');
    assert.equal(frame.recycled, false);
  });
});

test('saveTemplate: tras guardar, el fichero EXISTE para el resto del sistema', () => {
  // `images.save` alimenta el mismo FS en memoria que `files`: es lo que hace
  // afirmable que el self-test posterior tiene una plantilla que leer.
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
  const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });

  conRecorte(frame, recorte, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.equal(files.exists(RUTA_PNG), false);
    store.saveTemplate(frame, RECT, RUTA_PNG);

    assert.equal(files.exists(RUTA_PNG), true);
    assert.equal(spies.logs.length, 1, 'guardar una plantilla deja rastro');
  });
});

test('saveTemplate: un rectángulo con decimales se redondea a píxeles enteros', () => {
  // El rectángulo llega de un arrastre sobre el picker; `images.clip` trabaja
  // en píxeles y un decimal se traduciría en un recorte desplazado.
  const frame = mocks.crearImagen({ width: 1080, height: 2400, nombre: 'frame' });
  const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });

  conRecorte(frame, recorte, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    store.saveTemplate(frame, [671.6, 1343.4, 384.2, 431.5], RUTA_PNG);

    assert.deepEqual(spies.images.clip[0], { img: frame, x: 672, y: 1343, w: 384, h: 432 });
  });
});

// --- loadFlows: los flujos de data/flows/ ----------------------------------

const DIR_FLUJOS = 'data/flows';
const FLUJO_MINIMO = { id: 'uno', title: 'Uno', start: 'a', nodes: {}, limits: {} };

test('loadFlows: devuelve los .json por orden de nombre, con su ruta, e ignora lo demás', () => {
  conMocks({
    files: {
      'data/flows/b.json': JSON.stringify(Object.assign({}, FLUJO_MINIMO, { id: 'b' })),
      'data/flows/a.json': JSON.stringify(Object.assign({}, FLUJO_MINIMO, { id: 'a' })),
      'data/flows/notas.txt': 'no soy un flujo',
      'data/otro/c.json': JSON.stringify(FLUJO_MINIMO),
    },
  }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    const flujos = store.loadFlows(DIR_FLUJOS);

    assert.deepEqual(flujos.map((f) => f.file), ['data/flows/a.json', 'data/flows/b.json']);
    assert.deepEqual(flujos.map((f) => f.flow.id), ['a', 'b']);
  });
});

test('loadFlows: un directorio sin flujos, o ausente, es una lista vacía', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadFlows(DIR_FLUJOS), []);
  });
});

test('loadFlows: un JSON roto sale como error con su ruta y NO tumba a los demás', () => {
  conMocks({
    files: {
      'data/flows/roto.json': '{ no es json',
      'data/flows/bueno.json': JSON.stringify(FLUJO_MINIMO),
      'data/flows/lista.json': '[1, 2]',
      'data/flows/nulo.json': 'null',
    },
  }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    const flujos = store.loadFlows(DIR_FLUJOS);

    const porRuta = {};
    flujos.forEach((f) => { porRuta[f.file] = f; });
    assert.ok(porRuta['data/flows/bueno.json'].flow, 'el bueno se carga');
    ['roto', 'lista', 'nulo'].forEach((nombre) => {
      assert.equal(typeof porRuta[`data/flows/${nombre}.json`].error, 'string', `${nombre}: sale como error`);
      assert.equal(porRuta[`data/flows/${nombre}.json`].flow, undefined);
    });
    assert.ok(spies.logs.some((l) => /roto\.json/.test(l)), 'y el log dice cuál');
  });
});

test('loadFlows: si listar el directorio lanza, no lanza: lista vacía y una línea de log', () => {
  conMocks({}, (spies) => {
    files.listDir = function () { throw new Error('sin permiso'); };
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadFlows(DIR_FLUJOS), []);
    assert.ok(spies.logs.some((l) => /no se pudo listar/.test(l)));
  });
});

test('loadFlows: recorre el resultado por índice, como un array de Java sin map', () => {
  conMocks({ files: { 'data/flows/a.json': JSON.stringify(FLUJO_MINIMO) } }, (spies) => {
    const listadoReal = files.listDir;
    // Un array de Java en Rhino tiene `length` e índices, pero no `map`.
    files.listDir = function (ruta, filtro) {
      const reales = listadoReal(ruta, filtro);
      const falso = { length: reales.length };
      reales.forEach((nombre, i) => { falso[i] = nombre; });
      return falso;
    };
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.deepEqual(store.loadFlows(DIR_FLUJOS).map((f) => f.file), ['data/flows/a.json']);
  });
});

// --- rutas: data/routes/ (PR-4a) ------------------------------------------

const DIR_RUTAS = 'data/routes';
const RUTA_MINIMA = { id: 'uno', title: 'Uno', steps: [{ dir: { dx: 0, dy: -1 }, ms: 600 }] };

test('loadRoutes: devuelve los .json de data/routes por orden, con su ruta, y no mezcla flujos', () => {
  conMocks({
    files: {
      'data/routes/b.json': JSON.stringify(Object.assign({}, RUTA_MINIMA, { id: 'b' })),
      'data/routes/a.json': JSON.stringify(Object.assign({}, RUTA_MINIMA, { id: 'a' })),
      'data/routes/notas.txt': 'no soy una ruta',
      'data/flows/f.json': JSON.stringify(FLUJO_MINIMO),
    },
  }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    const rutas = store.loadRoutes(DIR_RUTAS);

    assert.deepEqual(rutas.map((r) => r.file), ['data/routes/a.json', 'data/routes/b.json']);
    assert.deepEqual(rutas.map((r) => r.route.id), ['a', 'b']);
  });
});

test('loadRoutes: ausente es lista vacía, y un JSON roto sale como error sin tumbar a los demás', () => {
  conMocks({ files: { 'data/routes/roto.json': '{ no', 'data/routes/bien.json': JSON.stringify(RUTA_MINIMA) } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const rutas = store.loadRoutes(DIR_RUTAS);
    const porRuta = {};
    rutas.forEach((r) => { porRuta[r.file] = r; });
    assert.ok(porRuta['data/routes/bien.json'].route);
    assert.equal(typeof porRuta['data/routes/roto.json'].error, 'string');
    assert.ok(spies.logs.some((l) => /ruta data\/routes\/roto\.json ilegible/.test(l)), 'el log habla de rutas, no de flujos');
    assert.deepEqual(store.loadRoutes('data/nada'), []);
  });
});

test('saveRoute: escribe <dir>/<id>.json legible, con destino absoluto, y crea la carpeta', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.equal(store.saveRoute(DIR_RUTAS, RUTA_MINIMA), true);

    assert.deepEqual(spies.files.ensureDirs, ['data/routes/uno.json.tmp'], 'asegura la carpeta antes de escribir');
    const guardado = spies.files.contenido('data/routes/uno.json');
    assert.deepEqual(JSON.parse(guardado), RUTA_MINIMA);
    assert.match(guardado, /^\{\n {2}"id": "uno"/, 'indentado a dos espacios, para que el diff en git se lea');
    assert.ok(guardado.endsWith('}\n'));
    assert.equal(spies.files.contenido('data/routes/uno.json.tmp'), undefined, 'no deja el temporal');
    assert.equal(spies.files.moves[0].destino.charAt(0), '/', 'files.move no resuelve su destino');
    // Lo que se escribe se vuelve a leer tal cual.
    assert.deepEqual(store.loadRoutes(DIR_RUTAS).map((r) => r.route), [RUTA_MINIMA]);
  });
});

test('saveRoute: si el move falla devuelve false, limpia el temporal y no toca la ruta anterior', () => {
  conMocks({ files: { 'data/routes/uno.json': '{"anterior":true}' } }, (spies) => {
    files.move = function () { return false; };
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.equal(store.saveRoute(DIR_RUTAS, RUTA_MINIMA), false);

    assert.equal(spies.files.contenido('data/routes/uno.json'), '{"anterior":true}');
    assert.equal(spies.files.contenido('data/routes/uno.json.tmp'), undefined);
    assert.ok(spies.logs.some((l) => /no se pudo mover/.test(l)));
  });
});

// --- sitios y referencia del minimapa (PR-4b-1) -----------------------------

const DIR_SITIOS = 'data/places';
const REFERENCIA = 'data/places/referencia.png';
const SITIO_MINIMO = { id: 'fundicion', title: 'Fundición', x: -23, y: 4.5 };

test('loadPlaces: devuelve los .json de data/places con su sitio y no confunde la referencia PNG', () => {
  conMocks({ files: {
    'data/places/fundicion.json': JSON.stringify(SITIO_MINIMO),
    'data/places/referencia.png': '<png 277x273>',
    'data/places/roto.json': '{ no es json',
  } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const sitios = store.loadPlaces(DIR_SITIOS);

    assert.deepEqual(sitios.map((s) => s.file), ['data/places/fundicion.json', 'data/places/roto.json']);
    assert.deepEqual(sitios[0].place, SITIO_MINIMO);
    assert.equal(typeof sitios[1].error, 'string');
    assert.ok(spies.logs.some((l) => /sitio data\/places\/roto\.json ilegible/.test(l)), 'el log habla de sitios');
    assert.deepEqual(store.loadPlaces('data/nada'), []);
  });
});

test('savePlace: escribe <dir>/<id>.json legible, con destino absoluto, y crea la carpeta', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.equal(store.savePlace(DIR_SITIOS, SITIO_MINIMO), true);

    assert.deepEqual(spies.files.ensureDirs, ['data/places/fundicion.json.tmp']);
    const guardado = spies.files.contenido('data/places/fundicion.json');
    assert.deepEqual(JSON.parse(guardado), SITIO_MINIMO);
    assert.match(guardado, /^\{\n {2}"id": "fundicion"/);
    assert.equal(spies.files.contenido('data/places/fundicion.json.tmp'), undefined, 'no deja el temporal');
    assert.equal(spies.files.moves[0].destino.charAt(0), '/', 'files.move no resuelve su destino');
    assert.deepEqual(store.loadPlaces(DIR_SITIOS).map((s) => s.place), [SITIO_MINIMO]);
    assert.ok(spies.logs.some((l) => /sitio guardado data\/places\/fundicion\.json \(-23, 4\.5\)/.test(l)));
  });
});

test('savePlace: si el move falla devuelve false, limpia el temporal y no toca el sitio anterior', () => {
  conMocks({ files: { 'data/places/fundicion.json': '{"anterior":true}' } }, (spies) => {
    files.move = function () { return false; };
    const store = cargarStoreFs().createStoreFs({ log: spies.log });

    assert.equal(store.savePlace(DIR_SITIOS, SITIO_MINIMO), false);

    assert.equal(spies.files.contenido('data/places/fundicion.json'), '{"anterior":true}');
    assert.equal(spies.files.contenido('data/places/fundicion.json.tmp'), undefined);
    assert.ok(spies.logs.some((l) => /no se pudo mover .* el sitio no se ha guardado/.test(l)));
  });
});

test('saveReference: PNG a calidad 100 en un temporal y movido con destino absoluto', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const imagen = { width: 277, height: 273, recycle: function () { throw new Error('no se recicla aquí'); } };

    assert.equal(store.saveReference(REFERENCIA, imagen), true);

    assert.equal(spies.images.save.length, 1);
    assert.equal(spies.images.save[0].img, imagen);
    assert.equal(spies.images.save[0].formato, 'png');
    assert.equal(spies.images.save[0].calidad, 100, 'a menos de 100 el móvil pide un plugin que no tiene');
    assert.equal(spies.images.save[0].ruta, 'data/places/referencia.png.tmp');
    assert.deepEqual(spies.files.ensureDirs, ['data/places/referencia.png.tmp']);
    assert.equal(spies.files.moves[0].destino.charAt(0), '/');
    assert.notEqual(spies.files.contenido(REFERENCIA), undefined, 'la referencia queda en su sitio');
    assert.equal(spies.files.contenido('data/places/referencia.png.tmp'), undefined);
  });
});

test('saveReference: si images.save lanza o el move falla, false, sin temporal y sin tocar la anterior', () => {
  conMocks({ files: { 'data/places/referencia.png': '<anterior>' }, save: () => { throw new Error('sin plugin'); } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    assert.equal(store.saveReference(REFERENCIA, { width: 1, height: 1 }), false);
    assert.equal(spies.files.contenido(REFERENCIA), '<anterior>');
    assert.equal(spies.files.contenido('data/places/referencia.png.tmp'), undefined);
    assert.ok(spies.logs.some((l) => /no se pudo guardar la referencia/.test(l)));
  });
  conMocks({ files: { 'data/places/referencia.png': '<anterior>' } }, (spies) => {
    files.move = function () { return false; };
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    assert.equal(store.saveReference(REFERENCIA, { width: 1, height: 1 }), false);
    assert.equal(spies.files.contenido(REFERENCIA), '<anterior>');
    assert.equal(spies.files.contenido('data/places/referencia.png.tmp'), undefined);
  });
});

test('readReference: ausente no lee nada; presente da la imagen; presente e ilegible NO es ausente', () => {
  conMocks({}, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    assert.deepEqual(store.readReference(REFERENCIA), { exists: false, image: null });
    assert.deepEqual(spies.images.read, [], 'ni un images.read sobre un fichero que no está');
  });
  conMocks({ files: { 'data/places/referencia.png': '<png>' } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    const r = store.readReference(REFERENCIA);
    assert.equal(r.exists, true);
    assert.ok(r.image && r.image.width === 40);
    assert.deepEqual(spies.images.read, [REFERENCIA]);
  });
  conMocks({ files: { 'data/places/referencia.png': '<png roto>' }, read: () => null }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    assert.deepEqual(store.readReference(REFERENCIA), { exists: true, image: null });
  });
  conMocks({ files: { 'data/places/referencia.png': '<png roto>' }, read: () => { throw new Error('boom'); } }, (spies) => {
    const store = cargarStoreFs().createStoreFs({ log: spies.log });
    assert.deepEqual(store.readReference(REFERENCIA), { exists: true, image: null });
    assert.ok(spies.logs.some((l) => /no se pudo leer la referencia/.test(l)));
  });
});
