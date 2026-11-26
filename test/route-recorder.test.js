'use strict';

// El grabador de rutas es un reducer puro: aquí se conduce con eventos, igual
// que el grabador de automatizaciones. Cada caso afirma lo que el owner ve
// (la línea de estado, qué se guarda) y no la forma interna del state.

const test = require('node:test');
const assert = require('node:assert/strict');
const recorder = require('../src/core/route-recorder.js');
const settings = require('../src/config/settings.js');

const NORTE = { dx: 0, dy: -1 };
const ESTE = { dx: 1, dy: 0 };

// El state se congela en profundidad: un reducer que muta su entrada rompería
// aquí y no en un móvil.
function congelar(valor) {
  if (valor && typeof valor === 'object' && !Object.isFrozen(valor)) {
    Object.freeze(valor);
    Object.keys(valor).forEach((k) => { congelar(valor[k]); });
  }
  return valor;
}

// Aplica una lista de eventos y devuelve el state final y todos los efectos.
function conducir(eventos, inicial) {
  let state = congelar(inicial || recorder.init(settings));
  const efectos = [];
  eventos.forEach((evento) => {
    const salida = recorder.step(state, evento);
    state = congelar(salida.state);
    salida.effects.forEach((e) => { efectos.push(e); });
  });
  return { state: state, efectos: efectos };
}

// Una flecha completa: la pulsación y el resultado del gesto.
function paso(dir, ok) {
  return [{ type: 'ARROW', dir: dir }, { type: 'WALKED', ok: ok !== false, dir: dir, ms: 600 }];
}

function estados(efectos) {
  return efectos.filter((e) => e.type === 'STATUS').map((e) => e.text);
}

test('arranca grabando, sin pasos, con la duración por defecto de los ajustes', () => {
  const state = recorder.init(settings);
  assert.equal(state.phase, 'RECORDING');
  assert.deepEqual(state.steps, []);
  assert.equal(state.ms, settings.routeDefaultStepMs);
  assert.deepEqual(state.durations, [300, 600, 1000]);
});

test('una flecha emite UN WALK con la duración elegida y solo apunta el paso cuando el gesto se dio', () => {
  const a = conducir([{ type: 'DURATION', ms: 1000 }, { type: 'ARROW', dir: NORTE }]);
  assert.deepEqual(a.efectos.filter((e) => e.type === 'WALK'), [{ type: 'WALK', dir: NORTE, ms: 1000 }]);
  assert.equal(a.state.steps.length, 0, 'mientras camina, el paso aún no está apuntado');

  const b = conducir([{ type: 'WALKED', ok: true, dir: NORTE, ms: 1000 }], a.state);
  assert.deepEqual(b.state.steps, [{ dir: NORTE, ms: 1000 }]);
  assert.deepEqual(estados(b.efectos), ['1 paso · 1000 ms']);
});

test('si el gesto no se ejecutó (🛡 o flujo) el paso NO se apunta y se dice por qué', () => {
  const r = conducir(paso(NORTE, false));
  assert.equal(r.state.steps.length, 0);
  assert.equal(r.state.phase, 'RECORDING');
  assert.match(estados(r.efectos).pop(), /No se movió/);
});

test('con el personaje caminando, otra flecha, guardar o probar no hacen nada', () => {
  const caminando = conducir([{ type: 'ARROW', dir: NORTE }]).state;
  ['ARROW', 'SAVE', 'PLAY', 'DURATION'].forEach((tipo) => {
    const s = recorder.step(caminando, { type: tipo, dir: ESTE, ms: 300 });
    assert.equal(s.state, caminando, tipo);
    assert.deepEqual(s.effects, [], tipo);
  });
});

test('solo hay ocho direcciones: un dir nulo o fuera de la rejilla se ignora', () => {
  const inicial = recorder.init(settings);
  [{ dx: 0, dy: 0 }, { dx: 2, dy: 0 }, { dx: 0.5, dy: 1 }, null, undefined, 'norte'].forEach((dir) => {
    const s = recorder.step(inicial, { type: 'ARROW', dir: dir });
    assert.deepEqual(s.effects, [], JSON.stringify(dir));
    assert.equal(s.state.phase, 'RECORDING');
  });
});

test('una duración que el panel no ofrece se ignora', () => {
  const s = recorder.step(recorder.init(settings), { type: 'DURATION', ms: 450 });
  assert.equal(s.state.ms, settings.routeDefaultStepMs);
  assert.deepEqual(s.effects, []);
});

test('una ruta vacía no se guarda ni pregunta el nombre, ni se prueba', () => {
  const guardar = recorder.step(recorder.init(settings), { type: 'SAVE' });
  assert.deepEqual(guardar.effects, [{ type: 'STATUS', text: 'Ruta vacía: pulsa una flecha' }]);
  assert.equal(guardar.state.phase, 'RECORDING');
  const probar = recorder.step(recorder.init(settings), { type: 'PLAY' });
  assert.deepEqual(probar.effects, [{ type: 'STATUS', text: 'Ruta vacía: pulsa una flecha' }]);
});

test('guardar pide el nombre y escribe la ruta con un id seguro para nombre de fichero', () => {
  const grabada = conducir([].concat(paso(NORTE), paso(ESTE), [{ type: 'SAVE' }]));
  assert.deepEqual(grabada.efectos.filter((e) => e.type === 'ASK_NAME'), [{ type: 'ASK_NAME' }]);

  const r = conducir([{ type: 'NAME', text: '  Aparición → Fundición ', existing: [] }], grabada.state);
  const guardado = r.efectos.filter((e) => e.type === 'SAVE_ROUTE');
  assert.equal(guardado.length, 1);
  assert.deepEqual(guardado[0].route, {
    id: 'aparicion-fundicion',
    title: 'Aparición → Fundición',
    steps: [{ dir: NORTE, ms: 600 }, { dir: ESTE, ms: 600 }],
  });

  const fin = conducir([{ type: 'SAVED', ok: true }], r.state);
  assert.equal(fin.state.phase, 'DONE');
  assert.deepEqual(fin.efectos.map((e) => e.type), ['STATUS', 'CLOSE']);
  assert.match(estados(fin.efectos)[0], /guardada: 2 pasos/);
});

test('un nombre que no es un fichero no escapa de data/routes', () => {
  const grabada = conducir([].concat(paso(NORTE), [{ type: 'SAVE' }])).state;
  ['../../etc/passwd', 'a/b', '..'].forEach((texto) => {
    const r = conducir([{ type: 'NAME', text: texto, existing: [] }], grabada);
    const guardado = r.efectos.filter((e) => e.type === 'SAVE_ROUTE');
    guardado.forEach((g) => { assert.match(g.route.id, /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/, texto); });
  });
});

test('un nombre vacío, cancelado o sin letras vuelve a grabar CON los pasos', () => {
  const grabada = conducir([].concat(paso(NORTE), [{ type: 'SAVE' }])).state;
  [null, undefined, '', '   ', '!!!', '---'].forEach((texto) => {
    const r = conducir([{ type: 'NAME', text: texto, existing: [] }], grabada);
    assert.equal(r.state.phase, 'RECORDING', JSON.stringify(texto));
    assert.equal(r.state.steps.length, 1, 'los pasos siguen');
    assert.equal(r.efectos.filter((e) => e.type === 'SAVE_ROUTE').length, 0);
  });
});

test('un id que ya existe en disco se confirma antes de sobrescribir', () => {
  const grabada = conducir([].concat(paso(NORTE), [{ type: 'SAVE' }])).state;
  const pregunta = conducir([{ type: 'NAME', text: 'Fundición', existing: ['fundicion'] }], grabada);
  assert.deepEqual(pregunta.efectos, [{ type: 'CONFIRM_REPLACE', id: 'fundicion' }]);
  assert.equal(pregunta.state.phase, 'CONFIRMING');

  const si = conducir([{ type: 'REPLACE', yes: true }], pregunta.state);
  assert.equal(si.efectos.filter((e) => e.type === 'SAVE_ROUTE').length, 1);

  const no = conducir([{ type: 'REPLACE', yes: false }], pregunta.state);
  assert.equal(no.efectos.filter((e) => e.type === 'SAVE_ROUTE').length, 0);
  assert.equal(no.state.phase, 'RECORDING');
  assert.equal(no.state.steps.length, 1);
});

test('si el disco falla, la grabación sigue en pie y se puede reintentar', () => {
  const guardando = conducir([].concat(paso(NORTE), [{ type: 'SAVE' }, { type: 'NAME', text: 'x1', existing: [] }]));
  const r = conducir([{ type: 'SAVED', ok: false }], guardando.state);
  assert.equal(r.state.phase, 'RECORDING');
  assert.equal(r.state.steps.length, 1);
  assert.equal(r.efectos.filter((e) => e.type === 'CLOSE').length, 0, 'no se cierra: se perdería la ruta');
});

test('cancelar descarta la ruta y cierra el panel', () => {
  const r = conducir([].concat(paso(NORTE), paso(ESTE), [{ type: 'CANCEL' }]));
  assert.equal(r.state.phase, 'CANCELLED');
  assert.deepEqual(r.efectos.slice(-2), [{ type: 'STATUS', text: 'Ruta descartada' }, { type: 'CLOSE' }]);
  assert.equal(r.efectos.filter((e) => e.type === 'SAVE_ROUTE').length, 0);
});

test('probar reproduce todos los pasos desde el principio y vuelve a grabar', () => {
  const grabada = conducir([].concat(paso(NORTE), paso(ESTE))).state;
  const r = conducir([{ type: 'PLAY' }], grabada);
  assert.deepEqual(r.efectos.filter((e) => e.type === 'PLAY')[0].steps,
    [{ dir: NORTE, ms: 600 }, { dir: ESTE, ms: 600 }]);
  assert.equal(r.state.phase, 'PLAYING');

  const fin = conducir([{ type: 'PLAYED', ok: true, played: 2 }], r.state);
  assert.equal(fin.state.phase, 'RECORDING');
  assert.deepEqual(estados(fin.efectos), ['Prueba terminada']);
  assert.equal(fin.state.steps.length, 2, 'probar no cambia la ruta');
});

test('■ y Cancelar paran una prueba en marcha, pero ■ no descarta una grabación', () => {
  const probando = conducir([].concat(paso(NORTE), [{ type: 'PLAY' }])).state;
  assert.deepEqual(recorder.step(probando, { type: 'STOP' }).effects, [{ type: 'STOP_PLAY' }]);
  assert.deepEqual(recorder.step(probando, { type: 'CANCEL' }).effects, [{ type: 'STOP_PLAY' }]);

  const fin = conducir([{ type: 'PLAYED', ok: false, played: 0 }], probando);
  assert.match(estados(fin.efectos)[0], /Prueba parada: paso 0 de 1/);

  const grabando = conducir(paso(NORTE)).state;
  const stop = recorder.step(grabando, { type: 'STOP' });
  assert.equal(stop.state, grabando);
  assert.deepEqual(stop.effects, []);
});

test('un estado terminal absorbe todo', () => {
  const hecho = conducir([{ type: 'CANCEL' }]).state;
  ['ARROW', 'SAVE', 'PLAY', 'CANCEL', 'STOP'].forEach((tipo) => {
    const s = recorder.step(hecho, { type: tipo, dir: NORTE });
    assert.equal(s.state, hecho);
    assert.deepEqual(s.effects, []);
  });
});
