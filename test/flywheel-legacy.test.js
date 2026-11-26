'use strict';

// Todo lo heredado de flywheel vive en `docs/flywheel-legacy/` y lleva la marca
// de origen en su primera línea, para que nunca se confunda con lo escrito con
// pstack. Un fichero nuevo aquí sin la marca, o con ella fuera de esta carpeta,
// es mezclar los dos procesos.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const LEGADO = path.join(RAIZ, 'docs', 'flywheel-legacy');
const MARCA = '<!-- origen: flywheel-legacy -->';

function markdowns(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const ruta = path.join(dir, e.name);
    if (e.isDirectory()) return markdowns(ruta);
    return e.name.endsWith('.md') ? [ruta] : [];
  });
}

test('cada fichero del legado flywheel lleva la marca de origen en la primera línea', () => {
  const sinMarca = markdowns(LEGADO)
    .filter((f) => fs.readFileSync(f, 'utf8').split('\n')[0] !== MARCA)
    .map((f) => path.relative(RAIZ, f));
  assert.deepEqual(sinMarca, []);
});

test('la marca de origen no aparece fuera de docs/flywheel-legacy', () => {
  const fuera = markdowns(path.join(RAIZ, 'docs'))
    .filter((f) => !f.startsWith(LEGADO + path.sep))
    .filter((f) => fs.readFileSync(f, 'utf8').includes(MARCA))
    .map((f) => path.relative(RAIZ, f));
  assert.deepEqual(fuera, []);
});
