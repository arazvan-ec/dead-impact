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

// --- A4: validate por capas (overlay-config-mode) --------------------------
//
// `validate` gana un tercer argumento, el registro de la capa REPO, y con él
// deja de tratar todos los targets igual: los campos que solo puede declarar
// el repo se exigen allí y se prohíben en la capa device. `repoTargets`
// ausente ⇒ todo es repo, que es el comportamiento de antes de este spec.

// Una entrada de la capa device: la que graba el móvil. No lleva `fallback`
// —prohibido en esa capa— y trae los campos que añade este spec.
function deviceValido() {
  return {
    template: 'assets/templates/d@1080x2400.png',
    region: [648, 1320, 432, 480],
    threshold: 0.85,
    mode: 'detect',
    name: 'Bolsa de loot',
    tapAt: null,
    baseResolution: { width: 1080, height: 2400 },
    task: { targetId: 'd', verify: 'target-gone' },
  };
}

// Como `validarCon`, pero con las dos capas: `t` (repo) y `d` (device).
function validarPorCapas(mutar) {
  const settings = settingsValidos();
  const repo = targetsValidos();
  const targets = { t: repo.t, d: deviceValido() };
  if (mutar) mutar(settings, targets, repo);
  return validate(settings, targets, repo);
}

test('validate: las dos capas juntas, cada una con sus campos → {ok: true}', () => {
  assert.deepEqual(validarPorCapas(null), { ok: true });
});

// mode -------------------------------------------------------------------

['off', 'detect', 'act'].forEach((modo) => {
  test(`validate: mode '${modo}' es válido`, () => {
    assert.deepEqual(validarPorCapas((s, t) => { t.d.mode = modo; }), { ok: true });
  });
});

test('validate: mode ausente es válido (effective lo resuelve a act)', () => {
  assert.deepEqual(validarPorCapas((s, t) => { delete t.d.mode; }), { ok: true });
});

test('validate: mode desconocido → error', () => {
  assertError(validarPorCapas((s, t) => { t.d.mode = 'encendido'; }), 'mode');
});

test('validate: mode con un booleano → error (no es un modo, es otro tipo)', () => {
  assertError(validarPorCapas((s, t) => { t.d.mode = true; }), 'mode');
});

// tapAt ------------------------------------------------------------------

test('validate: tapAt null es válido (pulsar el punto del match)', () => {
  assert.deepEqual(validarPorCapas((s, t) => { t.d.tapAt = null; }), { ok: true });
});

test('validate: tapAt ausente es válido', () => {
  assert.deepEqual(validarPorCapas((s, t) => { delete t.d.tapAt; }), { ok: true });
});

test('validate: tapAt {x, y} dentro de la baseResolution es válido', () => {
  assert.deepEqual(validarPorCapas((s, t) => { t.d.tapAt = { x: 864, y: 1560 }; }), { ok: true });
});

test('validate: tapAt fuera de la baseResolution del target → error', () => {
  assertError(validarPorCapas((s, t) => { t.d.tapAt = { x: 864, y: 4000 }; }), 'tapAt');
});

test('validate: tapAt con una coordenada negativa → error', () => {
  assertError(validarPorCapas((s, t) => { t.d.tapAt = { x: -1, y: 10 }; }), 'tapAt');
});

test('validate: tapAt no numérico → error', () => {
  assertError(validarPorCapas((s, t) => { t.d.tapAt = { x: '864', y: 1560 }; }), 'tapAt');
});

test('validate: tapAt en el borde de la baseResolution es válido', () => {
  assertError(validarPorCapas((s, t) => { t.d.tapAt = { x: 1081, y: 0 }; }), 'tapAt');
  assert.deepEqual(validarPorCapas((s, t) => { t.d.tapAt = { x: 1080, y: 2400 }; }), { ok: true });
});

// baseResolution del target ----------------------------------------------

test('validate: baseResolution del target ausente es válida (hereda la de settings)', () => {
  assert.deepEqual(validarPorCapas((s, t) => { delete t.d.baseResolution; }), { ok: true });
});

['width', 'height'].forEach((dimension) => {
  test(`validate: baseResolution.${dimension} del target ≤ 0 → error`, () => {
    assertError(
      validarPorCapas((s, t) => { t.d.baseResolution[dimension] = 0; }),
      `baseResolution.${dimension}`
    );
  });
});

test('validate: el error de baseResolution del target lo identifica por su id', () => {
  assertError(validarPorCapas((s, t) => { t.d.baseResolution.width = -1; }), "'d'");
});

// region contra la baseResolution EFECTIVA del target ---------------------

test('validate: una grabación en un móvil más alto que el default es legítima', () => {
  // D4: cada automatización trae su baseResolution. Validar todas contra la de
  // settings (1080x2400) rechazaría una region perfectamente válida grabada en
  // un móvil de otra altura — que es la única razón de `baseResolutionDe`.
  assert.deepEqual(
    validarPorCapas((s, t) => {
      t.d.baseResolution = { width: 1080, height: 2412 };
      t.d.region = [0, 2000, 1080, 412];
    }),
    { ok: true }
  );
});

test('validate: una grabación en un móvil más bajo sigue siendo legítima', () => {
  assert.deepEqual(
    validarPorCapas((s, t) => {
      t.d.baseResolution = { width: 1080, height: 2340 };
      t.d.region = [0, 1900, 1080, 440];
    }),
    { ok: true }
  );
});

test('validate: la region se mide contra la del target, no contra la de settings', () => {
  // El reverso del caso anterior: un target MÁS BAJO que el default no puede
  // colar una region que se le sale por abajo solo porque en settings cabría.
  assertError(
    validarPorCapas((s, t) => {
      t.d.baseResolution = { width: 1080, height: 2340 };
      t.d.region = [0, 2000, 1080, 380];
    }),
    'region'
  );
});

test('validate: una baseResolution de target a medias → error (si está, entera)', () => {
  // Media baseResolution es la peor de las tres opciones: el hueco lo taparía
  // la de settings y la grabación se validaría contra una resolución que no es
  // la del móvil en el que se hizo.
  assertError(
    validarPorCapas((s, t) => { t.d.baseResolution = { height: 2412 }; }),
    'baseResolution.width'
  );
});

// fallback: campo de la capa repo ----------------------------------------

test('validate: fallback en un id que NO está en repoTargets → error', () => {
  // Salvaguarda mayor: `merge` funde la capa device DENTRO de la capa target,
  // así que para `effective` un registro device ya ES el target. Si la capa
  // device pudiera declarar `fallback`, una grabación del móvil encendería el
  // tap a ciegas por coordenadas sin tocar targets.js ni calibrar nada.
  assertError(
    validarPorCapas((s, t) => { t.d.fallback = { x: 10, y: 20, enabled: true }; }),
    'fallback'
  );
});

test('validate: el error nombra al id device que declaró el fallback', () => {
  assertError(
    validarPorCapas((s, t) => { t.d.fallback = { x: 10, y: 20, enabled: false }; }),
    "'d'"
  );
});

test('validate: fallback prohibido lo es aunque venga con enabled:false', () => {
  // No es «solo enabled»: el campo entero es de la capa repo. Admitir el
  // objeto con enabled:false dejaría la puerta a medio cerrar.
  assertError(
    validarPorCapas((s, t) => { t.d.fallback = { x: 10, y: 20, enabled: false }; }),
    'fallback'
  );
});

test('validate: fallback ausente en un id de repoTargets sigue siendo error', () => {
  // La asimetría es el contrato: prohibido en device, OBLIGATORIO en repo. Un
  // `falback:` mal escrito en targets.js no puede pasar en silencio como
  // «deshabilitado» y dejar sin fallback a una automatización ya calibrada.
  assertError(validarPorCapas((s, t) => { delete t.t.fallback; }), 'fallback');
});

test('validate: fallback del repo se sigue validando campo a campo', () => {
  assertError(validarPorCapas((s, t) => { t.t.fallback.enabled = 0; }), 'fallback.enabled');
  assertError(validarPorCapas((s, t) => { t.t.fallback.x = '10'; }), 'fallback.x');
});

test('validate: sin repoTargets todo es repo — el comportamiento de hoy', () => {
  // Es lo que hace que `main.js` siga funcionando sin cambiar la llamada: dos
  // argumentos ⇒ fallback obligatorio en todos, como antes de este spec.
  const settings = settingsValidos();
  const sinFallback = deviceValido();
  assertError(validate(settings, { d: sinFallback }), 'fallback');
});

test('validate: con repoTargets vacío todo es device — el fallback se prohíbe', () => {
  const settings = settingsValidos();
  assertError(validate(settings, targetsValidos(), {}), 'fallback');
});

test('validate: una clave heredada del prototipo no convierte un id en repo', () => {
  // `toString` existe en todo objeto por herencia, y los ids nacen de texto del
  // usuario: leerlo como presente en la capa repo le exigiría `fallback` a una
  // entrada device que tiene prohibido llevarlo — un id imposible de guardar.
  const settings = settingsValidos();
  assert.deepEqual(validate(settings, { toString: deviceValido() }, {}), { ok: true });
  // Y como clave PROPIA sí es repo: el fallback vuelve a ser obligatorio.
  assertError(validate(settings, { toString: deviceValido() }, { toString: {} }), 'fallback');
});

// byId --------------------------------------------------------------------

test('validate: byId agrupa los errores por id y errors sigue siendo la lista plana', () => {
  // `byId` es lo que permite poner UNA entrada en cuarentena en vez de no
  // arrancar: sin él, la lista plana no dice a quién culpar.
  const resultado = validarPorCapas((s, t) => {
    t.d.mode = 'encendido';
    t.d.threshold = 5;
    t.t.threshold = 0;
  });
  assert.equal(resultado.ok, false);
  assert.deepEqual(Object.keys(resultado.byId).sort(), ['d', 't']);
  assert.equal(resultado.byId.d.length, 2, JSON.stringify(resultado.byId.d));
  assert.equal(resultado.byId.t.length, 1, JSON.stringify(resultado.byId.t));
  resultado.byId.d.concat(resultado.byId.t).forEach((error) => {
    assert.ok(resultado.errors.indexOf(error) !== -1, `'${error}' no está en la lista plana`);
  });
});

test('validate: byId solo lista los ids con errores, no todos los targets', () => {
  const resultado = validarPorCapas((s, t) => { t.d.mode = 'encendido'; });
  assert.deepEqual(Object.keys(resultado.byId), ['d']);
});

test('validate: un error de settings entra en errors y no se le cuelga a ningún id', () => {
  // No se puede poner en cuarentena `settings`: un fallo suyo no es una entrada
  // descartable, y colgárselo a un target culparía al inocente.
  const resultado = validarPorCapas((s) => { s.dryRun = 'sí'; });
  assert.equal(resultado.ok, false);
  assert.deepEqual(resultado.byId, {});
  assert.ok(resultado.errors.some((e) => e.indexOf('dryRun') !== -1));
});

// --- A5: effective con los campos del overlay ------------------------------
//
// Una entrada grabada en el móvil llega a `effective` como target: `merge` la
// funde dentro de la capa target y lleva su `task` embebida. Lo que no lleva
// —`mode`, `actionName`, `fallback`— tiene que resolverse a un valor útil y no
// a `undefined`.

// La entrada device puesta en la forma que espera `effective`: id dentro y su
// task embebida aparte, igual que hará el composition root.
function grabadaValida(over) {
  return Object.assign({
    id: 'd',
    template: 'assets/templates/d@1080x2400.png',
    region: [648, 1320, 432, 480],
    threshold: 0.85,
    name: 'Bolsa de loot',
    tapAt: null,
    baseResolution: { width: 1080, height: 2400 },
  }, over || {});
}

function grabadaTask() {
  return { targetId: 'd', verify: 'target-gone' };
}

test("effective: mode ausente → 'act'", () => {
  assert.equal(effective(settingsValidos(), grabadaValida(), grabadaTask()).mode, 'act');
});

['off', 'detect', 'act'].forEach((modo) => {
  test(`effective: mode '${modo}' del target se respeta`, () => {
    const cfg = effective(settingsValidos(), grabadaValida({ mode: modo }), grabadaTask());
    assert.equal(cfg.mode, modo);
  });
});

test("effective: mode 'off' no se confunde con ausente", () => {
  // El caso que rompería un `target.mode || 'act'`: 'off' es un valor, no la
  // ausencia de uno, y resolverlo a 'act' encendería una automatización que el
  // owner apagó a mano en el panel.
  assert.equal(effective(settingsValidos(), grabadaValida({ mode: 'off' }), grabadaTask()).mode, 'off');
});

test('effective: actionName hereda de settings.defaultActionName', () => {
  const ajustes = settingsValidos();
  ajustes.defaultActionName = 'Pulsar automáticamente';
  const cfg = effective(ajustes, grabadaValida(), grabadaTask());
  assert.equal(cfg.actionName, 'Pulsar automáticamente');
});

test('effective: el actionName propio del target gana al de settings', () => {
  const ajustes = settingsValidos();
  ajustes.defaultActionName = 'Pulsar automáticamente';
  const cfg = effective(ajustes, grabadaValida({ actionName: 'Cerrar la bolsa' }), grabadaTask());
  assert.equal(cfg.actionName, 'Cerrar la bolsa');
});

test('effective: fallback ausente → cfg.fallback.enabled es false, no undefined', () => {
  // Un booleano de verdad: el runner pregunta por `cfg.fallback.enabled` y un
  // `undefined` es falsy hoy pero indistinguible de «nadie lo ha decidido».
  const cfg = effective(settingsValidos(), grabadaValida(), grabadaTask());
  assert.equal(cfg.fallback.enabled, false);
  assert.equal(typeof cfg.fallback.enabled, 'boolean');
});

test('effective: un fallback del target sin enabled también da false', () => {
  const cfg = effective(settingsValidos(), grabadaValida({ fallback: { x: 10, y: 20 } }), grabadaTask());
  assert.equal(cfg.fallback.enabled, false);
  assert.equal(typeof cfg.fallback.enabled, 'boolean');
});

test("effective: enabled no-booleano en el target no se cuela como 'encendido'", () => {
  // `enabled: 'sí'` es un error que caza `validate`; si además pasara por aquí
  // como verdadero, la comprobación estática sería lo único entre una config
  // mal escrita y un tap real.
  const cfg = effective(settingsValidos(), grabadaValida({ fallback: { x: 10, y: 20, enabled: 'sí' } }), grabadaTask());
  assert.equal(cfg.fallback.enabled, false);
});

test('effective: fallback.enabled true del target sigue llegando como true', () => {
  const cfg = effective(
    settingsValidos(),
    grabadaValida({ fallback: { x: 10, y: 20, enabled: true } }),
    grabadaTask()
  );
  assert.equal(cfg.fallback.enabled, true);
});

test('effective: la salvaguarda sigue lanzando desde settings y desde task', () => {
  // La asimetría de A4 en la otra mitad del sistema: declarar `enabled` fuera
  // del target es un ERROR, no un valor que se ignora en silencio.
  const ajustes = settingsValidos();
  ajustes.fallback = { enabled: true };
  assert.throws(
    () => effective(ajustes, grabadaValida(), grabadaTask()),
    /fallback.enabled solo puede declararse en el target/
  );
  assert.throws(
    () => effective(settingsValidos(), grabadaValida(), Object.assign(grabadaTask(), { fallback: { enabled: true } })),
    /fallback.enabled solo puede declararse en el target/
  );
});

test('effective: baseResolutionDe resuelve lo mismo aquí que en validate', () => {
  // Una sola definición de cómo se combinan las capas: la resolución contra la
  // que `validate` mide la region tiene que ser la misma que `effective` deja
  // en `cfg`, o el escalado del runner correría contra otra cosa.
  const ajustes = settingsValidos();
  const propia = { width: 1440, height: 3200 };
  const alBorde = grabadaValida({ baseResolution: propia, region: [0, 0, 1440, 3200] });

  assert.deepEqual(effective(ajustes, alBorde, grabadaTask()).baseResolution, propia);
  assert.deepEqual(validate(ajustes, { d: alBorde }, {}), { ok: true });

  const pasado = grabadaValida({ baseResolution: propia, region: [0, 0, 1441, 3200] });
  assertError(validate(ajustes, { d: pasado }, {}), 'region');
});

test('effective: sin baseResolution propia se hereda la de settings, también en validate', () => {
  const ajustes = settingsValidos();
  const sinPropia = grabadaValida();
  delete sinPropia.baseResolution;
  assert.deepEqual(
    effective(ajustes, sinPropia, grabadaTask()).baseResolution,
    ajustes.baseResolution
  );
  assert.deepEqual(validate(ajustes, { d: sinPropia }, {}), { ok: true });
});

test('effective: cfg.baseResolution no aliasa la del target ni la de settings', () => {
  const ajustes = settingsValidos();
  const objetivo = grabadaValida();
  const cfg = effective(ajustes, objetivo, grabadaTask());
  cfg.baseResolution.width = 1;
  assert.equal(ajustes.baseResolution.width, 1080);
  assert.equal(objetivo.baseResolution.width, 1080);
});

test('effective: una entrada grabada entera compone sin tocar la capa repo', () => {
  // El caso completo del spec: la entrada que deja el grabador pasa `validate`
  // como device y compone con `effective` sin `fallback` ni `actionName`.
  const { entradaGrabada, settingsFalsos, congelarProfundo } = require('./fixtures');
  const ajustes = settingsFalsos();
  const entrada = entradaGrabada();
  const id = entrada.task.targetId;

  assert.deepEqual(validate(ajustes, { [id]: entrada }, {}), { ok: true });

  const cfg = effective(
    ajustes,
    Object.assign({ id: id }, congelarProfundo(entrada)),
    entrada.task
  );
  assert.equal(cfg.mode, 'detect');
  assert.equal(cfg.fallback.enabled, false);
  assert.equal(cfg.actionName, ajustes.defaultActionName);
  assert.equal(cfg.threshold, ajustes.defaultThreshold);
  assert.equal(cfg.verify, 'target-gone');
});

// --- T3: la tabla de rechazos de una secuencia ----------------------------
//
// `validate` ve el fundido repo⊕device y es la red del arranque: una entrada
// inválida cae en la cuarentena que ya existe en vez de tumbar el arranque, y
// por eso cada error tiene que quedar colgado de SU id.

// Pone `tapSequence` en el target del fixture, quitando el `tapAt` que trae por
// defecto salvo que el caso quiera justamente los dos.
function conSecuencia(secuencia, extra) {
  return validarCon((ajustes, targets) => {
    delete targets.t.tapAt;
    targets.t.tapSequence = secuencia;
    Object.keys(extra || {}).forEach((clave) => { targets.t[clave] = extra[clave]; });
  });
}

test('validate: una secuencia de dos pasos bien formada es válida', () => {
  assert.deepEqual(conSecuencia([null, { x: 100, y: 200 }]), { ok: true });
});

test('validate: los ocho pasos del límite superior siguen siendo válidos', () => {
  const ocho = [];
  for (let i = 0; i < 8; i += 1) ocho.push({ x: 10 + i, y: 20 + i });
  assert.deepEqual(conSecuencia(ocho), { ok: true });
});

test('validate: tapAt y tapSequence en la misma entrada → error', () => {
  assertError(
    validarCon((ajustes, targets) => {
      targets.t.tapAt = { x: 10, y: 20 };
      targets.t.tapSequence = [null, { x: 100, y: 200 }];
    }),
    'excluyentes'
  );
});

test('validate: tapAt null junto a tapSequence también es error', () => {
  // `tapAt: null` declara «pulsa el punto del match»: es un primer paso, no una
  // ausencia. Dejarlo pasar sería cerrar la puerta a medias.
  assertError(
    validarCon((ajustes, targets) => {
      targets.t.tapAt = null;
      targets.t.tapSequence = [null, { x: 100, y: 200 }];
    }),
    'excluyentes'
  );
});

test('validate: una secuencia de un solo paso → error (eso es un tapAt)', () => {
  assertError(conSecuencia([{ x: 100, y: 200 }]), 'pasos (tiene 1)');
});

test('validate: una secuencia vacía → error', () => {
  assertError(conSecuencia([]), 'pasos (tiene 0)');
});

test('validate: una secuencia más larga que el límite → error', () => {
  const nueve = [];
  for (let i = 0; i < 9; i += 1) nueve.push({ x: 10 + i, y: 20 + i });
  assertError(conSecuencia(nueve), 'pasos (tiene 9)');
});

test('validate: tapSequence que no es una lista → error', () => {
  ['x', 42, {}, true].forEach((valor) => {
    assertError(conSecuencia(valor), 'debe ser una lista de pasos');
  });
});

test('validate: un null fuera de la primera posición → error, con su índice', () => {
  assertError(conSecuencia([{ x: 10, y: 20 }, null]), 'tapSequence[1] no puede ser null');
  assertError(conSecuencia([null, { x: 10, y: 20 }, null]), 'tapSequence[2] no puede ser null');
});

test('validate: un primer paso null es válido — es el punto del match', () => {
  assert.deepEqual(conSecuencia([null, { x: 100, y: 200 }]), { ok: true });
});

test('validate: un paso con una coordenada no numérica → error', () => {
  assertError(conSecuencia([null, { x: '100', y: 200 }]), 'tapSequence[1].x debe ser un número');
  assertError(conSecuencia([null, { x: 100, y: null }]), 'tapSequence[1].y debe ser un número');
});

test('validate: un paso con una coordenada negativa → error', () => {
  assertError(conSecuencia([null, { x: -1, y: 200 }]), 'tapSequence[1].x debe ser un número ≥ 0');
});

test('validate: un paso que no es ni null ni objeto → error', () => {
  assertError(conSecuencia([null, 'ahí']), 'tapSequence[1] debe ser {x, y, waitMs?}');
  assertError(conSecuencia([7, { x: 1, y: 2 }]), 'tapSequence[0] debe ser {x, y, waitMs?} o null');
});

test('validate: un paso fuera de la baseResolution de la entrada → error', () => {
  // La misma baseResolution que mide `tapAt`: la de la entrada, que es la del
  // móvil que la grabó, no la de settings.
  assertError(conSecuencia([null, { x: 100, y: 2401 }]), 'tapSequence[1] se sale de baseResolution');
});

test('validate: un paso se mide contra la baseResolution propia del target, no la de settings', () => {
  const resultado = conSecuencia(
    [null, { x: 100, y: 2900 }],
    { baseResolution: { width: 1440, height: 3200 }, region: [0, 0, 1440, 3200] }
  );
  assert.deepEqual(resultado, { ok: true });
});

test('validate: un waitMs por debajo del mínimo → error', () => {
  assertError(conSecuencia([null, { x: 10, y: 20, waitMs: 99 }]), 'tapSequence[1].waitMs debe ser un número entre');
});

test('validate: un waitMs por encima del máximo → error', () => {
  assertError(conSecuencia([null, { x: 10, y: 20, waitMs: 5001 }]), 'tapSequence[1].waitMs debe ser un número entre');
});

test('validate: un waitMs no numérico → error', () => {
  assertError(conSecuencia([null, { x: 10, y: 20, waitMs: '800' }]), 'tapSequence[1].waitMs debe ser un número entre');
});

test('validate: los waitMs de los dos extremos del rango son válidos', () => {
  assert.deepEqual(conSecuencia([{ x: 1, y: 2, waitMs: 100 }, { x: 3, y: 4, waitMs: 5000 }]), { ok: true });
});

test('validate: un waitMs ausente es válido — lo resuelve effective', () => {
  assert.deepEqual(conSecuencia([null, { x: 10, y: 20 }]), { ok: true });
});

test('validate: el error de una secuencia queda colgado de SU id, para la cuarentena', () => {
  const ajustes = settingsValidos();
  const targets = targetsValidos();
  targets.otro = Object.assign({}, targets.t, { template: 'assets/templates/otro@1080x2400.png' });
  delete targets.t.tapAt;
  targets.t.tapSequence = [{ x: 10, y: 20 }];
  const resultado = validate(ajustes, targets);
  assert.equal(resultado.ok, false);
  assert.deepEqual(Object.keys(resultado.byId), ['t'], 'solo la entrada inválida entra en cuarentena');
  assert.ok(resultado.byId.t.some((e) => e.indexOf('tapSequence') !== -1));
});

// --- T2: la secuencia normalizada a UNA lista -----------------------------
//
// `effective` es quien funde `tapAt` y `tapSequence` en `cfg.tapSteps`, la
// única forma que lee la máquina. Y es también la única capa que ve las TRES
// capas, así que la exclusión entre los dos campos se comprueba aquí — donde
// `validate` no llega.

// El paso que produce `effective` para `tapAt: null` (o ausente): el punto del
// match, esperando el `cooldownMs` de la entrada.
function pasoDelMatch(esperaMs) {
  return { point: null, waitMs: esperaMs };
}

test('effective: sin tapSequence, tapAt se normaliza a una secuencia de un paso', () => {
  const cfg = effective(settingsValidos(), grabadaValida({ tapAt: { x: 864, y: 1560 } }), grabadaTask());
  assert.deepEqual(cfg.tapSteps, [{ point: { x: 864, y: 1560 }, waitMs: 800 }]);
});

test('effective: un `tapAt` y el paso de una secuencia dan la MISMA forma interna', () => {
  // (a) del check de T2: la máquina tiene UN camino, no dos. Si estas dos
  // formas no coincidieran, `tapAt` sería un caso especial dentro de la
  // máquina y la compatibilidad pasaría a depender de que nadie lo rompa.
  //
  // La secuencia de comparación tiene DOS pasos y no uno, que es lo que este
  // caso usaba: una `tapSequence` de un solo paso no es una entrada legal
  // —`validate` la rechaza y el grabador nunca la produce, porque un punto es
  // un `tapAt`— así que afirmar sobre ella era afirmar sobre algo que no puede
  // existir. Se compara contra el PRIMER paso, que es donde vive la
  // equivalencia.
  const porTapAt = effective(
    settingsValidos(),
    grabadaValida({ tapAt: { x: 864, y: 1560 } }),
    grabadaTask()
  );
  const porSecuencia = effective(
    settingsValidos(),
    grabadaValida({
      tapAt: undefined,
      tapSequence: [{ x: 864, y: 1560 }, { x: 900, y: 200 }],
    }),
    grabadaTask()
  );
  assert.deepEqual(porSecuencia.tapSteps[0], porTapAt.tapSteps[0]);
  assert.equal(porSecuencia.tapSteps.length, 2, 'y la secuencia conserva sus dos pasos');
});

test('effective: tapAt null y ausente dan el mismo paso — el punto del match', () => {
  const conNull = effective(settingsValidos(), grabadaValida({ tapAt: null }), grabadaTask());
  const sinCampo = effective(settingsValidos(), grabadaValida({ tapAt: undefined }), grabadaTask());
  assert.deepEqual(conNull.tapSteps, [pasoDelMatch(800)]);
  assert.deepEqual(sinCampo.tapSteps, [pasoDelMatch(800)]);
});

test('effective: un primer paso null es el punto del match, como tapAt null', () => {
  const cfg = effective(
    settingsValidos(),
    grabadaValida({ tapAt: undefined, tapSequence: [null, { x: 10, y: 20 }] }),
    grabadaTask()
  );
  assert.deepEqual(cfg.tapSteps, [pasoDelMatch(800), { point: { x: 10, y: 20 }, waitMs: 800 }]);
});

test('effective: el waitMs ausente de un paso vale el cooldownMs de la entrada', () => {
  // (b) del check de T2. El default NO es el de settings a secas: es el
  // `cooldownMs` ya resuelto por el merge, así que un override del target lo
  // arrastra. Con `cooldownMs` solo en settings saldría 800; con el del target,
  // 250.
  const propio = effective(
    settingsValidos(),
    grabadaValida({ tapAt: undefined, cooldownMs: 250, tapSequence: [null, { x: 10, y: 20 }] }),
    grabadaTask()
  );
  assert.deepEqual(propio.tapSteps.map((p) => p.waitMs), [250, 250]);
});

test('effective: el waitMs explícito de un paso se conserva, paso a paso', () => {
  const cfg = effective(
    settingsValidos(),
    grabadaValida({ tapAt: undefined, tapSequence: [null, { x: 10, y: 20, waitMs: 150 }, { x: 30, y: 40 }] }),
    grabadaTask()
  );
  assert.deepEqual(cfg.tapSteps.map((p) => p.waitMs), [800, 150, 800]);
});

test('effective: mutar cfg.tapSteps no toca el registro del store', () => {
  // (c) del check de T2, y la trampa que `region` ya lleva resuelta con su
  // `.slice()`: el merge es LLANO, así que sin copia `cfg` compartiría la lista
  // —y cada uno de sus pasos— con la entrada del store.
  const entrada = grabadaValida({ tapAt: undefined, tapSequence: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
  const cfg = effective(settingsValidos(), entrada, grabadaTask());
  cfg.tapSteps[0].point.x = 999;
  cfg.tapSteps.pop();
  cfg.tapSequence[1].y = 999;
  cfg.tapSequence.length = 0;
  assert.deepEqual(entrada.tapSequence, [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
});

test('effective: tapAt en el target y tapSequence en la capa task → rechazo', () => {
  // (d) del check de T2: EL caso que `validate` no puede ver, porque `main.js`
  // le pasa el fundido repo⊕device y la capa task no entra ahí.
  const tarea = Object.assign(grabadaTask(), { tapSequence: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
  assert.throws(
    () => effective(settingsValidos(), grabadaValida({ tapAt: { x: 5, y: 6 } }), tarea),
    /excluyentes/
  );
});

// El agujero que quedó abierto al cerrar el reparto, y que el job que lo
// encontró no podía cerrar desde su lado: la exclusión estaba comprobada en las
// TRES capas, pero la tabla de límites solo en las dos que ve `validate`. Una
// secuencia bien formada pero disparatada —cincuenta pasos, una espera de una
// hora, un `null` en mitad— entraba entera si venía dentro de una task
// embebida. Es el mismo agujero que `fallback.enabled`, un escalón más abajo.
test('effective: una secuencia fuera de límites en la capa task también se rechaza', () => {
  const muchos = [];
  for (let i = 0; i < 50; i += 1) muchos.push({ x: 10 + i, y: 20 + i });
  const tarea = Object.assign(grabadaTask(), { tapSequence: muchos });

  assert.throws(
    () => effective(settingsValidos(), grabadaValida({ tapAt: undefined }), tarea),
    /pasos/,
    'cincuenta pasos a ciegas desde una task embebida es el dedo fantasma que el repo evita'
  );
});

test('effective: un `null` en mitad de la secuencia de la capa task también se rechaza', () => {
  const tarea = Object.assign(grabadaTask(), {
    tapSequence: [{ x: 10, y: 20 }, null, { x: 30, y: 40 }],
  });

  assert.throws(
    () => effective(settingsValidos(), grabadaValida({ tapAt: undefined }), tarea),
    /null/,
    'solo el primer paso puede pulsar el punto del match: los siguientes son ciegos'
  );
});

test('effective: el rechazo nombra las dos capas que declaran cada campo', () => {
  const tarea = Object.assign(grabadaTask(), { tapSequence: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
  try {
    effective(settingsValidos(), grabadaValida({ tapAt: { x: 5, y: 6 } }), tarea);
    assert.fail('se esperaba que lanzara');
  } catch (error) {
    const dicho = error.errors.join('\n');
    assert.ok(dicho.indexOf('tapAt (capa target)') !== -1, dicho);
    assert.ok(dicho.indexOf('tapSequence (capa task)') !== -1, dicho);
  }
});

test('effective: tapAt null junto a una secuencia también se rechaza', () => {
  // `tapAt: null` es una declaración con significado propio, no una ausencia.
  // Admitirla junto a la secuencia dejaría la puerta a medio cerrar, igual que
  // admitir `fallback` con `enabled: false`.
  const tarea = Object.assign(grabadaTask(), { tapSequence: [{ x: 1, y: 2 }, { x: 3, y: 4 }] });
  assert.throws(
    () => effective(settingsValidos(), grabadaValida({ tapAt: null }), tarea),
    /excluyentes/
  );
});

test('effective: una secuencia declarada en la task sola (sin tapAt) compone', () => {
  const entrada = grabadaValida({ tapAt: undefined });
  const tarea = Object.assign(grabadaTask(), { tapSequence: [null, { x: 3, y: 4 }] });
  const cfg = effective(settingsValidos(), entrada, tarea);
  assert.deepEqual(cfg.tapSteps, [pasoDelMatch(800), { point: { x: 3, y: 4 }, waitMs: 800 }]);
});

test('effective: tapSequence declarada pero no lista → rechazo, no un tap inventado', () => {
  // Sin esto, `normalizarTapSteps` caería por la rama de `tapAt` y devolvería
  // UN paso al punto del match: un tap que nadie declaró, y en la capa que
  // `validate` no revisa.
  ['x', 42, {}, true].forEach((valor) => {
    const tarea = Object.assign(grabadaTask(), { tapSequence: valor });
    assert.throws(
      () => effective(settingsValidos(), grabadaValida({ tapAt: undefined }), tarea),
      /tapSequence \(capa task\) debe ser una lista/,
      String(valor)
    );
  });
});
