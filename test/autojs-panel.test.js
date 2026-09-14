'use strict';

// `src/autojs/panel.js` toca globals de AutoJS6 (`floaty`, `ui`): en Node solo
// se ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// El doble no modela vistas hijas de una ventana `floaty`: `on`/`emitir` son un
// registro de handlers por nombre sobre la ventana («el adaptador registra, el
// test dispara»). El panel registra un handler por conmutador con el nombre
// `toggle:<id>:<fila>`, y eso es lo que estos tests disparan.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');
const fixtures = require('./fixtures.js');

const RUTA_PANEL = path.join(__dirname, '..', 'src', 'autojs', 'panel.js');

function cargarPanel() {
  delete require.cache[require.resolve(RUTA_PANEL)];
  return require(RUTA_PANEL);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

function clave(id, fila) {
  return `toggle:${id}:${fila}`;
}

// Las filas que recibe el panel ya vienen resueltas por quien tiene el store:
// `{id, name, actionName, mode}`. Se congelan porque el panel no puede
// calcular el modo nuevo ni tocar la entrada — si lo intentara, en modo
// estricto lanzaría aquí mismo.
function filasDe(entradas) {
  return fixtures.congelarProfundo(entradas);
}

const UNA = [{
  id: 'bolsa-de-loot',
  name: 'Bolsa de loot',
  actionName: 'Abrir bolsa automáticamente',
  mode: 'detect',
}];

// --- show: dos filas por automatización ------------------------------------

test('show: una ventana floaty con DOS conmutadores por automatización', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe([
      { id: 'bolsa-de-loot', name: 'Bolsa de loot', actionName: 'Abrir bolsa', mode: 'detect' },
      { id: 'cofre', name: 'Cofre', actionName: 'Abrir cofre', mode: 'off' },
    ]));

    assert.equal(spies.floaty.windows.length, 1, 'una sola ventana');
    // Los conmutadores son VISTAS del layout, no handlers planos de la ventana:
    // en el dispositivo la ventana no tiene `on` (comprobado el 2026-09-14).
    const conHandler = Object.keys(spies.floaty.windows[0].vistas)
      .filter((id) => Object.keys(spies.floaty.windows[0].vistas[id].handlers).length > 0);
    assert.ok(conHandler.indexOf('cerrar-panel') !== -1, 'el ✕ del panel también escucha');
    const conConmutador = conHandler.filter((id) => id !== 'cerrar-panel');
    assert.deepEqual(conConmutador.sort(), [
      clave('bolsa-de-loot', 'action'),
      clave('bolsa-de-loot', 'detector'),
      clave('cofre', 'action'),
      clave('cofre', 'detector'),
    ]);
  });
});

test('show: la fila 1 es «Detectar <name>» y la fila 2 el actionName', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe(UNA));

    const layout = spies.floaty.windows[0].layout;
    assert.ok(layout.indexOf('Detectar Bolsa de loot') !== -1, layout);
    assert.ok(layout.indexOf('Abrir bolsa automáticamente') !== -1, layout);
    assert.ok(layout.indexOf('AUTOMATIZACIONES') !== -1, 'el panel se titula como en el spec');
  });
});

test('show: sin automatizaciones sigue habiendo panel, y ningún conmutador', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show([]);

    assert.equal(spies.floaty.windows.length, 1);
    assert.deepEqual(Object.keys(spies.floaty.windows[0].handlers), []);
  });
});

// --- show: el modo se ve, fila a fila --------------------------------------

test('show: `detect` enciende el detector y deja la acción apagada', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe(UNA));

    const layout = spies.floaty.windows[0].layout;
    assert.ok(layout.indexOf('🟢 Detectar Bolsa de loot') !== -1, layout);
    assert.ok(layout.indexOf('🔴 Abrir bolsa automáticamente') !== -1, layout);
    assert.equal((layout.match(/ACTIVADO/g) || []).length, 2, 'ACTIVADO y DESACTIVADO, uno de cada');
    assert.ok(layout.indexOf('DESACTIVADO') !== -1);
  });
});

test('show: `off` apaga las dos filas y `act` enciende las dos', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe([
      { id: 'apagada', name: 'Apagada', actionName: 'Pulsar apagada', mode: 'off' },
    ]));
    const apagada = spies.floaty.windows[0].layout;
    assert.equal((apagada.match(/🔴/g) || []).length, 2, 'las dos filas en rojo');
    assert.equal((apagada.match(/🟢/g) || []).length, 0);

    panel.show(filasDe([
      { id: 'encendida', name: 'Encendida', actionName: 'Pulsar encendida', mode: 'act' },
    ]));
    const encendida = spies.floaty.windows[1].layout;
    assert.equal((encendida.match(/🟢/g) || []).length, 2, 'las dos filas en verde');
    assert.equal((encendida.match(/🔴/g) || []).length, 0);
  });
});

test('show: un `mode` ausente se pinta como `act`, que es lo que resolverá effective', () => {
  // DATA.md §Schema: `mode` ausente ⇒ `act`. Pintarlo como apagado enseñaría al
  // owner un estado que no es el que va a correr.
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe([{ id: 'heredada', name: 'Heredada', actionName: 'Pulsar heredada' }]));

    assert.equal((spies.floaty.windows[0].layout.match(/🟢/g) || []).length, 2);
  });
});

test('show: una fila nunca se queda sin etiqueta aunque falten `name` o `actionName`', () => {
  // Quien llama resuelve `actionName` desde `settings.defaultActionName`
  // (`effective`). Esto es solo la red que evita pintar una fila en blanco: el
  // panel no tiene settings ni puede inventarse el default de nadie.
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe([{ id: 'sin-nombre', mode: 'detect' }]));

    const layout = spies.floaty.windows[0].layout;
    assert.ok(layout.indexOf('Detectar sin-nombre') !== -1, layout);
    assert.ok(layout.indexOf('Pulsar sin-nombre') !== -1, layout);
  });
});

test('show: el texto de una fila no puede romper el layout', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe([{ id: 'rara', name: 'Bolsa "grande" & <rota>', mode: 'off' }]));

    const layout = spies.floaty.windows[0].layout;
    assert.ok(layout.indexOf('<rota>') === -1, 'el marcado del nombre va escapado');
    assert.ok(layout.indexOf('&lt;rota&gt;') !== -1, layout);
    assert.ok(layout.indexOf('&quot;grande&quot;') !== -1, layout);
  });
});

// --- conmutar: la fila CRUDA, y nada más -----------------------------------

test('conmutar emite onModeChange(id, fila) con la fila cruda', () => {
  conMocks({}, (spies) => {
    const emitidos = [];
    const panel = cargarPanel().createPanel({
      onModeChange: (id, fila) => { emitidos.push({ id: id, fila: fila }); },
    });

    panel.show(filasDe(UNA));
    const ventana = spies.floaty.windows[0];
    ventana[clave('bolsa-de-loot', 'detector')].emitir('click');
    ventana[clave('bolsa-de-loot', 'action')].emitir('click');

    assert.deepEqual(emitidos, [
      { id: 'bolsa-de-loot', fila: 'detector' },
      { id: 'bolsa-de-loot', fila: 'action' },
    ]);
  });
});

test('conmutar NO calcula el modo nuevo ni persiste', () => {
  // El panel no puede: `toggleMode` vive en `src/core/target-store.js` y
  // `src/autojs/` no requiere `src/core/` (CLAUDE.md §Convenciones). Aplicarlo
  // y guardar es de `overlay.js`, que es quien tiene el store.
  conMocks({}, (spies) => {
    const recibidos = [];
    const panel = cargarPanel().createPanel({
      onModeChange: (id, fila) => { recibidos.push([id, fila]); },
    });
    const filas = filasDe(UNA);

    panel.show(filas);
    spies.floaty.windows[0][clave('bolsa-de-loot', 'detector')].emitir('click');

    assert.equal(recibidos.length, 1, 'el aviso sale');
    assert.deepEqual(spies.files.writes, [], 'pero el panel no escribe nada');
    assert.equal(filas[0].mode, 'detect', 'ni toca el modo que le dieron');
  });
});

test('conmutar una fila no avisa por las demás', () => {
  conMocks({}, (spies) => {
    const emitidos = [];
    const panel = cargarPanel().createPanel({
      onModeChange: (id, fila) => { emitidos.push(`${id}:${fila}`); },
    });

    panel.show(filasDe([
      { id: 'bolsa-de-loot', name: 'Bolsa de loot', actionName: 'Abrir bolsa', mode: 'detect' },
      { id: 'cofre', name: 'Cofre', actionName: 'Abrir cofre', mode: 'act' },
    ]));
    spies.floaty.windows[0][clave('cofre', 'action')].emitir('click');

    assert.deepEqual(emitidos, ['cofre:action']);
  });
});

// --- ciclo de vida de la ventana -------------------------------------------

test('hide cierra la ventana, y llamarlo dos veces no lanza', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe(UNA));
    panel.hide();

    assert.equal(spies.floaty.windows[0].cerrada, true);
    assert.doesNotThrow(() => panel.hide());
    assert.equal(
      spies.floaty.windows[0].llamadas.filter((l) => l.metodo === 'close').length, 1,
      'y no cierra dos veces la misma ventana',
    );
  });
});

test('hide sin haber mostrado nada no lanza ni toca la interfaz', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    assert.doesNotThrow(() => panel.hide());
    assert.equal(spies.floaty.windows.length, 0);
    assert.equal(spies.uiRun, 0);
  });
});

test('show dos veces cierra la anterior: el panel no se apila', () => {
  // Refrescar el panel tras conmutar es un `show` nuevo. Sin cerrar la de
  // antes, cada conmutación dejaría una ventana flotando sobre el juego.
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe(UNA));
    panel.show(filasDe([{ id: 'cofre', name: 'Cofre', actionName: 'Abrir cofre', mode: 'act' }]));

    assert.equal(spies.floaty.windows.length, 2);
    assert.equal(spies.floaty.windows[0].cerrada, true, 'la primera se cierra');
    assert.equal(spies.floaty.windows[1].cerrada, false, 'la segunda queda abierta');
  });
});

test('conmutar en una ventana ya oculta no avisa a nadie', () => {
  conMocks({}, (spies) => {
    const emitidos = [];
    const panel = cargarPanel().createPanel({
      onModeChange: (id, fila) => { emitidos.push(`${id}:${fila}`); },
    });

    panel.show(filasDe(UNA));
    const vieja = spies.floaty.windows[0];
    panel.hide();
    vieja[clave('bolsa-de-loot', 'detector')].emitir('click');

    assert.deepEqual(emitidos, []);
  });
});

test('las vistas se crean y se cierran dentro de ui.run', () => {
  // Contrato de los adaptadores que tocan vistas: toda mutación va en `ui.run`.
  // Fuera del hilo UI, en el móvil, la ventana no se crea (y aquí no se vería).
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });

    panel.show(filasDe(UNA));
    assert.equal(spies.uiRun, 1);

    panel.hide();
    assert.equal(spies.uiRun, 2);

    const tipos = spies.eventos.map((evento) => evento.tipo);
    assert.deepEqual(tipos, ['ui.run', 'floaty.window', 'ui.run']);
  });
});

// --- métrica: conmutar deja el `mode` nuevo y NADA más ---------------------
//
// Es la condición que el spec §Success metric le pide a este fichero. El
// montaje es el que tendrá `overlay.js`: el panel avisa, quien tiene el store
// aplica `toggleMode` y guarda con `store-fs`.
//
// `toggleMode` vive en `src/core/target-store.js` (Job 1) y su tabla la fija el
// plan §Contratos entre streams. El panel no puede requerirlo —`src/autojs/` no
// requiere `src/core/`— pero este fichero corre en Node y sí: se usa el DE
// VERDAD, que es lo que el Job 6 tenía que cablear. Con la copia que había
// aquí, la métrica habría seguido en verde contra una tabla que ya no fuera la
// del módulo que corre en el móvil.

const RUTA_STORE = 'data/targets.json';

const { toggleMode } = require('../src/core/target-store');

const RUTA_STORE_FS = path.join(__dirname, '..', 'src', 'autojs', 'store-fs.js');

function cargarStoreFs() {
  delete require.cache[require.resolve(RUTA_STORE_FS)];
  return require(RUTA_STORE_FS);
}

// El montaje completo, tal y como lo hará `overlay.js`: devuelve el panel ya
// mostrado y una forma de leer lo que quedó persistido.
function conPanelSobreStore(spies, targetsIniciales) {
  const store = cargarStoreFs().createStoreFs({ log: spies.log });
  const targets = store.loadDevice(RUTA_STORE);

  const panel = cargarPanel().createPanel({
    onModeChange: (id, fila) => {
      targets[id].mode = toggleMode(targets[id].mode, fila);
      store.saveDevice(RUTA_STORE, targets);
    },
  });

  panel.show(Object.keys(targets).map((id) => ({
    id: id,
    name: targets[id].name,
    actionName: targets[id].actionName,
    mode: targets[id].mode,
  })));

  return {
    panel: panel,
    conmutar: (id, fila) => { spies.floaty.windows[spies.floaty.windows.length - 1][clave(id, fila)].emitir('click'); },
    persistido: () => JSON.parse(spies.files.contenido(RUTA_STORE)),
  };
}

// Dos entradas: la que se conmuta y la testigo, que no se puede mover.
function storeSembrado() {
  return {
    'bolsa-de-loot': fixtures.entradaGrabada(),
    'cofre': fixtures.entradaGrabada({
      name: 'Cofre',
      template: 'assets/templates/cofre@1080x2400.png',
      mode: 'act',
      tapAt: { x: 864, y: 1560 },
      task: { targetId: 'cofre', verify: 'none' },
    }),
  };
}

function sembrado() {
  return { 'data/targets.json': `${JSON.stringify(storeSembrado(), null, 2)}\n` };
}

test('métrica: conmutar una fila deja el `mode` nuevo sin tocar ningún otro campo', () => {
  conMocks({ files: sembrado() }, (spies) => {
    const inicial = storeSembrado();
    const montaje = conPanelSobreStore(spies, inicial);

    // La acción de una entrada en `detect`: detect → act.
    montaje.conmutar('bolsa-de-loot', 'action');

    const persistido = montaje.persistido();
    assert.equal(persistido['bolsa-de-loot'].mode, 'act', 'el modo nuevo');

    // Todo lo demás de ESA entrada, campo a campo.
    const antes = Object.assign({}, inicial['bolsa-de-loot']);
    const despues = Object.assign({}, persistido['bolsa-de-loot']);
    delete antes.mode;
    delete despues.mode;
    assert.deepEqual(despues, antes, 'ningún otro campo de la entrada se mueve');

    // Y la entrada testigo, entera.
    assert.deepEqual(persistido['cofre'], inicial['cofre'], 'las demás entradas no se tocan');
    assert.deepEqual(Object.keys(persistido).sort(), ['bolsa-de-loot', 'cofre']);
  });
});

test('métrica: conmutar dos veces vuelve al modo de partida, y sigue sin tocar nada más', () => {
  // El doble: `detect` → (acción) `act` → (detector) `off`. Es donde se vería
  // un campo arrastrado por el camino, que una sola conmutación puede esconder.
  conMocks({ files: sembrado() }, (spies) => {
    const inicial = storeSembrado();
    const montaje = conPanelSobreStore(spies, inicial);

    montaje.conmutar('bolsa-de-loot', 'action');
    montaje.conmutar('bolsa-de-loot', 'detector');

    const persistido = montaje.persistido();
    assert.equal(persistido['bolsa-de-loot'].mode, 'off', 'apagar el detector apaga la acción');
    assert.equal(spies.files.writes.length, 2, 'cada conmutación se persiste al instante');

    const antes = Object.assign({}, inicial['bolsa-de-loot'], { mode: 'off' });
    assert.deepEqual(persistido['bolsa-de-loot'], antes);
    assert.deepEqual(persistido['cofre'], inicial['cofre']);
  });
});

test('métrica: lo persistido sobrevive a un reinicio — se relee con loadDevice', () => {
  // «Persistido al instante y superviviente a reinicios» (spec §R): releer con
  // un store-fs nuevo es lo más parecido a arrancar otra vez la app.
  conMocks({ files: sembrado() }, (spies) => {
    const inicial = storeSembrado();
    const montaje = conPanelSobreStore(spies, inicial);

    montaje.conmutar('cofre', 'detector');

    const relanzado = cargarStoreFs().createStoreFs({ log: spies.log });
    const releido = relanzado.loadDevice(RUTA_STORE);
    assert.equal(releido['cofre'].mode, 'off');
    assert.deepEqual(releido['bolsa-de-loot'], inicial['bolsa-de-loot']);
  });
});

test('métrica: el store conmutado se guarda con el formato que hace legible el diff', () => {
  conMocks({ files: sembrado() }, (spies) => {
    const montaje = conPanelSobreStore(spies, storeSembrado());

    montaje.conmutar('bolsa-de-loot', 'detector');

    const texto = spies.files.contenido(RUTA_STORE);
    assert.ok(texto.endsWith('}\n'), 'termina en salto de línea');
    assert.ok(texto.indexOf('\n    "mode": "off"') !== -1, 'indentado a dos espacios');
  });
});

// --- ergonomía: mover, cerrar y no saltar ----------------------------------
//
// El panel se dibuja ENCIMA de la burbuja y se reconstruye entero en cada
// conmutación. Las tres cosas de aquí son lo que hace que eso no sea inusable,
// y las tres salieron de mirarlo en el dispositivo (Job 7, #34).

test('show: la ventana nace movible y redimensionable', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });
    panel.show(filasDe(UNA));

    assert.equal(spies.floaty.windows[0].ajustable, true,
      'sin el modo de ajuste el panel no se puede apartar de donde nace');
  });
});

test('show: nace por debajo de la burbuja, no encima', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });
    panel.show(filasDe(UNA));

    // La burbuja vive en y=300 (`overlay.crearBurbuja`).
    assert.ok(spies.floaty.windows[0].posicion.y > 300,
      'naciendo encima de la burbuja tapa sus controles');
  });
});

test('show: reconstruir NO devuelve el panel a su sitio inicial', () => {
  conMocks({}, (spies) => {
    const panel = cargarPanel().createPanel({ onModeChange: () => {} });
    panel.show(filasDe(UNA));

    // El owner lo aparta.
    spies.floaty.windows[0].setPosition(120, 900);
    // Y toca un conmutador, que reconstruye el panel entero.
    panel.show(filasDe(UNA));

    assert.deepEqual(spies.floaty.windows[1].posicion, { x: 120, y: 900 },
      'sin recordar la posición, el panel salta cada vez que tocas un conmutador');
  });
});

test('el ✕ cierra el panel y AVISA de que se ha cerrado', () => {
  conMocks({}, (spies) => {
    let cerrados = 0;
    const panel = cargarPanel().createPanel({
      onModeChange: () => {},
      onClose: () => { cerrados += 1; },
    });
    panel.show(filasDe(UNA));

    spies.floaty.windows[0]['cerrar-panel'].emitir('click');

    assert.equal(spies.floaty.windows[0].cerrada, true, 'la ventana se cierra');
    assert.equal(cerrados, 1,
      'sin el aviso, quien lleva la cuenta de si está visible se desincroniza y el ☰ deja de abrirlo');
  });
});

test('el ✕ de una ventana YA sustituida no cierra la que está viva', () => {
  conMocks({}, (spies) => {
    let cerrados = 0;
    const panel = cargarPanel().createPanel({
      onModeChange: () => {},
      onClose: () => { cerrados += 1; },
    });
    panel.show(filasDe(UNA));
    const vieja = spies.floaty.windows[0];
    panel.show(filasDe(UNA));

    vieja['cerrar-panel'].emitir('click');

    assert.equal(cerrados, 0, 'una ventana vieja no habla en nombre del panel');
    assert.equal(spies.floaty.windows[1].cerrada, false, 'la viva sigue abierta');
  });
});
