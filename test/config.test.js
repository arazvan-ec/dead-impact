'use strict';

// C4 del Job 3 (Stream C): las salvaguardas del spec, comprobadas sobre la
// configuración REAL del repo — no sobre fixtures. Si alguien relaja un
// default (habilita el fallback, apaga dryRun, se carga un stop), la suite se
// pone roja aquí. Es el sentido del fichero: no probar el validador otra vez,
// sino que lo que se embarca cumple lo prometido.

const test = require('node:test');
const assert = require('node:assert/strict');

const settings = require('../src/config/settings');
const targets = require('../src/config/targets');
const { validate } = require('../src/core/config-validate');

const IDS = Object.keys(targets);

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
