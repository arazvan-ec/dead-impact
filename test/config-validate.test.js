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

// --- C2: effective --------------------------------------------------------
//
// El id del target llega en `target.id`: el contrato exige comprobar
// `task.targetId === id` pero no dice por dónde entra el id, y `targets.js`
// está indexado por él. El composition root hará
// `effective(settings, Object.assign({id: id}, targets[id]), task)`.

function targetValido() {
  const target = targetsValidos().t;
  target.id = 't';
  return target;
}

function taskValida() {
  return { targetId: 't', verify: 'target-gone' };
}

// Ejecuta `effective` sobre copias frescas mutadas por `mutar`.
function efectivaCon(mutar) {
  const settings = settingsValidos();
  const target = targetValido();
  const task = taskValida();
  if (mutar) mutar(settings, target, task);
  return effective(settings, target, task);
}

// Comprueba que `effective` lanza y que el mensaje menciona `fragmento`.
function assertLanza(mutar, fragmento) {
  assert.throws(() => efectivaCon(mutar), (error) => {
    assert.ok(error instanceof Error, 'debe lanzar un Error');
    assert.ok(Array.isArray(error.errors), 'el error debe llevar la lista en .errors');
    assert.ok(
      error.message.indexOf(fragmento) !== -1,
      `el mensaje no menciona "${fragmento}": ${error.message}`
    );
    return true;
  });
}

test('effective: cfg trae las claves del contrato con los defaults de settings', () => {
  const cfg = efectivaCon(null);
  assert.equal(cfg.template, 'assets/templates/t@1080x2400.png');
  assert.deepEqual(cfg.region, [648, 1320, 432, 480]);
  assert.equal(cfg.threshold, 0.85);
  assert.deepEqual(cfg.fallback, { x: 864, y: 1560, enabled: false });
  assert.equal(cfg.fallbackAfterMisses, 8);
  assert.equal(cfg.verify, 'target-gone');
  assert.deepEqual(cfg.stops, { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 });
  assert.equal(cfg.cooldownMs, 800);
  assert.equal(cfg.scanIntervalMs, 400);
  assert.deepEqual(cfg.fallbackVerify, { noiseFactor: 3, minSamples: 3, window: 8 });
});

test('effective: target.cooldownMs pisa el default de settings', () => {
  const cfg = efectivaCon((s, t) => { t.cooldownMs = 1500; });
  assert.equal(cfg.cooldownMs, 1500);
});

test('effective: target.fallbackAfterMisses pisa el default de settings', () => {
  const cfg = efectivaCon((s, t) => { t.fallbackAfterMisses = 12; });
  assert.equal(cfg.fallbackAfterMisses, 12);
});

test('effective: task.stops pisa solo los stops que trae, no los demás', () => {
  const cfg = efectivaCon((s, t, k) => { k.stops = { maxTaps: 5 }; });
  assert.deepEqual(cfg.stops, { maxRuntimeMs: 600000, maxTaps: 5, maxConsecutiveMisses: 30 });
});

test('effective: task sin stops deja los defaults intactos', () => {
  const cfg = efectivaCon((s, t, k) => { delete k.stops; });
  assert.deepEqual(cfg.stops, { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 });
});

test('effective: task.stops.maxConsecutiveMisses por debajo del fallback → error', () => {
  assertLanza((s, t, k) => { k.stops = { maxConsecutiveMisses: 5 }; }, 'fallbackAfterMisses');
});

test('effective: maxConsecutiveMisses igual al fallback → error (la relación es estricta)', () => {
  assertLanza((s, t, k) => { k.stops = { maxConsecutiveMisses: 8 }; }, 'fallbackAfterMisses');
});

test('effective: el override de fallbackAfterMisses del target también se contrasta', () => {
  assertLanza((s, t) => { t.fallbackAfterMisses = 30; }, 'fallbackAfterMisses');
});

test('effective: verify desconocido → error', () => {
  assertLanza((s, t, k) => { k.verify = 'lo-que-sea'; }, 'verify');
});

test("effective: verify 'none' es válido", () => {
  assert.equal(efectivaCon((s, t, k) => { k.verify = 'none'; }).verify, 'none');
});

test('effective: task.targetId distinto del id del target → error', () => {
  assertLanza((s, t, k) => { k.targetId = 'otro'; }, 'targetId');
});

test('effective: target sin id → error (no se puede comprobar targetId)', () => {
  assertLanza((s, t) => { delete t.id; }, 'id');
});

test('effective: el Error acumula todas las invariantes rotas', () => {
  try {
    efectivaCon((s, t, k) => { k.verify = 'nope'; k.targetId = 'otro'; });
    assert.fail('se esperaba que lanzara');
  } catch (error) {
    assert.ok(error.errors.length >= 2, `se esperaban ≥2 errores: ${JSON.stringify(error.errors)}`);
  }
});

test('effective: no muta las capas de entrada', () => {
  const settings = Object.freeze(settingsValidos());
  Object.freeze(settings.stops);
  Object.freeze(settings.fallbackVerify);
  const target = Object.freeze(targetValido());
  Object.freeze(target.fallback);
  const task = Object.freeze(taskValida());
  effective(settings, target, task);
  assert.deepEqual(settings.stops, { maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30 });
});

test('effective: cfg no comparte los objetos anidados de settings ni del target', () => {
  const settings = settingsValidos();
  const target = targetValido();
  const cfg = effective(settings, target, taskValida());
  cfg.stops.maxTaps = 1;
  cfg.fallback.enabled = true;
  cfg.fallbackVerify.window = 99;
  assert.equal(settings.stops.maxTaps, 50, 'cfg.stops aliasa settings.stops');
  assert.equal(target.fallback.enabled, false, 'cfg.fallback aliasa target.fallback');
  assert.equal(settings.fallbackVerify.window, 8, 'cfg.fallbackVerify aliasa settings.fallbackVerify');
});

test('effective: las claves anidadas se mezclan por las tres capas, no por una', () => {
  // Un override declarado en una capa no puede desaparecer sin avisar: quien lo
  // escribe leeria su valor en el fichero y veria otro en ejecucion.
  const ajustes = settingsValidos();
  const objetivo = Object.assign(targetValido(), {
    fallbackVerify: { noiseFactor: 5 },
  });
  const tarea = {
    targetId: objetivo.id,
    verify: 'target-gone',
    fallback: { x: 12 },
    tapDurationMs: { max: 300 },
  };
  const cfg = effective(ajustes, objetivo, tarea);

  assert.equal(cfg.fallback.x, 12, 'la capa task pisa la coordenada del target');
  assert.equal(cfg.fallback.y, objetivo.fallback.y, 'y hereda del target lo que no declara');
  assert.equal(cfg.fallbackVerify.noiseFactor, 5, 'la capa target pisa el default de settings');
  assert.equal(cfg.fallbackVerify.minSamples, ajustes.fallbackVerify.minSamples, 'el resto se hereda');
  assert.deepEqual(cfg.tapDurationMs, { min: ajustes.tapDurationMs.min, max: 300 });
});

test('effective: fallback.enabled solo puede venir del target, y declararlo fuera es error', () => {
  // Salvaguarda mayor del spec: el tap a ciegas por coordenadas se habilita
  // SOLO tras calibrarlas, y las coordenadas viven en el target. Si el merge
  // por capas dejara pasar un `enabled` de la task, una task generada
  // (add-tap-task) o grabada en el movil podria encenderlo sin pasar por la
  // calibracion ni tocar targets.js. Se rechaza, no se ignora: ignorarlo en
  // silencio es el mismo defecto que el merge por capas vino a arreglar.
  const objetivo = targetValido();
  objetivo.fallback.enabled = false;

  const conTask = () => effective(settingsValidos(), objetivo, {
    targetId: objetivo.id,
    verify: 'target-gone',
    fallback: { enabled: true },
  });
  assert.throws(conTask, /fallback.enabled solo puede declararse en el target/);

  const ajustes = settingsValidos();
  ajustes.fallback = { enabled: true };
  const conSettings = () => effective(ajustes, objetivo, taskValida());
  assert.throws(conSettings, /fallback.enabled solo puede declararse en el target/);

  // Y el target manda: el valor efectivo es el suyo, en los dos sentidos.
  assert.equal(effective(settingsValidos(), objetivo, taskValida()).fallback.enabled, false);
  objetivo.fallback.enabled = true;
  assert.equal(effective(settingsValidos(), objetivo, taskValida()).fallback.enabled, true);
});
