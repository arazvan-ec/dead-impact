'use strict';

// `src/autojs/prompts.js` toca globals de AutoJS6 (`dialogs`): en Node solo se
// ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// Corre en Node 22: la norma de `test/rhino-compat.test.js` es para `src/` y
// `main.js`, no para `test/`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const RUTA_PROMPTS = path.join(__dirname, '..', 'src', 'autojs', 'prompts.js');

function cargarPrompts() {
  delete require.cache[require.resolve(RUTA_PROMPTS)];
  return require(RUTA_PROMPTS);
}

function conMocks(overrides, cuerpo) {
  const spies = mocks.install(overrides);
  try {
    cuerpo(spies);
  } finally {
    mocks.uninstall();
  }
}

// --- la forma del módulo ---------------------------------------------------

test('prompts es un objeto plano, sin factory: no hay nada que recordar', () => {
  // La misma norma que ya fija `tapper.js`. Una factory aquí sugeriría un
  // estado que no existe.
  conMocks({}, () => {
    const prompts = cargarPrompts();

    assert.equal(typeof prompts.confirm, 'function');
    assert.equal(typeof prompts.ask, 'function');
    assert.equal(typeof prompts.createPrompts, 'undefined', 'sin factory');
  });
});

// --- confirm ---------------------------------------------------------------

test('confirm: aceptar es true y viaja el texto que se le da', () => {
  conMocks({ confirm: true }, (spies) => {
    const prompts = cargarPrompts();

    assert.equal(prompts.confirm('¿Ya existe en el móvil, sobreescribir?'), true);
    assert.deepEqual(spies.dialogs.confirm, ['¿Ya existe en el móvil, sobreescribir?']);
  });
});

test('confirm: sin confirmar es false — el default del doble, igual que dryRun', () => {
  conMocks({}, (spies) => {
    const prompts = cargarPrompts();

    assert.equal(prompts.confirm('¿Sobreescribir?'), false);
    assert.equal(spies.dialogs.confirm.length, 1);
  });
});

test('confirm: lo que devuelva el diálogo se reduce a un booleano de verdad', () => {
  // Un `undefined` o un `null` de `dialogs.confirm` no pueden colarse como
  // «sí» por ser falsy en un `if` y luego no serlo en otro sitio: el contrato
  // dice boolean, y aquí se cumple.
  const noSies = [undefined, null, 0, ''];

  noSies.forEach((valor) => {
    conMocks({ confirm: () => valor }, () => {
      const prompts = cargarPrompts();
      assert.equal(prompts.confirm('¿Seguro?'), false, `${valor} no es un sí`);
    });
  });

  conMocks({ confirm: () => 'sí' }, () => {
    // Solo un `true` de verdad es un sí: lo irreversible no se dispara con una
    // cadena que resulta ser truthy.
    assert.equal(cargarPrompts().confirm('¿Seguro?'), false);
  });
});

// --- ask -------------------------------------------------------------------

test('ask: devuelve lo que escribe el usuario', () => {
  conMocks({ rawInput: 'Bolsa de loot' }, (spies) => {
    const prompts = cargarPrompts();

    assert.equal(prompts.ask('Nombre de la automatización', 'Bolsa'), 'Bolsa de loot');
    assert.deepEqual(spies.dialogs.rawInput, [
      { texto: 'Nombre de la automatización', pordefecto: 'Bolsa' },
    ]);
  });
});

test('ask: CANCELAR devuelve null, no una cadena vacía', () => {
  // La distinción es el contrato: `null` es «el usuario se ha ido» y aborta el
  // paso; `''` sería «ha escrito nada» y el flujo seguiría adelante con un
  // nombre vacío.
  conMocks({ rawInput: null }, () => {
    const prompts = cargarPrompts();

    const respuesta = prompts.ask('Nombre de la automatización', '');
    assert.equal(respuesta, null);
    assert.notEqual(respuesta, '');
  });
});

test('ask: sin override el doble cancela, y eso también es null', () => {
  conMocks({}, () => {
    assert.equal(cargarPrompts().ask('Nombre'), null);
  });
});

test('ask: una cadena vacía escrita por el usuario NO se convierte en cancelar', () => {
  // Aquí no hay política: validar un nombre vacío es del flujo de grabación,
  // que es quien sabe qué hacer con él. Confundirlo con cancelar le quitaría
  // esa decisión y, de paso, la posibilidad de repetir la pregunta.
  conMocks({ rawInput: '' }, () => {
    const respuesta = cargarPrompts().ask('Nombre');

    assert.equal(respuesta, '');
    assert.notEqual(respuesta, null);
  });
});

test('ask: sin valor por defecto se pregunta con uno vacío, no con undefined', () => {
  conMocks({ rawInput: 'Cofre' }, (spies) => {
    cargarPrompts().ask('Nombre de la automatización');

    assert.deepEqual(spies.dialogs.rawInput, [
      { texto: 'Nombre de la automatización', pordefecto: '' },
    ]);
  });
});

// --- dónde se llaman -------------------------------------------------------

test('los dos diálogos funcionan dentro de un worker, que es desde donde se llaman', () => {
  // `dialogs.*` bloquea hasta que el usuario responde: en el hilo UI congelaría
  // la interfaz. El doble ejecuta `threads.start` inline, así que lo afirmable
  // es que la llamada queda atribuida al hilo y no al de fuera.
  conMocks({ confirm: true, rawInput: 'Cofre' }, (spies) => {
    const prompts = cargarPrompts();
    const respuestas = [];

    threads.start(() => {
      respuestas.push(prompts.confirm('¿Grabar otra?'));
      respuestas.push(prompts.ask('Nombre', ''));
    });

    assert.deepEqual(respuestas, [true, 'Cofre']);
    assert.deepEqual(
      spies.threads[0].eventos.map((evento) => evento.tipo),
      ['dialogs.confirm', 'dialogs.rawInput'],
    );
    assert.equal(spies.uiRun, 0, 'ningún diálogo pasa por el hilo UI');
  });
});
