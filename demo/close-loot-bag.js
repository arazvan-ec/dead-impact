'use strict';

// Demo de validación: el repo ENTERO corriendo en Node contra un móvil de
// mentira.
//
//     node demo/close-loot-bag.js
//
// Qué es REAL aquí: `main.js` y todo `src/` — el cableado, la fusión de las dos
// capas del store, la validación, la cuarentena, el escalado, la máquina de
// estados, el bucle del watcher y los adaptadores de `src/autojs/`. Se ejecuta
// el mismo código que se sube al móvil, sin tocarlo.
//
// Lo que se dobla es el DISPOSITIVO, con los mismos globals falsos que usa la
// suite (`test/mocks/autojs-globals.js`), más dos cosas que solo son de aquí:
//
//   · un juego simulado — la bolsa de loot se abre cada pocos frames y se
//     cierra si un `press()` cae dentro de su botón;
//   · un reloj virtual — para no esperar en tiempo real los `sleep` del bucle.
//     Es lo ÚNICO del cableado de `main.js` que esta demo sustituye.
//
// Lo que esta demo NO valida, porque no existe fuera del móvil: el match real
// de OpenCV (`images.matchTemplate` sobre píxeles de verdad) y el gesto de
// accesibilidad. Eso es el Job 7 y sigue pendiente — ver README §Estado.
//
// No es un test y `run-tests.sh` no la recoge: la suite afirma sobre unidades,
// esto enseña el sistema completo funcionando de punta a punta.

const mocks = require('../test/mocks/autojs-globals.js');
const settings = require('../src/config/settings.js');
const watcherModule = require('../src/core/watcher.js');

// Pantalla del móvil simulado, A PROPÓSITO distinta de la `baseResolution` de
// `settings.js` (1080x2400): así el escalado tiene que funcionar para que algo
// case. Si `scaleRect` se rompiera, la región pedida no contendría el botón y
// la demo se quedaría sin detecciones.
const PANTALLA = { width: 1440, height: 3200 };

// El botón de cerrar la bolsa, en píxeles NATIVOS de esa pantalla: es el punto
// del fallback de `targets.js` (864, 1560 en base) llevado a 1440x3200.
const BOTON = { x: 1152, y: 2080, radio: 36 };

const LOOTEOS = 3;

const NEGRITA = '[1m';
const APAGADO = '[2m';
const VERDE = '[32m';
const ROJO = '[31m';
const FIN = '[0m';

// --- narración y captura del log del repo ---------------------------------

const logOriginal = console.log;
let captura = null;

console.log = function () {
  const linea = Array.prototype.join.call(arguments, ' ');
  if (captura) captura.push(linea);
  else logOriginal(linea);
};

function escribir(linea) {
  logOriginal(linea === undefined ? '' : linea);
}

function seccion(titulo) {
  escribir('');
  escribir(NEGRITA + titulo + FIN);
  escribir('-'.repeat(72));
}

// Un run del bucle deja cientos de líneas; se enseñan las primeras y las
// últimas, que es donde está lo que se quiere ver.
function volcar(lineas, cabeza, cola) {
  lineas.forEach((linea, i) => {
    if (i < cabeza || i >= lineas.length - cola) escribir('  | ' + linea);
    else if (i === cabeza) escribir('  | ... ' + (lineas.length - cabeza - cola) + ' líneas más ...');
  });
}

function cuantas(lineas, patron) {
  let n = 0;
  lineas.forEach((linea) => { if (patron.test(linea)) n += 1; });
  return n;
}

// --- comprobaciones --------------------------------------------------------

const comprobaciones = [];

function comprobar(nombre, condicion, detalle) {
  comprobaciones.push({ nombre: nombre, ok: !!condicion, detalle: detalle });
  escribir((condicion ? VERDE + '  OK   ' : ROJO + '  FALLA') + FIN + ' ' + nombre
    + (detalle ? APAGADO + '  — ' + detalle + FIN : ''));
}

// --- el juego simulado -----------------------------------------------------

function crearJuego() {
  const estado = {
    abierta: false,
    framesCerrada: 0,
    looteos: 0,
    cierres: 0,
    pulsaciones: [],
    pulsacionesFuera: 0,
  };

  // Cada captura de pantalla es un instante del juego: si la bolsa está
  // cerrada, el jugador acaba lootando otro animal y se vuelve a abrir.
  //
  // La imagen es un sello de 8x8 y no la pantalla entera a propósito: en este
  // camino nadie lee sus píxeles —`regionDiff` solo corre con el fallback
  // encendido, que es la salvaguarda que sigue apagada— y reservar 4,6 M de
  // píxeles por frame solo haría lenta la demo.
  function capturar() {
    if (!estado.abierta) {
      estado.framesCerrada += 1;
      if (estado.looteos < LOOTEOS && estado.framesCerrada >= 3) {
        estado.abierta = true;
        estado.looteos += 1;
        estado.framesCerrada = 0;
        console.log('JUEGO: el jugador lootea un animal, la bolsa se abre ('
          + estado.looteos + '/' + LOOTEOS + ')');
      }
    }
    return mocks.crearImagen({ width: 8, height: 8, nombre: 'frame' });
  }

  // El match falso: si la bolsa está abierta y el botón cae dentro de la región
  // que pide el bucle, hay candidato. La región llega ya escalada por
  // `main.js`; que el botón caiga dentro es lo que prueba que el escalado va.
  function emparejar(img, plantilla, opciones) {
    const region = opciones && opciones.region;
    if (!estado.abierta) return mocks.crearResultado([]);
    if (region && !dentroDeRegion(BOTON, region)) return mocks.crearResultado([]);
    return mocks.crearResultado([{ point: { x: BOTON.x, y: BOTON.y }, similarity: 0.93 }]);
  }

  // El gesto: solo cierra la bolsa si cae DENTRO del botón. Un tap desviado no
  // hace nada, igual que en el juego.
  function pulsar(x, y) {
    const dx = x - BOTON.x;
    const dy = y - BOTON.y;
    const dentro = Math.sqrt((dx * dx) + (dy * dy)) <= BOTON.radio;
    estado.pulsaciones.push({ x: x, y: y, dentro: dentro });
    if (!dentro) {
      estado.pulsacionesFuera += 1;
      return;
    }
    if (estado.abierta) {
      estado.abierta = false;
      estado.cierres += 1;
      estado.framesCerrada = 0;
      console.log('JUEGO: el tap cae en el botón, la bolsa se cierra');
    }
  }

  function reiniciar() {
    estado.abierta = false;
    estado.framesCerrada = 0;
    estado.looteos = 0;
    estado.cierres = 0;
    estado.pulsaciones = [];
    estado.pulsacionesFuera = 0;
  }

  return {
    estado: estado,
    capturar: capturar,
    emparejar: emparejar,
    pulsar: pulsar,
    reiniciar: reiniciar,
  };
}

function dentroDeRegion(punto, region) {
  if (!region) return true;
  return punto.x >= region[0] && punto.x <= region[0] + region[2]
    && punto.y >= region[1] && punto.y <= region[1] + region[3];
}

// --- reloj virtual ---------------------------------------------------------

// El bucle duerme `scanIntervalMs` y `cooldownMs` de verdad en el móvil. Aquí
// el tiempo lo mueve el propio `sleep`, así que un run de minutos cabe en
// milisegundos y además sale determinista.
function crearReloj() {
  let t = 0;
  return {
    now: function () { return t; },
    dormir: function (ms) { if (ms > 0) t += ms; },
  };
}

// --- la capa device del store (lo que el móvil habría grabado) -------------

const GRABADA = {
  template: 'assets/templates/bolsa-de-loot@1080x2340.png',
  region: [648, 1320, 432, 480],
  threshold: 0.85,
  // Nace en `detect`: mira y no toca. Es como sale del grabador.
  mode: 'detect',
  name: 'Bolsa de loot (grabada)',
  tapAt: { x: 864, y: 1560 },
  // Otro móvil, otra base: el escalado de ESTA entrada no es el de settings.
  baseResolution: { width: 1080, height: 2340 },
  task: { targetId: 'bolsa-de-loot', verify: 'target-gone' },
};

// Y una rota, para ver la cuarentena: un threshold fuera de [0, 1].
const ROTA = Object.assign({}, GRABADA, {
  threshold: 4,
  name: 'Entrada rota',
  task: { targetId: 'rota', verify: 'target-gone' },
});

// --- montaje ---------------------------------------------------------------

escribir('');
escribir(NEGRITA + 'dead-impact — demo de validación en Node' + FIN);
escribir('Móvil simulado de ' + PANTALLA.width + 'x' + PANTALLA.height
  + ' · botón de la bolsa en (' + BOTON.x + ', ' + BOTON.y + ') px nativos');

const juego = crearJuego();

const spies = mocks.install({
  device: PANTALLA,
  captureScreen: juego.capturar,
  matchTemplate: juego.emparejar,
  // La capa device del store, en el FS en memoria: el `data/targets.json` del
  // repo no se toca.
  files: { 'data/targets.json': JSON.stringify({ 'bolsa-de-loot': GRABADA, rota: ROTA }) },
});

// `press` es el último eslabón antes del dispositivo: aquí lo recoge el juego.
const pressMock = globalThis.press;
globalThis.press = function (x, y, durationMs) {
  juego.pulsar(x, y);
  return pressMock(x, y, durationMs);
};

// Único cambio en el cableado real: el reloj y el `sleep` del bucle. El resto
// de `deps` es el que compone `main.js`. Se espía por envoltura sobre el módulo
// ya cacheado, que es la técnica de `test/main.test.js`.
const createWatcherReal = watcherModule.createWatcher;
const runs = [];
watcherModule.createWatcher = function (deps) {
  const reloj = crearReloj();
  const real = createWatcherReal(Object.assign({}, deps, { clock: reloj, sleep: reloj.dormir }));
  const registro = { deps: deps, resultado: null };
  runs.push(registro);
  return {
    run: function () {
      registro.resultado = real.run();
      return registro.resultado;
    },
  };
};

// --- acto 1: arranque ------------------------------------------------------

seccion('Acto 1 · arranque: main.js pinta la burbuja y no toca nada');

captura = [];
require('../main.js');
const arranque = captura;
captura = null;
volcar(arranque, 20, 0);
escribir('');

const burbuja = spies.floaty.windows[0];
const automatizaciones = {};

comprobar('la burbuja es la interfaz: se pinta al arrancar', !!burbuja,
  spies.floaty.windows.length + ' ventana(s) floaty');
comprobar('el bucle NO arranca solo: espera al play', runs.length === 0);
comprobar('avisa de que el dryRun está puesto de fábrica',
  spies.toasts.some((t) => /dryRun/.test(t)));

// --- acto 2: el bucle con dryRun (como sale de fábrica) --------------------

seccion('Acto 2 · play con dryRun puesto: registra los taps, no toca la pantalla');

captura = [];
burbuja.run.emitir('click');
const conDryRun = captura;
captura = null;
volcar(conDryRun, 10, 4);
escribir('');

const run1 = runs[runs.length - 1];
run1.deps.automations.forEach((a) => { automatizaciones[a.id] = a; });
const ids = Object.keys(automatizaciones).sort();

comprobar('el bucle vigila las DOS capas a la vez: repo + grabada',
  ids.join(', ') === 'bolsa-de-loot, close-loot-bag', ids.join(', '));
// La cuarentena no es del arranque: `main.js` relee el store en CADA play, así
// que es aquí donde la entrada rota se queda fuera y las otras dos entran.
comprobar('la entrada rota queda en cuarentena y las otras dos arrancan',
  cuantas(conDryRun, /'rota' en cuarentena/) > 0 && ids.length === 2
    && spies.toasts.some((t) => /rota.*cuarentena/i.test(t)),
  arranque.concat(conDryRun).filter((l) => /cuarentena/.test(l))[0]);
comprobar('la región se escala a la pantalla real y el botón cae dentro',
  dentroDeRegion(BOTON, automatizaciones['close-loot-bag'].regionDev),
  '[648,1320,432,480] en base -> [' + automatizaciones['close-loot-bag'].regionDev.join(',')
    + '] en ' + PANTALLA.width + 'x' + PANTALLA.height);
comprobar('detecta la bolsa abierta', cuantas(conDryRun, /match: similarity/) > 0,
  cuantas(conDryRun, /match: similarity/) + ' frames con candidato');
comprobar('ningún gesto llega al dispositivo', spies.press.length === 0,
  'press() llamado ' + spies.press.length + ' veces');
comprobar('el tap de la del repo se suprime por dryRun',
  cuantas(conDryRun, /\[close-loot-bag\] tap SIMULADO \(dryRun\)/) > 0);
comprobar('el de la grabada, por su modo detect (mira y no toca)',
  cuantas(conDryRun, /\[bolsa-de-loot\] tap SIMULADO \(mode\)/) > 0);
comprobar('la bolsa sigue abierta: en dryRun nadie la cierra', juego.estado.cierres === 0);
comprobar('para por la salvaguarda maxTaps, no por tiempo',
  run1.resultado.byId['close-loot-bag'].stop.reason === 'maxTaps',
  run1.resultado.byId['close-loot-bag'].taps + ' taps simulados en '
    + Math.round(run1.resultado.elapsedMs / 1000) + 's de reloj del bucle');

// --- acto 3: el escudo apagado, que es lo que el owner hace tras calibrar ---

seccion('Acto 3 · dryRun apagado desde la burbuja: los taps salen de verdad');

juego.reiniciar();
captura = [];
burbuja.dryRun.emitir('click');
burbuja.run.emitir('click');
const sinDryRun = captura;
captura = null;
volcar(sinDryRun, 16, 6);
escribir('');

const run2 = runs[runs.length - 1];
const reales = spies.press;

comprobar('el botón escudo de la burbuja apaga el dryRun', settings.dryRun === false);
comprobar('ahora sí hay gestos en el dispositivo', reales.length > 0,
  reales.length + ' press()');
comprobar('todos caen dentro del botón, jitter incluido',
  juego.estado.pulsacionesFuera === 0,
  reales.map((p) => '(' + p.x + ',' + p.y + ')').slice(0, 3).join(' ') + ' ...');
comprobar('la duración del toque va humanizada dentro del rango de settings',
  reales.every((p) => p.durationMs >= settings.tapDurationMs.min
    && p.durationMs <= settings.tapDurationMs.max),
  'ms: ' + reales.map((p) => p.durationMs).slice(0, 6).join(', ') + ' ...');
comprobar('cada looteo se cierra: ' + juego.estado.looteos + ' bolsas abiertas, '
  + juego.estado.cierres + ' cerradas',
  juego.estado.cierres === LOOTEOS && juego.estado.looteos === LOOTEOS);
// El watcher registra el verify solo cuando CAMBIA el veredicto —tres «ok
// (gone)» seguidos son una línea, no tres—, así que lo que se afirma es que
// hubo veredicto en verde y ninguno en rojo.
comprobar('y el verify lo confirma mirando que el objetivo ya no está',
  cuantas(sinDryRun, /\[close-loot-bag\] verify: ok \(gone\)/) > 0
    && cuantas(sinDryRun, /\[close-loot-bag\] verify: ko/) === 0,
  'ningún verify en rojo; el log solo registra los cambios de veredicto');
comprobar('la grabada sigue sin tocar nada aunque vea lo mismo',
  cuantas(sinDryRun, /\[bolsa-de-loot\] tap REAL/) === 0);
comprobar('para sola cuando el juego deja de dar bolsas (maxConsecutiveMisses)',
  run2.resultado.byId['close-loot-bag'].stop.reason === 'maxConsecutiveMisses',
  'tras ' + run2.resultado.byId['close-loot-bag'].taps + ' taps');

// --- veredicto -------------------------------------------------------------

const fallos = comprobaciones.filter((c) => !c.ok);

seccion('Veredicto');
escribir('  ' + (comprobaciones.length - fallos.length) + '/' + comprobaciones.length
  + ' comprobaciones en verde');
if (fallos.length > 0) {
  fallos.forEach((c) => { escribir(ROJO + '  FALLA' + FIN + ' ' + c.nombre); });
} else {
  escribir('  El repo funciona de punta a punta en todo lo que Node puede ejecutar.');
  escribir(APAGADO + '  Queda el móvil: el PNG real, la región y las coordenadas medidas,');
  escribir('  y el match de OpenCV sobre píxeles de verdad (Job 7).' + FIN);
}
escribir('');

console.log = logOriginal;
mocks.uninstall();
process.exitCode = fallos.length > 0 ? 1 : 0;
