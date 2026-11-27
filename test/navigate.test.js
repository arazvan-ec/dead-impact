'use strict';

// `src/core/navigate.js`: el planificador de «ir a». Se prueba con un mundo
// simulado (el personaje anda `ms / 32` px en la dirección ordenada, salvo que
// una pared se lo impida) y con observaciones escritas a mano.

const test = require('node:test');
const assert = require('node:assert/strict');
const navigate = require('../src/core/navigate');
const { navigate: CFG } = require('../src/config/settings');

const T0 = 1000;

function arrancar(destino) {
  return navigate.init(destino, CFG, T0);
}

function ve(x, y) {
  return { ok: true, x: x, y: y };
}

const NO_VE = { ok: false };

// Un paso con la posición dada; devuelve {state, action}.
function paso(estado, obs, ahora) {
  return navigate.step(estado, obs, ahora === undefined ? T0 : ahora);
}

// Mundo: `pared(x, y)` dice si una posición está bloqueada (el paso no se mueve).
// Anda `ms / msPerPx` px en la dirección ordenada, con el ruido que se le dé.
function mundo(inicio, opciones) {
  const op = opciones || {};
  const w = { pos: { x: inicio.x, y: inicio.y }, pasos: [], reloj: T0 };
  w.anda = function (accion) {
    const px = accion.ms / CFG.msPerPx;
    const nuevo = { x: w.pos.x + accion.dir.dx * px, y: w.pos.y + accion.dir.dy * px };
    w.pasos.push({ dir: accion.dir, ms: accion.ms, kind: accion.kind });
    if (op.pared && op.pared(nuevo, w.pos)) return;
    w.pos = nuevo;
  };
  w.observa = function () {
    const ruido = op.ruido || 0;
    return ve(Math.round((w.pos.x + ruido) * 10) / 10, Math.round(w.pos.y * 10) / 10);
  };
  return w;
}

// Corre el bucle completo contra el mundo y devuelve la parada.
function correr(w, destino, vueltasMax) {
  let estado = arrancar(destino);
  for (let i = 0; i < (vueltasMax || 500); i += 1) {
    const r = paso(estado, w.observa(), w.reloj);
    estado = r.state;
    if (r.action.type === 'STOP') return { stop: r.action, estado: estado, pasos: w.pasos };
    if (r.action.type === 'WALK') w.anda(r.action);
    w.reloj += r.action.ms || 0;
  }
  throw new Error('el bucle no acabó');
}

// --- dirección y duración -----------------------------------------------------

test('el rumbo es el vector normalizado hacia el sitio, con arriba = y negativa', () => {
  const r = paso(arrancar({ x: 0, y: -40 }), ve(0, 0));
  assert.equal(r.action.type, 'WALK');
  assert.ok(Math.abs(r.action.dir.dx) < 1e-9);
  assert.ok(Math.abs(r.action.dir.dy - -1) < 1e-9, 'el sitio está arriba: dy = -1');

  const diag = paso(arrancar({ x: 30, y: 40 }), ve(0, 0));
  assert.ok(Math.abs(diag.action.dir.dx - 0.6) < 1e-9);
  assert.ok(Math.abs(diag.action.dir.dy - 0.8) < 1e-9);
  assert.equal(Math.hypot(diag.action.dir.dx, diag.action.dir.dy).toFixed(9), '1.000000000');
});

test('la duración es dist × 32 ms/px acotada a [150, 600]', () => {
  const cuanto = (dist) => paso(arrancar({ x: dist, y: 0 }), ve(0, 0)).action.ms;
  assert.equal(cuanto(10), 320);
  assert.equal(cuanto(3), 150, 'muy cerca: el mínimo que mueve algo');
  assert.equal(cuanto(100), 600, 'muy lejos: el techo que deja parar a ■');
  assert.equal(cuanto(18.75), 600);
  assert.equal(cuanto(18.8), 600);
});

test('dirLabel nombra los ocho rumbos de pantalla', () => {
  const casos = [
    [{ dx: 0, dy: -1 }, 'arriba'], [{ dx: 0, dy: 1 }, 'abajo'],
    [{ dx: 1, dy: 0 }, 'derecha'], [{ dx: -1, dy: 0 }, 'izquierda'],
    [{ dx: 1, dy: -1 }, 'arriba-derecha'], [{ dx: -1, dy: -1 }, 'arriba-izquierda'],
    [{ dx: 1, dy: 1 }, 'abajo-derecha'], [{ dx: -1, dy: 1 }, 'abajo-izquierda'],
  ];
  casos.forEach(([dir, texto]) => { assert.equal(navigate.dirLabel(dir), texto); });
});

// --- llegada ------------------------------------------------------------------

test('llegado: a ≤ 2 px (inclusive) no anda, y a 2.1 px sí', () => {
  const justo = paso(arrancar({ x: 2, y: 0 }), ve(0, 0));
  assert.deepEqual([justo.action.type, justo.action.reason], ['STOP', 'llegado']);
  assert.equal(justo.state.phase, 'DONE');

  const diagonal = paso(arrancar({ x: 1.4, y: 1.4 }), ve(0, 0));
  assert.equal(diagonal.action.reason, 'llegado', 'la distancia es euclídea: 1.98 px');

  const fuera = paso(arrancar({ x: 2.1, y: 0 }), ve(0, 0));
  assert.equal(fuera.action.type, 'WALK');
});

test('llegado gana al límite de pasos y de tiempo', () => {
  let e = arrancar({ x: 0, y: 0 });
  e = Object.assign({}, e, { steps: CFG.maxSteps });
  assert.equal(paso(e, ve(1, 1), T0 + CFG.maxMs * 2).action.reason, 'llegado');
});

// --- bloqueado y perpendicular ------------------------------------------------

test('un paso que avanza menos del 30% de lo esperado cuenta como bloqueado y el siguiente va de lado', () => {
  const destino = { x: 0, y: -100 };
  const a = paso(arrancar(destino), ve(0, 0));
  assert.equal(a.action.kind, 'directo');
  assert.equal(a.action.ms, 600);
  // Esperado 18.75 px; 30% = 5.6 px. Anda 5 px: bloqueado.
  const b = paso(a.state, ve(0, -5));
  assert.equal(b.state.blocked, 1);
  assert.equal(b.action.kind, 'perpendicular');
  assert.ok(Math.abs(b.action.dir.dx - -1) < 1e-9 && Math.abs(b.action.dir.dy) < 1e-9,
    'primero a la izquierda del rumbo (que mira arriba): dx = -1');
});

test('el umbral del 30%: 5.7 px de 18.75 avanza, 5.5 px no', () => {
  const destino = { x: 0, y: -100 };
  const a = paso(arrancar(destino), ve(0, 0));
  assert.equal(paso(a.state, ve(0, -5.7)).state.blocked, 0);
  assert.equal(paso(a.state, ve(0, -5.5)).state.blocked, 1);
});

test('un paso corto (se esperan < 5 px) no se juzga: el ruido de ~1 px lo confundiría con un bloqueo', () => {
  const a = paso(arrancar({ x: 0, y: -4 }), ve(0, 0));
  assert.equal(a.action.ms, 150);
  assert.equal(paso(a.state, ve(0, 0)).state.blocked, 0, 'sin avance, pero 4.7 px esperados no se juzgan');
});

test('lo esperado sale de la duración del paso: uno de 200 ms espera 6.25 px y sí se juzga', () => {
  const a = paso(arrancar({ x: 0, y: -6.25 }), ve(0, 0));
  assert.equal(a.action.ms, 200);
  assert.equal(paso(a.state, ve(0, -1.9)).state.blocked, 0, '1.9 px ≥ 30% de 6.25');
  assert.equal(paso(a.state, ve(0, -1.8)).state.blocked, 1);
});

test('alterna izquierda y derecha: directo, izquierda, derecha y a la tercera atascado', () => {
  const destino = { x: 0, y: -100 };
  let r = paso(arrancar(destino), ve(0, 0));
  assert.equal(r.action.kind, 'directo');

  r = paso(r.state, ve(0, 0));
  assert.equal(r.action.kind, 'perpendicular');
  assert.equal(r.action.dir.dx, -1, 'izquierda');

  r = paso(r.state, ve(0, 0));
  assert.equal(r.action.kind, 'perpendicular');
  assert.equal(r.action.dir.dx, 1, 'derecha: la de la izquierda también se bloqueó');

  r = paso(r.state, ve(0, 0));
  assert.deepEqual([r.action.type, r.action.reason], ['STOP', 'atascado']);
});

test('izquierda y derecha son las del caminante: hacia la derecha, la izquierda es arriba', () => {
  let r = paso(arrancar({ x: 100, y: 0 }), ve(0, 0));
  r = paso(r.state, ve(0, 0));
  assert.equal(r.action.kind, 'perpendicular');
  assert.ok(Math.abs(r.action.dir.dx) < 1e-9 && Math.abs(r.action.dir.dy - -1) < 1e-9, 'izquierda = arriba');
});

test('un paso de lado que funciona reinicia los bloqueos y vuelve a intentar en directo', () => {
  const destino = { x: 0, y: -100 };
  let r = paso(arrancar(destino), ve(0, 0));
  r = paso(r.state, ve(0, 0));
  assert.equal(r.action.kind, 'perpendicular');
  // El de lado anda 18.75 px a la izquierda: éxito.
  r = paso(r.state, ve(-18.75, 0));
  assert.equal(r.state.blocked, 0);
  assert.equal(r.action.kind, 'directo');
  assert.ok(r.action.dir.dy < -0.9, 'otra vez hacia el sitio, recalculado desde donde está');
});

test('tras un lado que funcionó, un nuevo bloqueo sigue por ese mismo lado', () => {
  const destino = { x: 0, y: -100 };
  let r = paso(arrancar(destino), ve(0, 0));
  r = paso(r.state, ve(0, 0));
  r = paso(r.state, ve(-18.75, 0));
  assert.equal(r.action.kind, 'directo');
  r = paso(r.state, ve(-18.75, 0));
  assert.equal(r.action.kind, 'perpendicular');
  assert.ok(r.action.dir.dx < -0.9, 'la pared sigue a la derecha: se sigue bordeándola a la izquierda');
});

test('un paso exitoso entre dos bloqueados reinicia la cuenta: atascado son TRES SEGUIDOS', () => {
  const destino = { x: 0, y: -100 };
  let r = paso(arrancar(destino), ve(0, 0));
  r = paso(r.state, ve(0, 0));
  r = paso(r.state, ve(0, 0));
  assert.equal(r.state.blocked, 2);
  r = paso(r.state, ve(18, 0));
  assert.equal(r.state.blocked, 0);
  assert.equal(r.action.type, 'WALK');
});

test('el paso de lado se juzga en la dirección ordenada, no hacia el sitio', () => {
  const destino = { x: 0, y: -100 };
  let r = paso(arrancar(destino), ve(0, 0));
  r = paso(r.state, ve(0, 0));
  // Anda de lado la mitad de lo esperado y nada hacia el sitio: no es bloqueo.
  const lateral = r.action;
  assert.equal(lateral.kind, 'perpendicular');
  r = paso(r.state, ve(-9, 0));
  assert.equal(r.state.blocked, 0);
});

test('un paso que se mueve hacia atrás cuenta como bloqueado', () => {
  let r = paso(arrancar({ x: 0, y: -100 }), ve(0, 0));
  r = paso(r.state, ve(0, 8));
  assert.equal(r.state.blocked, 1);
});

// --- perdido ------------------------------------------------------------------

test('una localización fallida pide volver a mirar, sin andar', () => {
  const r = paso(arrancar({ x: 0, y: -50 }), NO_VE);
  assert.deepEqual(r.action, { type: 'RELOCALIZE' });
  assert.equal(r.state.lost, 1);
  assert.equal(r.state.steps, 0);
});

test('perdido: 3 localizaciones fallidas SEGUIDAS', () => {
  let r = paso(arrancar({ x: 0, y: -50 }), NO_VE);
  r = paso(r.state, NO_VE);
  assert.equal(r.action.type, 'RELOCALIZE');
  r = paso(r.state, NO_VE);
  assert.deepEqual([r.action.type, r.action.reason], ['STOP', 'perdido']);
});

test('una localización buena reinicia la cuenta de perdidas', () => {
  let r = paso(arrancar({ x: 0, y: -50 }), NO_VE);
  r = paso(r.state, NO_VE);
  r = paso(r.state, ve(0, 0));
  assert.equal(r.action.type, 'WALK');
  assert.equal(r.state.lost, 0);
  r = paso(r.state, NO_VE);
  r = paso(r.state, NO_VE);
  assert.equal(r.action.type, 'RELOCALIZE', 'otras dos no bastan: la racha empezó de cero');
});

test('un obs ausente o malformado es una localización fallida', () => {
  assert.equal(paso(arrancar({ x: 0, y: -50 }), undefined).action.type, 'RELOCALIZE');
  assert.equal(paso(arrancar({ x: 0, y: -50 }), { ok: false, reason: 'x' }).action.type, 'RELOCALIZE');
});

test('el bloqueo se juzga desde donde se ordenó el paso aunque una localización fallara entre medias', () => {
  let r = paso(arrancar({ x: 0, y: -100 }), ve(0, 0));
  r = paso(r.state, NO_VE);
  r = paso(r.state, ve(0, -18));
  assert.equal(r.state.blocked, 0, 'avanzó 18 px: no está bloqueado');
});

// --- límites ------------------------------------------------------------------

test('límite de pasos', () => {
  let e = arrancar({ x: 0, y: -5000 });
  let r;
  for (let i = 0; i < CFG.maxSteps; i += 1) {
    r = paso(e, ve(0, -18.75 * i), T0 + i);
    assert.equal(r.action.type, 'WALK', 'paso ' + i);
    e = r.state;
  }
  r = paso(e, ve(0, -18.75 * CFG.maxSteps), T0 + CFG.maxSteps);
  assert.deepEqual([r.action.type, r.action.reason], ['STOP', 'limite']);
  assert.match(r.action.message, new RegExp(String(CFG.maxSteps) + ' pasos'));
});

test('límite de tiempo', () => {
  const e = arrancar({ x: 0, y: -400 });
  assert.equal(paso(e, ve(0, 0), T0 + CFG.maxMs - 1).action.type, 'WALK');
  const r = paso(e, ve(0, 0), T0 + CFG.maxMs);
  assert.deepEqual([r.action.type, r.action.reason], ['STOP', 'limite']);
  assert.match(r.action.message, /tiempo/);
});

test('el límite de tiempo también corta una racha de localizaciones fallidas', () => {
  const r = paso(arrancar({ x: 0, y: -400 }), NO_VE, T0 + CFG.maxMs);
  assert.equal(r.action.reason, 'limite');
});

test('una máquina parada no revive', () => {
  const llegado = paso(arrancar({ x: 0, y: 0 }), ve(0, 0));
  const otra = paso(llegado.state, ve(50, 50));
  assert.deepEqual(otra.action, llegado.action);
  assert.equal(otra.state, llegado.state);
});

test('step no muta el estado que recibe', () => {
  const e = arrancar({ x: 0, y: -100 });
  const copia = JSON.stringify(e);
  paso(e, ve(0, 0));
  paso(e, NO_VE);
  assert.equal(JSON.stringify(e), copia);
});

// --- el bucle entero contra un mundo simulado ----------------------------------

test('mundo abierto: llega desde cualquier lado y con ruido de ±1 px', () => {
  [{ x: 0, y: 0 }, { x: 150, y: -120 }, { x: -200, y: 80 }, { x: 40, y: 200 }].forEach((inicio) => {
    const destino = { x: 23.5, y: -50 };
    const w = mundo(inicio, { ruido: 1 });
    const r = correr(w, destino);
    assert.equal(r.stop.reason, 'llegado', JSON.stringify(inicio) + ': ' + r.stop.message);
    assert.ok(Math.hypot(w.pos.x - destino.x, w.pos.y - destino.y) <= CFG.arrivePx + 1);
    assert.ok(r.pasos.every((p) => p.kind === 'directo'));
  });
});

test('el camino es corto: ni más de ~lo necesario ni con pasos fuera de [150, 600]', () => {
  const w = mundo({ x: 0, y: 0 });
  const r = correr(w, { x: 0, y: -100 });
  assert.equal(r.stop.reason, 'llegado');
  assert.ok(r.pasos.length <= 7, 'a ~18.75 px por paso, 100 px son 6: ' + r.pasos.length);
  r.pasos.forEach((p) => { assert.ok(p.ms >= 150 && p.ms <= 600); });
});

test('pared: bordea un obstáculo por la izquierda y llega', () => {
  // Pared: la franja y ∈ [-60, -40] no se cruza entre x ∈ [-10, 10].
  const pared = (nuevo, viejo) => nuevo.x > -10 && nuevo.x < 10 && nuevo.y < -40 && nuevo.y > -60 && viejo.y >= -40;
  const w = mundo({ x: 0, y: 0 }, { pared: pared });
  const r = correr(w, { x: 0, y: -100 });
  assert.equal(r.stop.reason, 'llegado', r.stop.message);
  assert.ok(r.pasos.some((p) => p.kind === 'perpendicular'), 'tuvo que rodear');
});

test('muro infinito: acaba atascado y no suelto', () => {
  const w = mundo({ x: 0, y: 0 }, { pared: () => true });
  const r = correr(w, { x: 0, y: -100 });
  assert.equal(r.stop.reason, 'atascado');
  assert.equal(r.pasos.length, 3, 'directo, izquierda, derecha');
});

test('sin posición nunca: acaba perdido sin dar ni un paso', () => {
  let e = arrancar({ x: 0, y: -100 });
  let r;
  for (let i = 0; i < 3; i += 1) { r = paso(e, NO_VE); e = r.state; }
  assert.equal(r.action.reason, 'perdido');
  assert.equal(e.steps, 0);
});

test('settings.navigate trae todas las constantes que el planificador lee', () => {
  ['msPerPx', 'minStepMs', 'maxStepMs', 'arrivePx', 'blockedFraction', 'maxBlocked', 'maxLost', 'maxSteps', 'maxMs']
    .forEach((k) => { assert.equal(typeof CFG[k], 'number', k); assert.ok(CFG[k] > 0, k); });
  assert.ok(CFG.minStepMs < CFG.maxStepMs);
});
