'use strict';

// La COSTURA entre los dos streams de `tap-sequence`, con los módulos reales y
// la config de producción.
//
// El Stream B (grabador) PRODUCE entradas y el Stream A (validate/effective)
// las CONSUME. Cada uno tiene su suite y las dos pueden estar en verde mientras
// las dos mitades no encajan: es la lección que este repo ya pagó —«cinco
// streams pueden cumplir el contrato cada uno y no conectar ninguno»— y el
// único sitio desde donde se ve es aquí, en la integración.
//
// Lo que este fichero afirma no es «el grabador funciona» ni «el validador
// funciona»: eso ya lo afirman sus tablas de casos. Afirma que lo que sale de
// uno ENTRA en el otro, que es lo que nadie más mira.

const test = require('node:test');
const assert = require('node:assert/strict');

const recorder = require('../src/core/recorder-machine.js');
const store = require('../src/core/target-store.js');
const configValidate = require('../src/core/config-validate.js');
const settings = require('../src/config/settings.js');

const FRAME = { width: 1080, height: 2400 };
const RECT = { desde: { x: 300, y: 1000 }, hasta: { x: 700, y: 1400 } };

// Conduce una grabación REAL hasta el efecto `SELFTEST`, que es donde viaja la
// entrada que se persistiría. `puntos` son los puntos de acción en orden; un
// `null` significa «dentro del recuadro» (el punto del match).
function grabar(puntos, nombre) {
  let estado = recorder.init(settings);
  let efectos = [];

  function paso(evento) {
    const salida = recorder.step(estado, evento);
    estado = salida.state;
    efectos = salida.effects;
  }

  paso({ type: 'START' });
  paso({ type: 'DOWN', x: RECT.desde.x, y: RECT.desde.y });
  paso({ type: 'MOVE', x: RECT.hasta.x, y: RECT.hasta.y });
  paso({ type: 'UP', x: RECT.hasta.x, y: RECT.hasta.y });
  paso({ type: 'CAPTURED', frame: FRAME });

  puntos.forEach((punto, indice) => {
    paso({ type: 'ACTION', point: punto });
    // El grabador pregunta «¿otro?» tras cada punto, salvo al llegar a su
    // techo: ahí pasa directo a la verificación y ya no hay pregunta que
    // contestar. Contestarla igualmente sería inventarse un evento que el
    // dispositivo nunca manda.
    if (estado.phase === 'ASK_MORE') paso({ type: 'MORE', more: indice < puntos.length - 1 });
  });

  paso({ type: 'VERIFY', gone: true });
  paso({ type: 'NAME', text: nombre, id: store.slugify(nombre) });

  const selftest = efectos.filter((efecto) => efecto.type === 'SELFTEST')[0];
  assert.ok(selftest, 'la grabación no llegó al self-test: el guion de eventos no es el real');
  return selftest.entry;
}

// El camino que recorre esa entrada en el móvil: se funde con la capa repo, se
// valida entera, y si pasa, `effective` la resuelve para la máquina.
function comoLaVeElBucle(entrada) {
  const id = entrada.task.targetId;
  const device = {};
  device[id] = entrada;
  const fundido = store.merge({}, device);
  const validacion = configValidate.validate(settings, fundido, {});
  return {
    validacion: validacion,
    id: id,
    cfg: validacion.ok === true
      ? configValidate.effective(settings, Object.assign({ id: id }, fundido[id]), entrada.task)
      : null,
  };
}

test('costura: una secuencia recién grabada pasa `validate` y sale resuelta', () => {
  const entrada = grabar([{ x: 820, y: 2100 }, { x: 980, y: 140 }], 'Crear y cerrar');
  const visto = comoLaVeElBucle(entrada);

  assert.equal(visto.validacion.ok, true,
    `el grabador produjo una entrada que el validador manda a cuarentena: `
      + JSON.stringify(visto.validacion.errors));
  assert.equal(visto.cfg.tapSteps.length, 2,
    'la máquina lee UNA lista de pasos, `tapSteps`: los dos puntos tienen que llegar ahí');
  assert.equal(visto.cfg.tapAt, undefined,
    'una secuencia NO lleva además `tapAt`: son excluyentes y el grabador es quien elige');
});

test('costura: un solo punto sigue produciendo `tapAt`, como antes de este spec', () => {
  const entrada = grabar([{ x: 820, y: 2100 }], 'Cerrar bolsa');
  const visto = comoLaVeElBucle(entrada);

  assert.equal(visto.validacion.ok, true, JSON.stringify(visto.validacion.errors));
  assert.deepEqual(entrada.tapAt, { x: 820, y: 2100 });
  assert.equal(entrada.tapSequence, undefined,
    'un toque no es una secuencia: la compatibilidad se rompe aquí o en ningún sitio');
});

test('costura: el primer punto del disparador sobrevive hasta el bucle', () => {
  // `null` = tocado DENTRO del recuadro: pulsar el propio disparador, que es el
  // punto del match y no una coordenada fija.
  const entrada = grabar([null, { x: 980, y: 140 }], 'Pulsar lo que salga y cerrar');
  const visto = comoLaVeElBucle(entrada);

  assert.equal(visto.validacion.ok, true, JSON.stringify(visto.validacion.errors));
  // Normalizado, «el punto del match» es un paso con `point: null` — la misma
  // convención que `tapAt: null`, que es lo que hace que la máquina no necesite
  // dos caminos. Si esto dejara de ser null, el tap se iría a una coordenada
  // fija y la secuencia dejaría de seguir al elemento.
  assert.equal(visto.cfg.tapSteps[0].point, null,
    'el primer paso tiene que seguir diciendo «el punto del match» tras normalizar');
  assert.equal(visto.cfg.tapSteps[0].waitMs, visto.cfg.cooldownMs,
    'y su espera sale del cooldown ya resuelto de la entrada');
});

// El test que ata los dos números. El techo de pasos está escrito DOS veces —el
// grabador tiene el suyo y el validador el suyo— y el job de B lo dejó anotado
// como nota de contrato precisamente porque no podía resolverlo desde su lado.
// Mientras no haya una sola fuente, esto es lo que impide que se separen: si
// alguien sube uno y no el otro, el grabador produce entradas que acaban en
// cuarentena y el owner se queda sin saber por qué.
test('costura: el máximo que el grabador deja tomar es exactamente el que `validate` acepta', () => {
  const muchos = [];
  for (let i = 0; i < 20; i += 1) muchos.push({ x: 500 + i, y: 600 + i });

  const entrada = grabar(muchos, 'Secuencia larga');
  const visto = comoLaVeElBucle(entrada);

  assert.equal(visto.validacion.ok, true,
    `el grabador dejó tomar ${entrada.tapSequence.length} pasos y el validador no los acepta: `
      + JSON.stringify(visto.validacion.errors));
  assert.equal(visto.cfg.tapSteps.length, entrada.tapSequence.length,
    'lo que el grabador tomó es lo que la máquina va a pulsar, ni un paso más');
  assert.ok(entrada.tapSequence.length < muchos.length,
    'el grabador tiene que cortar por su techo, no aceptar los 20 que se le ofrecen');
});
