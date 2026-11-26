'use strict';

// La forma del gesto del joystick se MIDIÓ en el móvil (tools/sonda-caminar.js,
// 2026-11-26): llevar el dedo al borde rápido y mantenerlo anda; arrastrarlo
// despacio todo el paso, no. `gesture` reparte el tiempo por longitud de
// camino, así que lo que se prueba es esa proporción.

const test = require('node:test');
const assert = require('node:assert/strict');
const { trazoDeJoystick } = require('../src/core/joystick-trazo.js');

function longitud(puntos) {
  let total = 0;
  for (let k = 1; k < puntos.length; k += 1) {
    total += Math.hypot(puntos[k][0] - puntos[k - 1][0], puntos[k][1] - puntos[k - 1][1]);
  }
  return total;
}

test('llega al borde en la rampa pedida y se queda allí el resto del paso', () => {
  const t = trazoDeJoystick({ x: 367, y: 781 }, { dx: 0, dy: -1 }, 130, 600, 100);
  assert.equal(t.ms, 600);
  assert.deepEqual(t.puntos.slice(0, 2), [[367, 781], [367, 651]]);
  const hastaBorde = (longitud(t.puntos.slice(0, 2)) / longitud(t.puntos)) * t.ms;
  assert.ok(Math.abs(hastaBorde - 100) < 5, `llega al borde a los ${hastaBorde} ms`);
  t.puntos.slice(1).forEach((p) => assert.ok(Math.hypot(p[0] - 367, p[1] - 651) <= 2));
});

test('una diagonal se normaliza: el borde queda a un radio del centro', () => {
  const t = trazoDeJoystick({ x: 367, y: 781 }, { dx: 1, dy: 1 }, 130, 300, 100);
  const borde = t.puntos[1];
  assert.ok(Math.abs(Math.hypot(borde[0] - 367, borde[1] - 781) - 130) <= 1);
});

test('si el paso es más corto que la rampa, solo hay ida: no se inventa tiempo', () => {
  const t = trazoDeJoystick({ x: 0, y: 0 }, { dx: 1, dy: 0 }, 100, 80, 100);
  assert.equal(t.ms, 80);
  assert.deepEqual(t.puntos, [[0, 0], [100, 0]]);
});

test('sin rampa (ajuste olvidado) falla a la vista en vez de volver al arrastre que no anda', () => {
  assert.throws(() => trazoDeJoystick({ x: 0, y: 0 }, { dx: 1, dy: 0 }, 100, 600, undefined), /llegadaMs/);
  assert.throws(() => trazoDeJoystick({ x: 0, y: 0 }, { dx: 0, dy: 0 }, 100, 600, 100), /dir/);
});
