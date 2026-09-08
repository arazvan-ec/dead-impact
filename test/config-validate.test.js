'use strict';

// C1/C2 del Job 3 (Stream C): invariantes estáticas de `validate` y merge por
// capas de `effective`. Los fixtures son locales a propósito — estos tests
// prueban el validador, no la config real del repo (eso es `config.test.js`).

const test = require('node:test');
const assert = require('node:assert/strict');

const { validate, effective } = require('../src/core/config-validate');

// --- fixtures -------------------------------------------------------------

function settingsValidos() {
  return {
    baseResolution: { width: 1080, height: 2400 },
    scanIntervalMs: 400,
    cooldownMs: 800,
    tapDurationMs: { min: 60, max: 140 },
    jitterPx: 3,
    dryRun: true,
    stops: { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 },
    fallbackAfterMisses: 8,
    fallbackVerify: { noiseFactor: 3, minSamples: 3, window: 8 },
    logEveryFrames: 25,
  };
}

function targetsValidos() {
  return {
    't': {
      template: 'assets/templates/t@1080x2400.png',
      region: [648, 1320, 432, 480],
      threshold: 0.85,
      fallback: { x: 864, y: 1560, enabled: false },
    },
  };
}

// Aplica `mutar` sobre una copia fresca de los fixtures y devuelve el resultado
// de `validate`, para que cada caso empiece de una config válida.
function validarCon(mutar) {
  const settings = settingsValidos();
  const targets = targetsValidos();
  mutar(settings, targets);
  return validate(settings, targets);
}

// Comprueba que `resultado` falló e incluye un error que menciona `fragmento`.
function assertError(resultado, fragmento) {
  assert.equal(resultado.ok, false, 'se esperaba ok:false');
  const hallado = resultado.errors.some((e) => e.indexOf(fragmento) !== -1);
  assert.ok(hallado, `ningún error menciona "${fragmento}": ${JSON.stringify(resultado.errors)}`);
}

// --- C1: validate ---------------------------------------------------------

test('validate: config válida → {ok: true}', () => {
  assert.deepEqual(validate(settingsValidos(), targetsValidos()), { ok: true });
});

test('validate: acumula todos los errores, no solo el primero', () => {
  const resultado = validarCon((s, t) => {
    s.dryRun = 'sí';
    t.t.threshold = 0;
  });
  assert.equal(resultado.ok, false);
  assert.ok(resultado.errors.length >= 2, `se esperaban ≥2 errores: ${JSON.stringify(resultado.errors)}`);
});

['maxRuntimeMs', 'maxTaps', 'maxConsecutiveMisses'].forEach((stop) => {
  test(`validate: stops.${stop} ausente → error`, () => {
    assertError(validarCon((s) => { delete s.stops[stop]; }), `stops.${stop}`);
  });

  test(`validate: stops.${stop} = 0 → error (los 3 stops deben ser > 0)`, () => {
    assertError(validarCon((s) => { s.stops[stop] = 0; }), `stops.${stop}`);
  });
});

test('validate: stops ausente por completo → error', () => {
  assertError(validarCon((s) => { delete s.stops; }), 'stops');
});

['width', 'height'].forEach((dimension) => {
  test(`validate: baseResolution.${dimension} ≤ 0 → error`, () => {
    assertError(validarCon((s) => { s.baseResolution[dimension] = 0; }), `baseResolution.${dimension}`);
  });
});

test('validate: dryRun no boolean → error', () => {
  assertError(validarCon((s) => { s.dryRun = 'true'; }), 'dryRun');
});

test('validate: threshold = 0 → error (rango (0, 1])', () => {
  assertError(validarCon((s, t) => { t.t.threshold = 0; }), 'threshold');
});

test('validate: threshold > 1 → error (rango (0, 1])', () => {
  assertError(validarCon((s, t) => { t.t.threshold = 1.2; }), 'threshold');
});

test('validate: threshold = 1 es válido (extremo cerrado)', () => {
  assert.deepEqual(validarCon((s, t) => { t.t.threshold = 1; }), { ok: true });
});

test('validate: region con menos de 4 números → error', () => {
  assertError(validarCon((s, t) => { t.t.region = [0, 0, 10]; }), 'region');
});

test('validate: region con un valor negativo → error', () => {
  assertError(validarCon((s, t) => { t.t.region = [-1, 0, 10, 10]; }), 'region');
});

test('validate: region que se sale de baseResolution → error', () => {
  assertError(validarCon((s, t) => { t.t.region = [1000, 0, 200, 10]; }), 'baseResolution');
});

test('validate: region pegada al borde de baseResolution es válida', () => {
  assert.deepEqual(validarCon((s, t) => { t.t.region = [0, 0, 1080, 2400]; }), { ok: true });
});

test("validate: template sin sufijo '@<W>x<H>.png' → error", () => {
  assertError(validarCon((s, t) => { t.t.template = 'assets/templates/t.png'; }), 'template');
});

test('validate: template con resolución mal formada → error', () => {
  assertError(validarCon((s, t) => { t.t.template = 'assets/templates/t@1080x.png'; }), 'template');
});

['x', 'y'].forEach((eje) => {
  test(`validate: fallback.${eje} no numérico → error`, () => {
    assertError(validarCon((s, t) => { t.t.fallback[eje] = '10'; }), `fallback.${eje}`);
  });
});

test('validate: fallback.enabled no boolean → error', () => {
  assertError(validarCon((s, t) => { t.t.fallback.enabled = 0; }), 'fallback.enabled');
});

test('validate: fallback ausente → error', () => {
  assertError(validarCon((s, t) => { delete t.t.fallback; }), 'fallback');
});

test('validate: cooldownMs de target = 0 → error (> 0 si está presente)', () => {
  assertError(validarCon((s, t) => { t.t.cooldownMs = 0; }), 'cooldownMs');
});

test('validate: cooldownMs de target ausente es válido (usa el default)', () => {
  assert.deepEqual(validarCon((s, t) => { delete t.t.cooldownMs; }), { ok: true });
});

test('validate: el error de un target lo identifica por su id', () => {
  assertError(validarCon((s, t) => { t.t.threshold = 5; }), "'t'");
});
