'use strict';

// El atlas que embarca el repo (`data/atlas/pantallas/`), no fixtures: valida
// entero, cada pantalla cita ficheros de origen que existen, y lo que el
// índice y las fichas de `docs/atlas/` prometen está en los datos.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const targets = require('../src/config/targets');
const { validate } = require('../src/core/atlas-validate');

const RAIZ = path.join(__dirname, '..');
const DIR_DATOS = path.join(RAIZ, 'data', 'atlas', 'pantallas');
const DIR_DOCS = path.join(RAIZ, 'docs', 'atlas');

const FICHEROS = fs.readdirSync(DIR_DATOS).filter((f) => f.endsWith('.json')).sort();
const PANTALLAS = FICHEROS.map((f) => JSON.parse(fs.readFileSync(path.join(DIR_DATOS, f), 'utf8')));
const MOVIL = PANTALLAS.filter((p) => p.origen === 'movil');
const WEB = PANTALLAS.filter((p) => p.origen === 'web');

function fuentesDe(pantalla) {
  const todas = pantalla.fuente.slice();
  pantalla.elementos.forEach((e) => (e.fuente || []).forEach((f) => todas.push(f)));
  return todas;
}

test('el atlas del repo valida entero', () => {
  const r = validate(PANTALLAS, Object.keys(targets));
  assert.deepEqual(r, { ok: true });
});

test('cada pantalla vive en <id>.json', () => {
  PANTALLAS.forEach((p, i) => assert.equal(FICHEROS[i], p.id + '.json'));
});

test('hay pantallas de los dos orígenes', () => {
  assert.ok(MOVIL.length >= 6, 'pantallas del móvil: ' + MOVIL.length);
  assert.ok(WEB.length >= 1, 'pantallas de la web: ' + WEB.length);
});

test('todo fichero citado en una fuente existe', () => {
  PANTALLAS.forEach((p) => {
    fuentesDe(p).forEach((f) => {
      assert.ok(fs.existsSync(path.join(RAIZ, f)), p.id + ' cita ' + f + ', que no existe');
    });
  });
});

test('las pantallas del móvil se reconocen; las de la web no inventan regiones', () => {
  MOVIL.forEach((p) => assert.ok(p.reconocer.length > 0, p.id + ' (movil) sin reconocedor'));
  WEB.forEach((p) => {
    assert.deepEqual(p.reconocer, [], p.id + ' (web) no puede traer reconocedor sin medir');
    p.elementos.forEach((e) => {
      assert.equal(e.region, undefined, p.id + '.' + e.id + ' (web) con región inventada');
      assert.equal(e.accion, undefined, p.id + '.' + e.id + ' (web) con acción inventada');
    });
  });
});

test('los peligros conocidos siguen marcados', () => {
  const peligroso = (pantalla, elemento) => {
    const p = PANTALLAS.find((x) => x.id === pantalla);
    const e = p.elementos.find((x) => x.id === elemento);
    assert.ok(e && e.peligro, pantalla + '.' + elemento + ' debe llevar peligro');
    assert.equal(e.accion, undefined);
  };
  peligroso('panel-estacion', 'acelerar');
  peligroso('ahumadero', 'acelerar');
  peligroso('campamento-hud', 'arena-pvp');
  peligroso('campamento-hud', 'minimapa');
  peligroso('muerte-revivir', 'revivir-oro');
  peligroso('muerte-revivir', 'revivir-anuncio');
});

test('las coordenadas medidas en el móvil siguen donde se midieron', () => {
  const tap = (pantalla, elemento) => {
    const p = PANTALLAS.find((x) => x.id === pantalla);
    return p.elementos.find((x) => x.id === elemento).accion.at;
  };
  assert.deepEqual(tap('panel-estacion', 'cerrar'), { x: 2251, y: 61 });
  assert.deepEqual(tap('panel-estacion', 'crear'), { x: 1805, y: 983 });
  assert.deepEqual(tap('campamento-hud', 'mano'), { x: 1728, y: 815 });
  // El ahumadero repite los dos toques de su target `craft-and-close-smoker`.
  const secuencia = targets['craft-and-close-smoker'].tapSequence;
  assert.deepEqual(tap('ahumadero', 'crear'), { x: secuencia[0].x, y: secuencia[0].y });
  assert.deepEqual(tap('ahumadero', 'cerrar'), { x: secuencia[1].x, y: secuencia[1].y });
});

test('el reconocedor por plantilla del ahumadero es el de targets.js', () => {
  const p = PANTALLAS.find((x) => x.id === 'ahumadero');
  const plantilla = p.reconocer.find((r) => r.kind === 'template');
  assert.equal(plantilla.target, 'craft-and-close-smoker');
  const texto = p.reconocer.find((r) => r.kind === 'text');
  assert.deepEqual(texto.region, targets['craft-and-close-smoker'].region);
});

test('el índice nombra todas las pantallas y enlaza una ficha por cada una del móvil', () => {
  const indice = fs.readFileSync(path.join(DIR_DOCS, 'README.md'), 'utf8');
  PANTALLAS.forEach((p) => assert.ok(indice.includes('`' + p.id + '`'), 'el índice no nombra ' + p.id));
  MOVIL.forEach((p) => assert.ok(indice.includes('(' + p.id + '.md)'), 'el índice no enlaza la ficha de ' + p.id));
});

test('hay ficha para cada pantalla del móvil, ninguna para la web, y cita todos sus elementos', () => {
  const fichas = fs.readdirSync(DIR_DOCS).filter((f) => f.endsWith('.md') && f !== 'README.md').sort();
  assert.deepEqual(fichas, MOVIL.map((p) => p.id + '.md').sort());
  MOVIL.forEach((p) => {
    const ficha = fs.readFileSync(path.join(DIR_DOCS, p.id + '.md'), 'utf8');
    p.elementos.forEach((e) => assert.ok(ficha.includes('`' + e.id + '`'), p.id + ': la ficha no cita ' + e.id));
  });
});
