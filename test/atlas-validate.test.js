'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { validate, validatePantalla, DESCONOCIDA } = require('../src/core/atlas-validate');

const TARGETS = new Set(['smoker']);

function pantalla(cambios) {
  const base = {
    id: 'panel',
    nombre: 'Panel',
    origen: 'movil',
    fuente: ['docs/research/campamento-video.md'],
    reconocer: [{ kind: 'text', text: 'PANEL', region: [10, 20, 300, 60] }],
    elementos: [
      { id: 'cerrar', que: 'Cierra', region: [2239, 43, 33, 33], accion: { kind: 'tap', at: { x: 2255, y: 59 } } },
      { id: 'acelerar', que: 'Gasta gemas', peligro: 'Gasta gemas.' },
    ],
    transiciones: [{ elemento: 'cerrar', lleva_a: 'hud' }],
  };
  return Object.assign(base, cambios || {});
}

function hud() {
  return pantalla({ id: 'hud', transiciones: [] });
}

function erroresDe(p, targets) {
  const r = validatePantalla(p, targets === undefined ? TARGETS : targets);
  assert.equal(r.ok, false, 'debía rechazarse');
  return r.errors.join('\n');
}

function erroresAtlas(lista) {
  const r = validate(lista, TARGETS);
  assert.equal(r.ok, false, 'debía rechazarse');
  return r.errors.join('\n');
}

test('una pantalla bien formada pasa, con Set y con array de targets', () => {
  assert.deepEqual(validatePantalla(pantalla(), TARGETS), { ok: true });
  assert.deepEqual(validatePantalla(pantalla(), ['smoker']), { ok: true });
});

test('un atlas bien formado pasa', () => {
  assert.deepEqual(validate([pantalla(), hud()], TARGETS), { ok: true });
});

test('rechaza lo que no es una pantalla ni un atlas', () => {
  assert.match(erroresDe(null), /debe ser un objeto/);
  assert.match(erroresDe([]), /debe ser un objeto/);
  assert.match(erroresAtlas({}), /lista de pantallas/);
});

test('rechaza un id que no sea kebab-case o que se salga del directorio', () => {
  ['', 'Panel', '../panel', 'a/b', '-a', 'a-', 'a'.repeat(41), 7].forEach((id) => {
    assert.match(erroresDe(pantalla({ id: id })), /pantalla\.id/, 'id ' + id);
  });
});

test('rechaza un nombre vacío y un nombre_es vacío', () => {
  assert.match(erroresDe(pantalla({ nombre: '' })), /pantalla\.nombre /);
  assert.match(erroresDe(pantalla({ nombre_es: '' })), /nombre_es/);
});

test('rechaza un origen que no sea movil ni web', () => {
  assert.match(erroresDe(pantalla({ origen: 'video' })), /pantalla\.origen/);
});

test('rechaza una pantalla sin fuente o con una fuente vacía', () => {
  const sin = pantalla();
  delete sin.fuente;
  assert.match(erroresDe(sin), /fuente/);
  assert.match(erroresDe(pantalla({ fuente: [] })), /fuente/);
  assert.match(erroresDe(pantalla({ fuente: [''] })), /fuente/);
});

test('rechaza una clave desconocida (un typo no se cuela)', () => {
  assert.match(erroresDe(pantalla({ reconocimiento: [] })), /clave desconocida "reconocimiento"/);
  const p = pantalla();
  p.elementos[0].regon = [0, 0, 1, 1];
  assert.match(erroresDe(p), /clave desconocida "regon"/);
  const q = pantalla();
  q.transiciones[0].destino = 'hud';
  assert.match(erroresDe(q), /clave desconocida "destino"/);
});

test('rechaza un reconocedor con kind inválido, y features, que el atlas no usa', () => {
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'ocr' }] })), /reconocer\[0\]: kind/);
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'features', target: 'smoker' }] })), /kind/);
  assert.match(erroresDe(pantalla({ reconocer: 'x' })), /pantalla\.reconocer/);
});

test('un reconocedor always y uno template conocido pasan', () => {
  const r = validatePantalla(pantalla({ reconocer: [{ kind: 'always' }, { kind: 'template', target: 'smoker' }] }), TARGETS);
  assert.deepEqual(r, { ok: true });
});

test('rechaza un template a un target desconocido, o sin targets conocidos', () => {
  const p = pantalla({ reconocer: [{ kind: 'template', target: 'fantasma' }] });
  assert.match(erroresDe(p), /target "fantasma" no es un target conocido/);
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'template', target: 'smoker' }] }), []), /no es un target conocido/);
  const sinArgumento = validatePantalla(pantalla({ reconocer: [{ kind: 'template', target: 'smoker' }] }));
  assert.equal(sinArgumento.ok, false);
});

test('rechaza un text sin texto o con la región mal formada', () => {
  const region = [10, 20, 300, 60];
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'text', text: '', region: region }] })), /text debe ser/);
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'text', text: 'X' }] })), /region debe ser/);
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'text', text: 'X', region: [1, 2, 3] }] })), /region debe ser/);
  assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'text', text: 'X', region: [1, 2, 3, 'a'] }] })), /region debe ser/);
});

test('rechaza una región fuera de 2316x1080, vacía o negativa', () => {
  [[2300, 0, 100, 50], [0, 1070, 50, 20], [-1, 0, 10, 10], [0, 0, 0, 10], [0, 0, 10, -5], [0, 0, NaN, 5]].forEach((region) => {
    assert.match(erroresDe(pantalla({ reconocer: [{ kind: 'text', text: 'X', region: region }] })), /region/, JSON.stringify(region));
    const p = pantalla();
    p.elementos[0].region = region;
    assert.match(erroresDe(p), /region/, JSON.stringify(region));
  });
});

test('una región que toca justo el borde de la pantalla pasa', () => {
  const p = pantalla({ reconocer: [{ kind: 'text', text: 'X', region: [2216, 980, 100, 100] }] });
  assert.deepEqual(validatePantalla(p, TARGETS), { ok: true });
});

test('reconocer vacío solo vale con nota', () => {
  assert.match(erroresDe(pantalla({ reconocer: [] })), /necesita una nota/);
  assert.deepEqual(validatePantalla(pantalla({ reconocer: [], nota: 'aún sin recorte del móvil' }), TARGETS), { ok: true });
  assert.match(erroresDe(pantalla({ reconocer: [], nota: '' })), /nota/);
});

test('rechaza elementos mal formados', () => {
  assert.match(erroresDe(pantalla({ elementos: {} })), /pantalla\.elementos/);
  const sinQue = pantalla();
  sinQue.elementos[0].que = '';
  assert.match(erroresDe(sinQue), /que debe ser/);
  const idMalo = pantalla();
  idMalo.elementos[0].id = 'Cerrar Ya';
  assert.match(erroresDe(idMalo), /id debe ser kebab-case/);
  assert.match(erroresDe(pantalla({ elementos: [7] })), /debe ser un objeto/);
});

test('rechaza un id de elemento repetido', () => {
  const p = pantalla();
  p.elementos.push({ id: 'cerrar', que: 'otro' });
  assert.match(erroresDe(p), /id "cerrar" repetido/);
});

test('rechaza acciones inválidas', () => {
  const casos = [
    [{ kind: 'swipe' }, /accion\.kind/],
    [{ kind: 'tap' }, /accion\.at/],
    [{ kind: 'tap', at: { x: 5 } }, /accion\.at/],
    [{ kind: 'tap', at: { x: 3000, y: 5 } }, /accion\.at/],
    [{ kind: 'tap', at: { x: 5, y: -1 } }, /accion\.at/],
    [{ kind: 'tap', at: 'match' }, /necesita region/],
  ];
  casos.forEach((caso) => {
    const p = pantalla();
    delete p.elementos[0].region;
    p.elementos[0].accion = caso[0];
    assert.match(erroresDe(p), caso[1], JSON.stringify(caso[0]));
  });
});

test('tap at match vale si el elemento tiene región; none y back valen', () => {
  const p = pantalla();
  p.elementos[0].accion = { kind: 'tap', at: 'match' };
  assert.deepEqual(validatePantalla(p, TARGETS), { ok: true });
  p.elementos[0].accion = { kind: 'back' };
  assert.deepEqual(validatePantalla(p, TARGETS), { ok: true });
  p.elementos[0].accion = { kind: 'none' };
  assert.deepEqual(validatePantalla(p, TARGETS), { ok: true });
});

test('rechaza un peligro vacío, y un elemento peligroso con acción', () => {
  const vacio = pantalla();
  vacio.elementos[1].peligro = '';
  assert.match(erroresDe(vacio), /peligro debe ser/);
  assert.match(erroresDe(pantalla({ peligro: '' })), /pantalla\.peligro/);
  const conAccion = pantalla();
  conAccion.elementos[1].accion = { kind: 'tap', at: { x: 5, y: 5 } };
  assert.match(erroresDe(conAccion), /con peligro no puede llevar accion/);
});

test('rechaza una fuente de elemento mal formada', () => {
  const p = pantalla();
  p.elementos[0].fuente = 'campamento-video.md';
  assert.match(erroresDe(p), /fuente/);
});

test('rechaza una transición desde un elemento que no existe', () => {
  const p = pantalla({ transiciones: [{ elemento: 'fantasma', lleva_a: 'hud' }] });
  assert.match(erroresDe(p), /elemento "fantasma" no existe/);
});

test('rechaza una transición sin destino o mal formada', () => {
  assert.match(erroresDe(pantalla({ transiciones: [{ elemento: 'cerrar' }] })), /lleva_a/);
  assert.match(erroresDe(pantalla({ transiciones: [{ elemento: 'cerrar', lleva_a: '' }] })), /lleva_a/);
  assert.match(erroresDe(pantalla({ transiciones: [null] })), /debe ser un objeto/);
  assert.match(erroresDe(pantalla({ transiciones: {} })), /pantalla\.transiciones/);
});

test('atlas: rechaza un id de pantalla repetido', () => {
  assert.match(erroresAtlas([hud(), hud()]), /"hud" repetido/);
});

test('atlas: rechaza un lleva_a a una pantalla que no existe', () => {
  assert.match(erroresAtlas([pantalla()]), /panel: lleva_a "hud" no es una pantalla del atlas/);
});

test('atlas: «desconocida» es un destino válido', () => {
  const p = pantalla({ transiciones: [{ elemento: 'cerrar', lleva_a: DESCONOCIDA }] });
  assert.deepEqual(validate([p], TARGETS), { ok: true });
  assert.equal(DESCONOCIDA, 'desconocida');
});

test('atlas: el error de una pantalla lleva su id', () => {
  const mala = pantalla({ id: 'mala', origen: 'video', transiciones: [] });
  assert.match(erroresAtlas([hud(), mala]), /mala: pantalla\.origen/);
});

test('atlas: una lista vacía es un atlas válido', () => {
  assert.deepEqual(validate([], TARGETS), { ok: true });
});
