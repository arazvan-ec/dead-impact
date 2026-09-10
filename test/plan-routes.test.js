'use strict';

// Guardián de las rutas (P27) de los planes escritos en formato TABLA.
//
// `plan-route.sh` solo parsea el formato de bloque (`### T<n>` + `- route:`) y
// sale con exit 2 sobre nuestros planes, que conservan sus tablas y sus ids
// porque son clave externa de las issues y de §Salvaguardas (la decisión está
// en `LEARNINGS.md` §«un plan ya repartido se enriquece por columna»). Ese
// «coste asumido» dejaba la comprobación en manos de nadie: con 45 tareas
// repartidas en ocho sesiones, una ruta mal escrita se ejecuta al tier en que
// quedara la sesión y no lo nota ningún gate.
//
// Este fichero es ese gate. Comprueba sobre la tabla lo mismo que el linter
// comprueba sobre el bloque —una ruta legal y un check por tarea, un único paso
// más arriesgado y en el tier de arriba— y además el cruce que el formato de
// bloque no necesita: el resumen por tier y las filas dicen lo mismo. En el
// bloque ese resumen lo IMPRIME el linter desde las filas; aquí se escribe a
// mano, así que es una copia, y una copia sin lint deriva (mover dos celdas en
// 2e78a67 obligó a tocar seis sitios).
//
// Alcance: todo `.claude/flywheel/specs/*.plan.md` que lleve routing — tabla de
// tiers, columna `Route`, o ambas. Un plan sin ninguna de las dos no se linta
// (un plan cerrado no se retrofitea); uno con solo una de las dos falla, para
// que quitar media pieza no sea la vía de escape del guardián.
//
// Cuando `plan-route.sh` aprenda a parsear la fila de tabla, este fichero sobra.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const DIR_SPECS = path.join(RAIZ, '.claude', 'flywheel', 'specs');
const TABLA_TIERS = path.join(RAIZ, '.claude', 'flywheel', 'bin', 'route-tiers.txt');

// Las escaleras son los valores legales del CLI, igual que en `plan-route.sh`;
// qué punto de cada una define un tier es política y vive en route-tiers.txt.
const ESCALERA_MODELO = ['haiku', 'sonnet', 'opus'];
const ESCALERA_ESFUERZO = ['low', 'medium', 'high', 'max'];

// La frase que el skill `flywheel-plan` exige al abrir el routing («one line
// naming why the riskiest step is where it is»). Es la fuente del dato: no se
// duplica en un marcador aparte, se lee de donde ya está escrito.
const RE_MAS_ARRIESGADO = /paso más arriesgado corre en el tier de arriba:\s*\*\*(.+?)\*\*/;

// Divide una fila de tabla markdown en celdas respetando los `|` que viven
// dentro de un span de backticks (`'target-gone'|'none'` es UNA celda).
function celdas(fila) {
  const partes = [];
  let actual = '';
  let enCodigo = false;
  for (let i = 0; i < fila.length; i += 1) {
    const c = fila[i];
    if (c === '`') { enCodigo = !enCodigo; actual += c; continue; }
    if (c === '|' && !enCodigo) { partes.push(actual); actual = ''; continue; }
    actual += c;
  }
  partes.push(actual);
  // La fila empieza y acaba en `|`: el primer y el último trozo son vacíos.
  return partes.slice(1, -1).map((p) => p.trim());
}

function esSeparador(celda) {
  return /^:?-{3,}:?$/.test(celda);
}

function cargarTiers(ruta) {
  const tiers = [];
  fs.readFileSync(ruta, 'utf8').split('\n').forEach((cruda) => {
    const campos = cruda.split('#')[0].trim().split(/\s+/).filter(Boolean);
    if (campos.length === 0) return;
    assert.ok(
      campos.length >= 3 && /^\d+$/.test(campos[0]),
      `route-tiers.txt: fila ilegible «${cruda.trim()}»`
    );
    tiers.push({
      tier: Number(campos[0]),
      modelo: campos[1],
      esfuerzo: campos[2],
      delega: campos.length > 3 && campos[3] === 'delegate',
    });
  });
  assert.ok(tiers.length > 0, 'route-tiers.txt no define ningún tier');
  return tiers;
}

// -> {modelo, esfuerzo, delega} | null. `null` = la ruta no es legal.
function parsearRuta(texto) {
  const limpio = texto.trim().replace(/`/g, '').trim().toLowerCase();
  const m = /^([^/+]+)\/([^+]+)(?:\+(.+))?$/.exec(limpio);
  if (!m) return null;
  const modelo = m[1].trim();
  const esfuerzo = m[2].trim();
  const sufijo = (m[3] || '').trim();
  if (sufijo && sufijo !== 'delegate') return null;
  if (ESCALERA_MODELO.indexOf(modelo) === -1) return null;
  if (ESCALERA_ESFUERZO.indexOf(esfuerzo) === -1) return null;
  return { modelo: modelo, esfuerzo: esfuerzo, delega: sufijo === 'delegate' };
}

function rango(ruta) {
  return {
    modelo: ESCALERA_MODELO.indexOf(ruta.modelo),
    esfuerzo: ESCALERA_ESFUERZO.indexOf(ruta.esfuerzo),
  };
}

// Lee un plan: las filas de tarea (tablas cuya cabecera abre con `#` y `Route`)
// y la tabla de routing (cabecera `Tier | Route | Tareas`).
function leerPlan(ruta) {
  const lineas = fs.readFileSync(ruta, 'utf8').split('\n');
  const filas = [];
  const resumen = [];
  let modo = null;

  lineas.forEach((linea, indice) => {
    if (linea[0] !== '|') { modo = null; return; }
    const c = celdas(linea);
    if (c.length >= 2 && c[0] === '#' && c[1] === 'Route') { modo = 'tareas'; return; }
    if (c.length >= 3 && c[0] === 'Tier' && c[1] === 'Route' && c[2] === 'Tareas') {
      modo = 'resumen';
      return;
    }
    if (modo === null || esSeparador(c[0])) return;
    if (modo === 'tareas') {
      filas.push({ id: c[0], ruta: c[1], check: c[4], linea: indice + 1 });
    } else {
      resumen.push({
        tier: c[0],
        ruta: c[1],
        ids: c[2].split(',').map((s) => s.trim()).filter(Boolean),
        linea: indice + 1,
      });
    }
  });

  const texto = lineas.join('\n');
  const mArriesgado = RE_MAS_ARRIESGADO.exec(texto);
  return {
    ruta: ruta,
    nombre: path.basename(ruta),
    filas: filas,
    resumen: resumen,
    masArriesgado: mArriesgado ? mArriesgado[1].trim() : null,
    // Un id puede llevar su ruta en prosa en vez de en fila (un job entero que
    // no es una tarea). Se acepta en el resumen si el fichero la declara así.
    rutasEnProsa: (texto.match(/^Route:\s*`[^`]+`/gm) || []).length,
  };
}

function planesConRouting() {
  if (!fs.existsSync(DIR_SPECS)) return [];
  return fs.readdirSync(DIR_SPECS)
    .filter((n) => n.endsWith('.plan.md'))
    .map((n) => leerPlan(path.join(DIR_SPECS, n)))
    .filter((p) => p.filas.length > 0 || p.resumen.length > 0);
}

const TIERS = cargarTiers(TABLA_TIERS);
const TOPE = TIERS.reduce((a, t) => (t.tier > a.tier ? t : a), TIERS[0]);
const PLANES = planesConRouting();

test('hay al menos un plan con routing que lintar', () => {
  assert.ok(
    PLANES.length > 0,
    'ningún .plan.md lleva columna `Route` ni tabla de tiers: si eso es intencionado, ' +
      'este guardián sobra; si no, el routing se ha perdido'
  );
});

PLANES.forEach((plan) => {
  test(`${plan.nombre}: cada tarea lleva una ruta legal y un check`, () => {
    assert.ok(plan.filas.length > 0, 'lleva tabla de tiers pero ninguna fila con columna `Route`');
    plan.filas.forEach((fila) => {
      const parsed = parsearRuta(fila.ruta);
      assert.ok(
        parsed,
        `${plan.nombre}:${fila.linea}: ${fila.id} lleva la ruta «${fila.ruta}», que no es ` +
          `'<modelo>/<esfuerzo>[+delegate]' con modelo en ${ESCALERA_MODELO.join('|')} y ` +
          `esfuerzo en ${ESCALERA_ESFUERZO.join('|')}`
      );
      assert.ok(
        fila.check && fila.check !== '',
        `${plan.nombre}:${fila.linea}: ${fila.id} no tiene check — una ruta sin check no es una tarea`
      );
    });
  });

  test(`${plan.nombre}: ningún id de tarea está repetido`, () => {
    const vistos = Object.create(null);
    plan.filas.forEach((fila) => {
      assert.ok(
        !vistos[fila.id],
        `${plan.nombre}:${fila.linea}: el id ${fila.id} ya aparecía en la línea ${vistos[fila.id]}`
      );
      vistos[fila.id] = fila.linea;
    });
  });

  test(`${plan.nombre}: el resumen por tier dice lo mismo que las filas`, () => {
    assert.ok(plan.resumen.length > 0, 'lleva columna `Route` pero ninguna tabla de tiers');

    const declarado = Object.create(null);
    plan.resumen.forEach((fila) => {
      fila.ids.forEach((id) => {
        assert.ok(
          !declarado[id],
          `${plan.nombre}:${fila.linea}: ${id} aparece dos veces en la tabla de tiers`
        );
        declarado[id] = { ruta: fila.ruta, linea: fila.linea };
      });
    });

    const enFilas = Object.create(null);
    plan.filas.forEach((fila) => { enFilas[fila.id] = fila; });

    plan.filas.forEach((fila) => {
      const d = declarado[fila.id];
      assert.ok(
        d,
        `${plan.nombre}:${fila.linea}: ${fila.id} no aparece en la tabla de tiers`
      );
      assert.equal(
        parsearRuta(d.ruta) && JSON.stringify(parsearRuta(d.ruta)),
        JSON.stringify(parsearRuta(fila.ruta)),
        `${plan.nombre}: ${fila.id} va a «${fila.ruta}» en su fila (línea ${fila.linea}) y a ` +
          `«${d.ruta}» en la tabla de tiers (línea ${d.linea})`
      );
    });

    // Un id del resumen sin fila solo vale si el plan declara su ruta en prosa.
    const huerfanos = Object.keys(declarado).filter((id) => !enFilas[id]);
    assert.ok(
      huerfanos.length <= plan.rutasEnProsa,
      `${plan.nombre}: la tabla de tiers cita ${huerfanos.join(', ')} sin fila de tarea, y el ` +
        `fichero solo declara ${plan.rutasEnProsa} ruta(s) en prosa`
    );
  });

  test(`${plan.nombre}: nombra un único paso más arriesgado, y va al tier de arriba`, () => {
    assert.ok(
      plan.masArriesgado,
      `${plan.nombre}: no se encuentra la línea «El paso más arriesgado corre en el tier de ` +
        'arriba: **<id>**» que pide el skill flywheel-plan §Routing'
    );
    const fila = plan.filas.filter((f) => f.id === plan.masArriesgado);
    assert.equal(
      fila.length,
      1,
      `${plan.nombre}: el paso más arriesgado es «${plan.masArriesgado}», que no casa con ` +
        'exactamente una fila de tarea'
    );
    const parsed = parsearRuta(fila[0].ruta);
    const r = rango(parsed);
    const tope = rango({ modelo: TOPE.modelo, esfuerzo: TOPE.esfuerzo });
    assert.ok(
      r.modelo >= tope.modelo && r.esfuerzo >= tope.esfuerzo,
      `${plan.nombre}:${fila[0].linea}: ${plan.masArriesgado} es el paso más arriesgado pero va ` +
        `a «${fila[0].ruta}»; el tier de arriba es el ${TOPE.tier} ` +
        `(${TOPE.modelo}/${TOPE.esfuerzo}), según ${path.relative(RAIZ, TABLA_TIERS)}`
    );
  });
});

// El guardián tiene que caer con una tabla mal, no solo pasar con las buenas:
// sin esto, un parser que no encuentre ninguna fila daría verde por vacío.
test('el detector caza las rutas ilegales', () => {
  const malas = ['sonnet', 'gpt/high', 'sonnet/altísimo', 'sonnet/high+turbo', 'sonnet/7'];
  malas.forEach((mala) => {
    assert.equal(parsearRuta(mala), null, `debería rechazar «${mala}»`);
  });
});

test('el detector acepta las rutas legales y las normaliza', () => {
  assert.deepEqual(parsearRuta('`haiku/low+delegate`'), {
    modelo: 'haiku', esfuerzo: 'low', delega: true,
  });
  assert.deepEqual(parsearRuta('sonnet/medium'), {
    modelo: 'sonnet', esfuerzo: 'medium', delega: false,
  });
  assert.deepEqual(parsearRuta(' `Opus/High` '), {
    modelo: 'opus', esfuerzo: 'high', delega: false,
  });
});

test('el troceador de filas respeta los `|` dentro de backticks', () => {
  const fila = "| B3 | `sonnet/medium` | `'target-gone'|'none'` | ídem | ídem | TF |";
  assert.deepEqual(
    celdas(fila),
    ['B3', '`sonnet/medium`', "`'target-gone'|'none'`", 'ídem', 'ídem', 'TF']
  );
});
