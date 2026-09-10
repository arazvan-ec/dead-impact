'use strict';

// Los mocks de globals tienen suite propia porque son infraestructura de la
// que cuelgan dos streams enteros (los adaptadores de `src/autojs/`), y un
// fichero de stubs vacíos «pasa» cualquier comprobación que solo pida que sea
// requerible. Aquí se comprueba que el doble se COMPORTA: que el FS en memoria
// recuerda lo escrito, que un handler disparado llega, y que el permiso de
// overlay se puede denegar.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');

const mocks = require('./mocks/autojs-globals');

// Cada caso instala lo suyo y desinstala pase lo que pase: `install` lanza si
// se le llama dos veces seguidas, y esa es justo la red que lo detecta.
function con(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

// --- 0.4a: FS en memoria --------------------------------------------------

test('files: write → exists → read → move → read devuelve lo escrito', () => {
  con({}, () => {
    const origen = 'data/targets.json';
    const destino = 'data/targets.json.tmp';
    const contenido = '{"bolsa-de-loot":{"mode":"detect"}}';

    assert.equal(files.exists(origen), false, 'no debe existir antes de escribirlo');
    files.write(origen, contenido);
    assert.equal(files.exists(origen), true, 'exists debe verlo tras el write');
    assert.equal(files.read(origen), contenido, 'read debe devolver lo escrito');

    assert.equal(files.move(origen, destino), true, 'move devuelve true al mover');
    assert.equal(files.exists(origen), false, 'el origen deja de existir tras el move');
    assert.equal(files.exists(destino), true, 'el destino existe tras el move');
    assert.equal(files.read(destino), contenido, 'el contenido sobrevive al move');
  });
});

test('files: `read` de un fichero que no existe LANZA', () => {
  // Es lo que obliga a `store-fs.loadDevice` a preguntar por `exists` (o a
  // capturar) en vez de confiar en un `undefined` silencioso. Un mock que
  // devolviera '' aquí dejaría pasar un bug que en el móvil sí revienta.
  con({}, () => {
    assert.throws(() => files.read('data/no-existe.json'), /no-existe/);
  });
});

test('files: `remove` borra y `exists` deja de verlo', () => {
  con({}, () => {
    files.write('a.txt', 'x');
    assert.equal(files.remove('a.txt'), true);
    assert.equal(files.exists('a.txt'), false);
    assert.equal(files.remove('a.txt'), false, 'borrar lo que no está devuelve false');
  });
});

test('files: `write` sustituye el contenido entero, no concatena', () => {
  con({}, () => {
    files.write('a.txt', 'primero');
    files.write('a.txt', 'segundo');
    assert.equal(files.read('a.txt'), 'segundo');
  });
});

test('files: una ruta relativa y la misma bajo `cwd()` son EL MISMO fichero', () => {
  // `store-fs` recibe la ruta de `settings.deviceStorePath` (relativa) pero el
  // móvil trabaja desde `files.cwd()`. Si el doble las tratara como dos
  // ficheros, un test podría pasar con el fichero equivocado.
  con({ cwd: '/sdcard/dead-impact' }, () => {
    assert.equal(files.cwd(), '/sdcard/dead-impact');
    files.write('data/targets.json', '{}');
    assert.equal(files.exists('/sdcard/dead-impact/data/targets.json'), true);
    assert.equal(files.read('/sdcard/dead-impact/data/targets.json'), '{}');
  });
});

test('files: el estado inicial se puede sembrar, y los writes quedan espiados', () => {
  con({ files: { 'data/targets.json': '{"ya":{"mode":"act"}}' } }, (spies) => {
    assert.equal(files.read('data/targets.json'), '{"ya":{"mode":"act"}}');
    files.write('otro.txt', 'hola');
    assert.deepEqual(spies.files.writes.map((w) => w.ruta), ['otro.txt']);
    assert.equal(spies.files.writes[0].contenido, 'hola');
  });
});

// --- 0.4a: diálogos -------------------------------------------------------

test('dialogs: `confirm` y `rawInput` se guionizan y quedan espiados', () => {
  con({ confirm: [true, false], rawInput: ['Bolsa de loot', null] }, (spies) => {
    assert.equal(dialogs.confirm('¿Ya existe, sobrescribir?'), true);
    assert.equal(dialogs.confirm('¿Otra vez?'), false);
    assert.equal(dialogs.rawInput('Nombre', ''), 'Bolsa de loot');
    assert.equal(dialogs.rawInput('Nombre', ''), null, 'null = el usuario canceló');

    assert.deepEqual(spies.dialogs.confirm, ['¿Ya existe, sobrescribir?', '¿Otra vez?']);
    assert.deepEqual(spies.dialogs.rawInput, [
      { texto: 'Nombre', pordefecto: '' },
      { texto: 'Nombre', pordefecto: '' },
    ]);
  });
});

test('dialogs: sin override, `confirm` es false y `rawInput` null', () => {
  // El default no confirma y no escribe nada: un test que quiera el camino
  // feliz tiene que pedirlo, igual que `dryRun: true` en las fixtures.
  con({}, () => {
    assert.equal(dialogs.confirm('¿?'), false);
    assert.equal(dialogs.rawInput('¿?', ''), null);
  });
});

// --- 0.4a: hilos, inline y en orden ---------------------------------------

test('ui.run y threads.start ejecutan INLINE y devuelven lo que devuelve el cuerpo', () => {
  con({}, () => {
    let corrio = 0;
    const valor = ui.run(() => { corrio += 1; return 'listo'; });
    assert.equal(corrio, 1, 'ui.run no aplaza: ejecuta al llamarlo');
    assert.equal(valor, 'listo');

    let enHilo = 0;
    const hilo = threads.start(() => { enHilo += 1; });
    assert.equal(enHilo, 1, 'threads.start no aplaza: ejecuta al llamarlo');
    assert.equal(hilo.isAlive(), false, 'al ejecutarse inline, el hilo ya terminó');
  });
});

test('hilos: se puede afirmar QUÉ fue a cada hilo y en qué ORDEN', () => {
  // La razón de ser del inline. La concurrencia real no se reproduce en Node y
  // se valida en el móvil (Job 7); lo que sí es contrato —y lo que rompe el
  // recorte si se hace mal— es el reparto y el orden.
  con({}, (spies) => {
    ui.run(() => {});
    threads.start(() => { sleep(50); });
    ui.run(() => {});

    assert.deepEqual(
      spies.eventos.map((e) => e.tipo),
      ['ui.run', 'threads.start', 'sleep', 'ui.run'],
      'el log ordenado debe mezclar hilos y bloqueantes en el orden real'
    );
    assert.equal(spies.uiRun, 2);
    assert.equal(spies.threads.length, 1);
  });
});

test('hilos: lo bloqueante que corre dentro de threads.start queda atribuido', () => {
  con({}, (spies) => {
    threads.start(() => {
      images.captureScreen();
      files.write('t.png', 'x');
    });
    assert.equal(spies.threads[0].eventos.map((e) => e.tipo).join(','), 'images.captureScreen,files.write');
  });
});

// --- 0.4a: images.save ----------------------------------------------------

test('images.save: espía la llamada y deja el fichero EXISTIENDO en el FS', () => {
  // Que `save` alimente el mismo FS en memoria es lo que permite al flujo del
  // grabador escribir la plantilla en temporal y moverla luego, como el JSON.
  con({}, (spies) => {
    const recorte = mocks.crearImagen({ width: 384, height: 432, nombre: 'recorte' });
    const ruta = 'assets/templates/bolsa-de-loot@1080x2400.png';

    assert.equal(images.save(recorte, ruta, 'png', 100), true);
    assert.equal(files.exists(ruta), true, 'tras save, el PNG existe para el resto del flujo');
    assert.equal(spies.images.save.length, 1);
    assert.deepEqual(
      { ruta: spies.images.save[0].ruta, formato: spies.images.save[0].formato, calidad: spies.images.save[0].calidad },
      { ruta: ruta, formato: 'png', calidad: 100 }
    );
    assert.equal(spies.images.save[0].img, recorte, 'guarda el recorte, no el frame');
  });
});

// --- install/uninstall ----------------------------------------------------

test('uninstall borra los globals nuevos y no deja rastro', () => {
  const nuevos = ['files', 'dialogs', 'ui', 'threads'];
  nuevos.forEach((clave) => {
    assert.equal(clave in globalThis, false, `'${clave}' no debería existir antes de install`);
  });
  mocks.install({});
  nuevos.forEach((clave) => {
    assert.equal(clave in globalThis, true, `install debe plantar '${clave}'`);
  });
  mocks.uninstall();
  nuevos.forEach((clave) => {
    assert.equal(clave in globalThis, false, `uninstall debe borrar '${clave}'`);
  });
});

test('install dos veces seguidas lanza (falta un uninstall)', () => {
  mocks.install({});
  try {
    assert.throws(() => mocks.install({}), /uninstall/);
  } finally {
    mocks.uninstall();
  }
});
