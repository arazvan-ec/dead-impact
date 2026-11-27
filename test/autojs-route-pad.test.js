'use strict';

// `src/autojs/route-pad.js` toca `floaty`, `ui` y `threads`: corre con los
// globals falsos de `test/mocks/autojs-globals.js`. El reducer (`route-recorder`)
// y los ajustes son los REALES; lo que se dobla es lo que habla con el
// dispositivo (`walk`, el disco y los diálogos). `threads.start` del doble corre
// inline, así que cada toque se resuelve entero dentro del `emitir('click')`.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const mocks = require('./mocks/autojs-globals.js');

const recorder = require('../src/core/route-recorder.js');
const settings = require('../src/config/settings.js');

const RUTA_PAD = path.join(__dirname, '..', 'src', 'autojs', 'route-pad.js');

function cargarPad() {
  delete require.cache[require.resolve(RUTA_PAD)];
  return require(RUTA_PAD);
}

const FLECHAS = {
  nw: { dx: -1, dy: -1 }, n: { dx: 0, dy: -1 }, ne: { dx: 1, dy: -1 },
  w: { dx: -1, dy: 0 }, e: { dx: 1, dy: 0 },
  sw: { dx: -1, dy: 1 }, s: { dx: 0, dy: 1 }, se: { dx: 1, dy: 1 },
};

// Un panel armado con sus dobles. `o.walk(dir, ms, caminados)` decide si el
// gesto «se ejecuta» (por defecto sí).
function armar(spies, o) {
  const op = o || {};
  const reg = { caminados: [], guardadas: [], estados: [], preguntas: [], confirmaciones: [], logs: [] };
  const pad = cargarPad().createRoutePad({
    recorder: recorder,
    settings: settings,
    prompts: {
      ask: function (texto) { reg.preguntas.push(texto); return op.nombre === undefined ? 'Aparición a Fundición' : op.nombre; },
      confirm: function (texto) { reg.confirmaciones.push(texto); return op.sustituir === true; },
    },
    log: function (mensaje) { reg.logs.push(mensaje); },
    walk: function (dir, ms) {
      reg.caminados.push({ dir: dir, ms: ms });
      return op.walk ? op.walk(dir, ms, reg) : true;
    },
    routeIds: function () { return op.existentes || []; },
    saveRoute: function (ruta) {
      reg.guardadas.push(ruta);
      return op.guardar === undefined ? true : op.guardar;
    },
    setStatus: function (texto) { reg.estados.push(texto); },
  });
  return { pad: pad, reg: reg };
}

function conPad(overrides, opciones, cuerpo) {
  const spies = mocks.install(overrides || { device: { width: 2316, height: 1080, density: 3 } });
  try {
    const armado = armar(spies, opciones);
    cuerpo(spies, armado.pad, armado.reg);
  } finally {
    mocks.uninstall();
  }
}

function ventana(spies) {
  return spies.floaty.windows[spies.floaty.windows.length - 1];
}

function pulsar(spies, id) {
  ventana(spies)[id].emitir('click');
}

function ultimoEstado(reg) {
  return reg.estados[reg.estados.length - 1];
}

// --- la ventana --------------------------------------------------------------

test('abrir crea UNA ventana con las ocho flechas, las tres duraciones y las tres acciones', () => {
  conPad(null, {}, (spies, pad) => {
    assert.equal(pad.open(3), true);

    assert.equal(spies.floaty.windows.length, 1);
    const w = ventana(spies);
    Object.keys(FLECHAS).forEach((d) => { assert.ok(w['flecha-' + d], 'flecha ' + d); });
    [300, 600, 800].forEach((ms) => { assert.ok(w['ms-' + ms], 'duración ' + ms); });
    ['guardar', 'probar', 'cancelar', 'estado'].forEach((id) => { assert.ok(w[id], id); });
    assert.equal(pad.isOpen(), true);
    assert.equal(pad.open(3), false, 'abrir otra vez no apila una segunda ventana');
    assert.equal(spies.floaty.windows.length, 1);
    assert.equal(w.ajustable, null, 'sin modo de ajuste: no se puede arrastrar encima del joystick');
  });
});

test('la ventana nace donde dice bounds(), y la línea de estado y la burbuja dicen cómo empieza', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);

    const b = pad.bounds(3);
    assert.deepEqual(ventana(spies).posicion, { x: b.x, y: b.y });
    assert.deepEqual(ventana(spies).estado.textos.slice(-1), ['Ruta nueva · 600 ms']);
    assert.equal(ultimoEstado(reg), 'Ruta nueva · 600 ms');
  });
});

test('el panel NO tapa el joystick con ninguna densidad ni pantalla razonable', () => {
  // El gesto de `walk` cae sobre la ventana que esté encima de (center ± radius):
  // si el panel la cubriera, caminar pulsaría el panel y no el juego.
  const { center, radius } = settings.flowJoystick;
  const pantallas = [
    { width: 2316, height: 1080 }, { width: 2400, height: 1080 }, { width: 1920, height: 1080 },
    { width: 2560, height: 1440 },
  ];
  [2, 2.625, 2.8125, 3, 3.5, 4].forEach((densidad) => {
    pantallas.forEach((pantalla) => {
      const spies = mocks.install({ device: Object.assign({ density: densidad }, pantalla) });
      try {
        const { pad } = armar(spies);
        const b = pad.bounds(densidad);
        const etiqueta = JSON.stringify({ densidad: densidad, pantalla: pantalla, b: b });

        // El círculo del joystick (el dedo recorre hasta `radius` del centro) más
        // 200 px de margen: ni siquiera el rectángulo grande lo toca.
        const lejos = radius + 200;
        const dx = Math.max(b.x - center.x, 0, center.x - (b.x + b.width));
        const dy = Math.max(b.y - center.y, 0, center.y - (b.y + b.height));
        assert.ok(Math.sqrt((dx * dx) + (dy * dy)) > lejos, 'cerca del joystick: ' + etiqueta);
        assert.ok(b.x > pantalla.width / 2, 'mitad derecha: ' + etiqueta);
        assert.ok(b.y + b.height < pantalla.height, 'cabe en vertical: ' + etiqueta);
        assert.ok(b.x + b.width <= pantalla.width, 'cabe en horizontal: ' + etiqueta);

        // Y lo que se coloca de verdad es lo que se midió.
        pad.open(densidad);
        const w = ventana(spies);
        assert.deepEqual(w.posicion, { x: b.x, y: b.y }, etiqueta);
      } finally {
        mocks.uninstall();
      }
    });
  });
});

test('el panel de la mitad derecha no tapa el botón de mano del Campamento (1728, 815)', () => {
  const mano = { x: 1728, y: 815 };
  conPad({ device: { width: 2316, height: 1080, density: 2.8125 } }, {}, (spies, pad) => {
    const b = pad.bounds(2.8125);
    const dentro = mano.x >= b.x && mano.x <= b.x + b.width && mano.y >= b.y && mano.y <= b.y + b.height;
    assert.equal(dentro, false, JSON.stringify(b));
  });
});

// --- grabar ------------------------------------------------------------------

test('cada una de las ocho flechas camina con SU dirección y la duración elegida', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);

    Object.keys(FLECHAS).forEach((d) => { pulsar(spies, 'flecha-' + d); });

    assert.deepEqual(reg.caminados.map((c) => c.dir), Object.keys(FLECHAS).map((d) => FLECHAS[d]));
    assert.ok(reg.caminados.every((c) => c.ms === 600));
    assert.equal(ultimoEstado(reg), '8 pasos · 600 ms');
  });
});

test('elegir una duración la marca con un punto y la usa en la flecha siguiente', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);

    pulsar(spies, 'ms-800');
    pulsar(spies, 'flecha-n');
    pulsar(spies, 'ms-300');
    pulsar(spies, 'flecha-e');

    assert.deepEqual(reg.caminados.map((c) => c.ms), [800, 300]);
    const w = ventana(spies);
    assert.equal(w['ms-300'].textos[w['ms-300'].textos.length - 1], '● 300');
    assert.equal(w['ms-800'].textos[w['ms-800'].textos.length - 1], '800', 'la anterior pierde el punto');
  });
});

test('un gesto que no se ejecutó (🛡) no apunta el paso y lo dice', () => {
  conPad(null, { walk: () => false }, (spies, pad, reg) => {
    pad.open(3);

    pulsar(spies, 'flecha-n');

    assert.match(ultimoEstado(reg), /No se movió/);
    pulsar(spies, 'guardar');
    assert.equal(ultimoEstado(reg), 'Ruta vacía: pulsa una flecha', 'no quedó ningún paso');
    assert.deepEqual(reg.preguntas, []);
  });
});

test('con el personaje caminando, otro toque no apunta un paso fantasma', () => {
  let vistas = null;
  conPad(null, {
    walk: (dir) => {
      // Mientras el gesto dura, el owner pulsa otra flecha y Guardar.
      if (dir.dy === -1) {
        pulsar(vistas, 'flecha-e');
        pulsar(vistas, 'guardar');
      }
      return true;
    },
  }, (spies, pad, reg) => {
    vistas = spies;
    pad.open(3);

    pulsar(spies, 'flecha-n');

    assert.deepEqual(reg.caminados.map((c) => c.dir), [{ dx: 0, dy: -1 }], 'la segunda flecha no caminó');
    assert.deepEqual(reg.preguntas, [], 'ni se pidió el nombre a mitad de un paso');
    assert.equal(ultimoEstado(reg), '1 paso · 600 ms');
  });
});

test('si caminar lanza, el panel se recupera y la siguiente flecha responde', () => {
  let n = 0;
  conPad(null, { walk: () => { n += 1; if (n === 1) throw new Error('gesture falló'); return true; } }, (spies, pad, reg) => {
    pad.open(3);

    pulsar(spies, 'flecha-n');
    pulsar(spies, 'flecha-e');

    assert.ok(reg.logs.some((l) => /caminar falló \(gesture falló\)/.test(l)));
    assert.equal(ultimoEstado(reg), '1 paso · 600 ms', 'el primer intento no cuenta; el segundo sí');
  });
});

// --- guardar -----------------------------------------------------------------

test('Guardar pregunta el nombre, escribe la ruta con id seguro, avisa en la burbuja y cierra', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'ms-300');
    pulsar(spies, 'flecha-n');
    pulsar(spies, 'ms-800');
    pulsar(spies, 'flecha-e');

    pulsar(spies, 'guardar');

    assert.deepEqual(reg.guardadas, [{
      id: 'aparicion-a-fundicion',
      title: 'Aparición a Fundición',
      steps: [{ dir: { dx: 0, dy: -1 }, ms: 300 }, { dir: { dx: 1, dy: 0 }, ms: 800 }],
    }]);
    assert.match(ultimoEstado(reg), /Ruta «Aparición a Fundición» guardada: 2 pasos/, 'queda en la burbuja al cerrarse');
    assert.equal(ventana(spies).cerrada, true);
    assert.equal(pad.isOpen(), false);
    assert.deepEqual(spies.toasts, [], 'sin toast');
  });
});

test('una ruta vacía no pregunta el nombre ni escribe nada', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);

    pulsar(spies, 'guardar');

    assert.deepEqual(reg.preguntas, []);
    assert.deepEqual(reg.guardadas, []);
    assert.equal(ventana(spies).cerrada, false);
  });
});

test('un nombre cancelado vuelve a grabar sin perder los pasos', () => {
  conPad(null, { nombre: null }, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');

    pulsar(spies, 'guardar');

    assert.deepEqual(reg.guardadas, []);
    assert.equal(ventana(spies).cerrada, false);
    assert.equal(ultimoEstado(reg), 'Sin nombre: no se guarda');
    pulsar(spies, 'flecha-e');
    assert.equal(ultimoEstado(reg), '2 pasos · 600 ms', 'los pasos siguen');
  });
});

test('un id que ya existe se confirma: si se rechaza no se escribe, si se acepta sí', () => {
  conPad(null, { existentes: ['aparicion-a-fundicion'], sustituir: false }, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');

    pulsar(spies, 'guardar');

    assert.match(reg.confirmaciones[0], /aparicion-a-fundicion/);
    assert.deepEqual(reg.guardadas, []);
    assert.equal(ventana(spies).cerrada, false);
  });
  conPad(null, { existentes: ['aparicion-a-fundicion'], sustituir: true }, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');

    pulsar(spies, 'guardar');

    assert.equal(reg.guardadas.length, 1);
    assert.equal(ventana(spies).cerrada, true);
  });
});

test('si el disco falla el panel NO se cierra: la ruta grabada sigue ahí', () => {
  conPad(null, { guardar: false }, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');

    pulsar(spies, 'guardar');

    assert.equal(ventana(spies).cerrada, false);
    assert.match(ultimoEstado(reg), /No se pudo guardar/);
  });
});

test('Cancelar descarta la ruta y cierra sin escribir', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');

    pulsar(spies, 'cancelar');

    assert.deepEqual(reg.guardadas, []);
    assert.equal(ventana(spies).cerrada, true);
    assert.equal(ultimoEstado(reg), 'Ruta descartada');
  });
});

// --- probar ------------------------------------------------------------------

function grabarTres(spies) {
  pulsar(spies, 'flecha-n');
  pulsar(spies, 'ms-800');
  pulsar(spies, 'flecha-e');
  pulsar(spies, 'ms-300');
  pulsar(spies, 'flecha-se');
}

test('Probar reproduce los pasos grabados, en orden, con su duración, desde el principio', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);
    grabarTres(spies);
    reg.caminados.length = 0;

    pulsar(spies, 'probar');

    assert.deepEqual(reg.caminados, [
      { dir: { dx: 0, dy: -1 }, ms: 600 },
      { dir: { dx: 1, dy: 0 }, ms: 800 },
      { dir: { dx: 1, dy: 1 }, ms: 300 },
    ]);
    assert.equal(ultimoEstado(reg), 'Prueba terminada');
    assert.equal(ventana(spies).cerrada, false, 'probar no cierra: se puede seguir grabando o guardar');
    const lineas = reg.logs.map(String);
    assert.ok(lineas.includes('route-pad: probando 3 pasos'), 'el log distingue la prueba de la grabación');
    assert.ok(lineas.includes('route-pad: prueba terminada, 3 de 3 pasos'));
  });
});

test('Probar se corta si un paso no se ejecuta (🛡 encendido a mitad)', () => {
  let probando = false;
  let enLaPrueba = 0;
  conPad(null, {
    walk: () => {
      if (!probando) return true;
      enLaPrueba += 1;
      return enLaPrueba <= 1;
    },
  }, (spies, pad, reg) => {
    pad.open(3);
    grabarTres(spies);
    reg.caminados.length = 0;
    probando = true;

    pulsar(spies, 'probar');

    assert.equal(reg.caminados.length, 2, 'el primer paso se dio y el segundo no: se para ahí');
    assert.equal(ultimoEstado(reg), 'Prueba parada: paso 1 de 3');
  });
});

test('■ (stop) corta una prueba entre pasos, y fuera de una prueba no descarta la grabación', () => {
  let probando = false;
  let enLaPrueba = 0;
  let pad_ = null;
  conPad(null, {
    walk: () => {
      if (!probando) return true;
      enLaPrueba += 1;
      if (enLaPrueba === 1) pad_.stop();
      return true;
    },
  }, (spies, pad, reg) => {
    pad_ = pad;
    pad.open(3);
    grabarTres(spies);
    reg.caminados.length = 0;
    probando = true;

    pulsar(spies, 'probar');

    assert.equal(reg.caminados.length, 1, 'el paso ya empezado termina; el resto no sale');
    assert.equal(ultimoEstado(reg), 'Prueba parada: paso 1 de 3');

    pad.stop();
    assert.equal(ventana(spies).cerrada, false, '■ fuera de una prueba no tira la grabación');
    assert.equal(pad.isOpen(), true);
  });
});

test('Probar con la ruta vacía no camina', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);

    pulsar(spies, 'probar');

    assert.deepEqual(reg.caminados, []);
  });
});

// --- cerrar ------------------------------------------------------------------

test('close() cierra la ventana y lo que se toque después no hace nada ni camina', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);
    const w = ventana(spies);

    pad.close();
    w['flecha-n'].emitir('click');
    w.guardar.emitir('click');

    assert.equal(w.cerrada, true);
    assert.deepEqual(reg.caminados, []);
    assert.deepEqual(reg.preguntas, []);
    assert.equal(pad.isOpen(), false);
  });
});

test('se puede abrir otra vez tras cerrar, con la grabación en blanco', () => {
  conPad(null, {}, (spies, pad, reg) => {
    pad.open(3);
    pulsar(spies, 'flecha-n');
    pulsar(spies, 'cancelar');

    assert.equal(pad.open(3), true);

    assert.equal(spies.floaty.windows.length, 2);
    assert.equal(ultimoEstado(reg), 'Ruta nueva · 600 ms');
    pulsar(spies, 'guardar');
    assert.equal(ultimoEstado(reg), 'Ruta vacía: pulsa una flecha');
  });
});

test('si el layout no declara una vista, el panel no abre, se deshace y lo dice sin tumbar nada', () => {
  conPad(null, {}, (spies, pad, reg) => {
    const original = floaty.window;
    floaty.window = function (layout) {
      const w = original(layout);
      delete w.guardar;
      return w;
    };

    assert.equal(pad.open(3), false);

    assert.equal(pad.isOpen(), false);
    assert.equal(spies.floaty.windows[0].cerrada, true, 'la ventana a medias se cierra');
    assert.ok(reg.logs.some((l) => /el panel no abrió/.test(l)));
    assert.equal(ultimoEstado(reg), 'No pude abrir el panel de rutas');
  });
});
