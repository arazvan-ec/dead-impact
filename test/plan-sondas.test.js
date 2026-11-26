'use strict';

// Regla de CLAUDE.md §Ciclo de desarrollo: la premisa de una funcionalidad se
// mide en el móvil con una sonda ANTES de escribir su código. Un PR de un plan
// que aún no ha empezado (ninguna casilla marcada) tiene que decir qué sonda
// prueba su premisa, en una casilla `Sonda:`. Así una sesión nueva no puede
// arrancar un PR sin saber qué medir primero.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const DIR_PLANES = path.join(__dirname, '..', 'docs', 'plans');

function seccionesPR(texto) {
  const partes = texto.split(/^(?=### PR-)/m).filter((p) => p.startsWith('### PR-'));
  return partes.map((p) => {
    const fin = p.search(/^#{2,3} (?!PR-)/m);
    return fin === -1 ? p : p.slice(0, fin);
  });
}

test('cada PR sin empezar de un plan dice qué sonda mide su premisa', () => {
  const sinSonda = [];
  fs.readdirSync(DIR_PLANES).filter((f) => f.endsWith('.md')).forEach((f) => {
    seccionesPR(fs.readFileSync(path.join(DIR_PLANES, f), 'utf8')).forEach((seccion) => {
      const empezado = /^\s*- \[x\]/m.test(seccion);
      const tieneSonda = /^\s*- \[[ x]\] Sonda:/m.test(seccion);
      if (!empezado && !tieneSonda) sinSonda.push(`${f}: ${seccion.split('\n')[0]}`);
    });
  });
  assert.deepEqual(sinSonda, [], `PRs sin casilla «Sonda:» (CLAUDE.md §Ciclo de desarrollo):\n${sinSonda.join('\n')}`);
});
