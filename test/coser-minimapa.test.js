'use strict';

// La herramienta de coser (`tools/offline/coser-minimapa.py`) corre en el
// ordenador, no en el móvil, pero de ella sale el mapa en el que el móvil se
// localizará. Su autoprueba cose una espiral sintética con la verdad conocida;
// aquí se exige que acierte. Un píxel de más por enlace (el error que tuvo)
// son ~50 px al final de una exploración.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const HERRAMIENTA = path.join(__dirname, '..', 'tools', 'offline', 'coser-minimapa.py');

function hayPythonConPil() {
  const r = spawnSync('python3', ['-I', '-c', 'import numpy, PIL'], { encoding: 'utf8' });
  return r.status === 0;
}

test('coser-minimapa acierta la posición final de una espiral sintética (±1,5 px)', { skip: !hayPythonConPil() && 'sin python3 con numpy y PIL' }, () => {
  const r = spawnSync('python3', ['-I', HERRAMIENTA, '--autoprueba'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /autoprueba: final/);
});
