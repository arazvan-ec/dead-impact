'use strict';

// C4 del Job 3 (Stream C): las salvaguardas del spec, comprobadas sobre la
// configuración REAL del repo — no sobre fixtures. Si alguien relaja un
// default (habilita el fallback, apaga dryRun, se carga un stop), la suite se
// pone roja aquí. Es el sentido del fichero: no probar el validador otra vez,
// sino que lo que se embarca cumple lo prometido.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const settings = require('../src/config/settings');
const targets = require('../src/config/targets');
const { validate, effective } = require('../src/core/config-validate');

const IDS = Object.keys(targets);

// El alta de una automatización escribe cuatro artefactos y solo uno de ellos
// —la entrada de `targets.js`— cae dentro del bucle `IDS` de arriba. Los otros
// tres (el fichero de `src/tasks/`, su `targetId` y su línea en `TAREAS`) se
// comprueban recorriendo el directorio y el entrypoint, no nombrando un target
// concreto: un guardián atado a un nombre no cubre el que nace después.
const RAIZ = path.join(__dirname, '..');
const DIR_TASKS = path.join(RAIZ, 'src', 'tasks');
const FICHEROS_TASK = fs.readdirSync(DIR_TASKS).filter((f) => f.slice(-3) === '.js');
const MAIN = fs.readFileSync(path.join(RAIZ, 'main.js'), 'utf8');
const FORMA_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;

test('la config real pasa validate()', () => {
  const resultado = validate(settings, targets);
  assert.deepEqual(resultado, { ok: true }, `config inválida:\n${(resultado.errors || []).join('\n')}`);
});

test('salvaguarda: dryRun viene activado por defecto', () => {
  assert.equal(settings.dryRun, true, 'dryRun debe seguir siendo true: sin taps reales sin decisión humana');
});

test('salvaguarda: los tres stops están presentes y son > 0', () => {
  ['maxRuntimeMs', 'maxTaps', 'maxConsecutiveMisses'].forEach((stop) => {
    const valor = settings.stops[stop];
    assert.equal(typeof valor, 'number', `stops.${stop} debe ser un número`);
    assert.ok(valor > 0, `stops.${stop} debe ser > 0, es ${valor}`);
  });
});

test('salvaguarda: el fallback por coordenadas viene deshabilitado en cada target', () => {
  assert.ok(IDS.length > 0, 'targets.js no declara ningún target');
  IDS.forEach((id) => {
    assert.equal(
      targets[id].fallback.enabled, false,
      `target '${id}': fallback.enabled debe ser false hasta calibrar en dispositivo`
    );
  });
});

test('salvaguarda: el fallback siempre llega antes que el stop por fallos seguidos', () => {
  const stop = settings.stops.maxConsecutiveMisses;
  IDS.forEach((id) => {
    const desde = targets[id].fallbackAfterMisses !== undefined
      ? targets[id].fallbackAfterMisses
      : settings.fallbackAfterMisses;
    assert.ok(
      desde < stop,
      `target '${id}': fallbackAfterMisses (${desde}) debe ser menor que maxConsecutiveMisses (${stop})`
    );
  });
});

test('idempotencia: un objeto por target-id, sin duplicados', () => {
  IDS.forEach((id) => {
    const target = targets[id];
    assert.equal(typeof target, 'object', `target '${id}' debe ser un objeto`);
    assert.ok(target !== null && !Array.isArray(target), `target '${id}' debe ser un objeto, no una lista`);
  });
  assert.equal(new Set(IDS).size, IDS.length, 'hay target-ids duplicados en targets.js');
});

test('close-loot-bag está registrado con su plantilla y su umbral', () => {
  const target = targets['close-loot-bag'];
  assert.ok(target, 'falta la entrada close-loot-bag en targets.js');
  assert.equal(target.template, 'assets/templates/close-loot-bag@1080x2400.png');
  assert.ok(target.threshold > 0 && target.threshold <= 1, 'threshold fuera de (0, 1]');
});

test('cada target-id tiene la forma que el alta promete', () => {
  IDS.forEach((id) => {
    assert.match(id, FORMA_ID, `target-id '${id}': kebab-case, sin guion inicial ni final`);
    assert.ok(
      id.length >= 3 && id.length <= 32,
      `target-id '${id}': debe medir entre 3 y 32 caracteres, mide ${id.length}`
    );
  });
});

test('cada task de src/tasks/ apunta a un target real y compone con la config', () => {
  assert.ok(FICHEROS_TASK.length > 0, 'src/tasks/ no declara ninguna tarea');
  FICHEROS_TASK.forEach((fichero) => {
    const base = fichero.slice(0, -3);
    const task = require(path.join(DIR_TASKS, fichero));
    assert.equal(
      task.targetId, base,
      `src/tasks/${fichero}: targetId '${task.targetId}' debe coincidir con el nombre del fichero`
    );
    assert.ok(
      targets[task.targetId],
      `src/tasks/${fichero}: no hay entrada '${task.targetId}' en targets.js`
    );
    // `effective()` es quien rechaza un targetId que no case y un verify que no
    // exista: llamarlo aquí es lo que convierte esos invariantes en suite.
    effective(
      settings,
      Object.assign({ id: task.targetId }, targets[task.targetId]),
      task
    );
  });
});

test('cada task de src/tasks/ está registrada en TAREAS de main.js', () => {
  FICHEROS_TASK.forEach((fichero) => {
    const ruta = `src/tasks/${fichero.slice(0, -3)}`;
    assert.ok(
      MAIN.indexOf(ruta) !== -1,
      `main.js no registra './${ruta}' en TAREAS: la automatización existe pero no se ejecuta`
    );
  });
});

test('cada task registrada en main.js existe en src/tasks/', () => {
  const registradas = MAIN.match(/src\/tasks\/[a-z0-9-]+/g) || [];
  assert.ok(registradas.length > 0, 'main.js no registra ninguna tarea en TAREAS');
  registradas.forEach((ruta) => {
    const fichero = `${ruta.split('/').pop()}.js`;
    assert.ok(
      FICHEROS_TASK.indexOf(fichero) !== -1,
      `main.js registra '${ruta}' pero src/tasks/${fichero} no existe`
    );
  });
});
