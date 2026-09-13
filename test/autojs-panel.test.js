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
    assert.deepEqual(Object.keys(spies.floaty.windows[0].handlers).sort(), [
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
    ventana.emitir(clave('bolsa-de-loot', 'detector'));
    ventana.emitir(clave('bolsa-de-loot', 'action'));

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
    spies.floaty.windows[0].emitir(clave('bolsa-de-loot', 'detector'));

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
    spies.floaty.windows[0].emitir(clave('cofre', 'action'));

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
    vieja.emitir(clave('bolsa-de-loot', 'detector'));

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
