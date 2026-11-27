'use strict';

// `src/autojs/places.js` es la política de 📍: primer pulsación = referencia y
// (0, 0); después, localizar contra ella; sin consenso, NADA se guarda. Los
// colaboradores son dobles que apuntan lo que se les pide y en qué orden, y las
// imágenes cuentan cuántas veces se reciclan.

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const place = require('../src/core/place');

const RUTA = path.join(__dirname, '..', 'src', 'autojs', 'places.js');
const { createPlaces } = require(RUTA);

const REF = 'referencia.png@277x273';

function imagen(nombre) {
  const i = { nombre: nombre, recycleCount: 0, width: 277, height: 273 };
  i.recycle = function () { i.recycleCount += 1; };
  return i;
}

// `o.referencia`: lo que devuelve readReference. `o.localiza`: el resultado de
// localize. `o.nombre`: lo que contesta el owner al nombre (undefined = «null»,
// cancelar). `o.ids`: ids que ya existen. `o.confirma`: respuesta a «¿sustituyo?».
function armar(o) {
  const op = o || {};
  const registro = { logs: [], estados: [], orden: [], asks: [], confirms: [], saved: [], refs: [], localiza: [] };
  const actual = imagen('actual');
  const referencia = op.referencia === undefined ? { exists: true, image: imagen('referencia') } : op.referencia;
  const deps = {
    log: (t) => { registro.logs.push(t); },
    setStatus: (t) => { registro.estados.push(t); },
    prompts: {
      ask: (t, d) => { registro.orden.push('ask'); registro.asks.push([t, d]); return op.nombre === undefined ? null : op.nombre; },
      confirm: (t) => { registro.orden.push('confirm'); registro.confirms.push(t); return op.confirma === true; },
    },
    minimap: {
      // `current`: el minimapa para comparar con una referencia que existe.
      // `reference`: el que va a SER la referencia (doble toma, exigente).
      current: () => { registro.orden.push('current'); return op.toma || { image: actual }; },
      reference: () => { registro.orden.push('reference'); return op.toma || { image: actual }; },
      localize: (ref, act) => {
        registro.orden.push('localize');
        registro.localiza.push([ref, act]);
        return op.localiza || { ok: true, x: -23, y: 4.5, agree: 2 };
      },
    },
    fromName: place.fromName,
    referenceName: 'referencia.png',
    refOf: place.refOf,
    // Los sitios que ya hay en disco. `op.ids` son los de la referencia de
    // ahora (277x273); `op.enDisco` da la lista entera, {id, ref}.
    placesOnDisk: () => op.enDisco || (op.ids || []).map((id) => ({ id: id, ref: REF })),
    readReference: () => { registro.orden.push('readReference'); return referencia; },
    saveReference: (img) => { registro.orden.push('saveReference'); registro.refs.push(img); return op.refOk !== false; },
    savePlace: (p) => { registro.orden.push('savePlace'); registro.saved.push(p); return op.placeOk !== false; },
  };
  const sinBurbuja = (fn) => { registro.orden.push('oculta'); const r = fn(); registro.orden.push('visible'); return r; };
  return { places: createPlaces(deps), registro: registro, actual: actual, referencia: referencia, sinBurbuja: sinBurbuja };
}

test('sin referencia: el minimapa de ahora pasa a ser la referencia y el sitio queda en (0, 0)', () => {
  const t = armar({ referencia: { exists: false, image: null }, nombre: 'Fundición' });

  assert.equal(t.places.mark(t.sinBurbuja), true);

  assert.deepEqual(t.registro.refs, [t.actual], 'la referencia es el minimapa recién capturado');
  assert.deepEqual(t.registro.saved, [{ id: 'fundicion', title: 'Fundición', x: 0, y: 0, ref: REF }]);
  assert.deepEqual(t.registro.localiza, [], 'no hay con qué localizar');
  assert.ok(t.registro.logs.includes('sitio: fundicion en (0, 0)'));
  assert.match(t.registro.estados[t.registro.estados.length - 1], /Referencia creada.*Fundición.*\(0, 0\)/);
  assert.ok(t.registro.orden.indexOf('saveReference') < t.registro.orden.indexOf('savePlace'),
    'la referencia va antes que el sitio: un (0, 0) sin referencia no sirve');
});

test('con referencia: localiza contra ella y guarda el sitio en lo localizado', () => {
  const t = armar({ nombre: 'Fundición' });

  assert.equal(t.places.mark(t.sinBurbuja), true);

  assert.deepEqual(t.registro.localiza, [[t.referencia.image, t.actual]]);
  assert.deepEqual(t.registro.refs, [], 'la referencia NO se reescribe');
  assert.deepEqual(t.registro.saved, [{ id: 'fundicion', title: 'Fundición', x: -23, y: 4.5, ref: REF }]);
  assert.ok(t.registro.logs.includes('sitio: fundicion en (-23, 4.5)'));
  assert.deepEqual(t.registro.asks, [['Nombre del sitio', '']]);
});

test('sin consenso: lo dice en la burbuja y en el log, no pregunta el nombre y no guarda NADA', () => {
  const t = armar({ localiza: { ok: false, reason: 'los trozos no coinciden (±3 px): (23, -1) (31, 4)' }, nombre: 'x' });

  assert.equal(t.places.mark(t.sinBurbuja), false);

  assert.ok(t.registro.logs.includes('sitio: no localizado (los trozos no coinciden (±3 px): (23, -1) (31, 4))'));
  assert.match(t.registro.estados[0], /No localizado: los trozos no coinciden.*No guardo nada/);
  assert.deepEqual(t.registro.asks, [], 'no se pide un nombre para algo que no se va a guardar');
  assert.deepEqual(t.registro.saved, []);
  assert.deepEqual(t.registro.refs, []);
});

test('sin captura o con otra resolución: es un no localizado, y no se guarda ni una referencia', () => {
  const t = armar({ referencia: { exists: false, image: null }, toma: { error: 'sin captura de pantalla' }, nombre: 'x' });

  assert.equal(t.places.mark(t.sinBurbuja), false);

  assert.ok(t.registro.logs.includes('sitio: no localizado (sin captura de pantalla)'));
  assert.deepEqual(t.registro.refs, []);
  assert.deepEqual(t.registro.saved, []);
});

test('una referencia que existe pero no se lee NO se sustituye por otra', () => {
  const t = armar({ referencia: { exists: true, image: null }, nombre: 'x' });

  assert.equal(t.places.mark(t.sinBurbuja), false);

  assert.ok(t.registro.logs.includes('sitio: no localizado (la referencia no se puede leer)'));
  assert.deepEqual(t.registro.refs, [], 'crear otra invalidaría todos los sitios guardados');
  assert.deepEqual(t.registro.saved, []);
  assert.deepEqual(t.registro.localiza, []);
});

test('nombre cancelado, vacío o inválido: no se guarda nada, tampoco la referencia del primer 📍', () => {
  [undefined, '', '   ', '¡¡!!'].forEach((nombre) => {
    const t = armar({ referencia: { exists: false, image: null }, nombre: nombre });
    assert.equal(t.places.mark(t.sinBurbuja), false, `nombre ${JSON.stringify(nombre)}`);
    assert.deepEqual(t.registro.refs, []);
    assert.deepEqual(t.registro.saved, []);
    assert.ok(t.registro.logs.some((l) => /^sitio: localizado en \(0, 0\) pero .*no se guarda$/.test(l)));
  });
});

test('un sitio que ya existe se sustituye solo si el owner lo confirma', () => {
  const no = armar({ nombre: 'Fundición', ids: ['fundicion'], confirma: false });
  assert.equal(no.places.mark(no.sinBurbuja), false);
  assert.deepEqual(no.registro.saved, []);
  assert.match(no.registro.confirms[0], /fundicion/);

  const si = armar({ nombre: 'Fundición', ids: ['fundicion'], confirma: true });
  assert.equal(si.places.mark(si.sinBurbuja), true);
  assert.equal(si.registro.saved.length, 1);

  const libre = armar({ nombre: 'Fundición', ids: ['otro'] });
  libre.places.mark(libre.sinBurbuja);
  assert.deepEqual(libre.registro.confirms, [], 'sin choque no se pregunta');
});

test('si la referencia no se puede guardar, no se guarda el sitio; si el sitio no, se dice', () => {
  const r = armar({ referencia: { exists: false, image: null }, nombre: 'A1', refOk: false });
  assert.equal(r.places.mark(r.sinBurbuja), false);
  assert.deepEqual(r.registro.saved, []);
  assert.match(r.registro.estados[r.registro.estados.length - 1], /No pude guardar la referencia/);

  const s = armar({ nombre: 'A1', placeOk: false });
  assert.equal(s.places.mark(s.sinBurbuja), false);
  assert.match(s.registro.estados[s.registro.estados.length - 1], /No pude guardar «A1»/);
  assert.ok(!s.registro.logs.some((l) => /^sitio: a1 en/.test(l)), 'no se anuncia un sitio que no se guardó');
});

test('la burbuja se oculta SOLO para capturar: el nombre se pregunta con ella ya visible', () => {
  const t = armar({ nombre: 'A1' });
  t.places.mark(t.sinBurbuja);
  assert.deepEqual(t.registro.orden.slice(0, 4), ['readReference', 'oculta', 'current', 'visible']);
  assert.ok(t.registro.orden.indexOf('ask') > t.registro.orden.indexOf('visible'));
});

test('recicla el minimapa y la referencia en TODOS los caminos, y nada más', () => {
  const casos = [
    { nombre: 'A1' },
    { nombre: undefined },
    { localiza: { ok: false, reason: 'r' } },
    { placeOk: false, nombre: 'A1' },
  ];
  casos.forEach((caso) => {
    const t = armar(caso);
    t.places.mark(t.sinBurbuja);
    assert.equal(t.actual.recycleCount, 1, JSON.stringify(caso));
    assert.equal(t.referencia.image.recycleCount, 1, JSON.stringify(caso));
  });
});

test('un recicle que lanza no tumba el 📍', () => {
  const t = armar({ nombre: 'A1' });
  t.actual.recycle = function () { throw new Error('ya reciclada'); };
  assert.equal(t.places.mark(t.sinBurbuja), true);
  assert.ok(t.registro.logs.some((l) => /no se pudo liberar una imagen/.test(l)));
});

test('la toma que va a SER la referencia es la exigente; contra una que existe basta la normal', () => {
  const nueva = armar({ referencia: { exists: false, image: null }, nombre: 'A1' });
  nueva.places.mark(nueva.sinBurbuja);
  assert.deepEqual(nueva.registro.orden.filter((o) => o === 'current' || o === 'reference'), ['reference']);

  const vieja = armar({ nombre: 'A1' });
  vieja.places.mark(vieja.sinBurbuja);
  assert.deepEqual(vieja.registro.orden.filter((o) => o === 'current' || o === 'reference'), ['current']);
});

test('si las dos tomas de la referencia no coinciden: se dice y no se guarda NADA, ni referencia ni sitio', () => {
  const t = armar({
    referencia: { exists: false, image: null },
    toma: { error: 'el minimapa se movió entre dos tomas (9, 0), no creo la referencia' },
    nombre: 'A1',
  });

  assert.equal(t.places.mark(t.sinBurbuja), false);

  assert.match(t.registro.estados[0], /No localizado: el minimapa se movió.*No guardo nada/);
  assert.deepEqual(t.registro.refs, []);
  assert.deepEqual(t.registro.saved, []);
  assert.deepEqual(t.registro.asks, []);
});

test('una referencia ilegible se rechaza ANTES de capturar nada', () => {
  const t = armar({ referencia: { exists: true, image: null }, nombre: 'x' });
  t.places.mark(t.sinBurbuja);
  assert.deepEqual(t.registro.orden, ['readReference']);
});

test('la referencia nueva se mide con el tamaño de ESA toma, y el sitio nuevo guarda contra cuál se midió', () => {
  const t = armar({ referencia: { exists: false, image: null }, nombre: 'A1' });
  t.actual.width = 450;
  t.actual.height = 455;
  t.places.mark(t.sinBurbuja);
  assert.equal(t.registro.saved[0].ref, 'referencia.png@450x455');

  const u = armar({ nombre: 'A1' });
  u.places.mark(u.sinBurbuja);
  assert.equal(u.registro.saved[0].ref, 'referencia.png@277x273', 'con referencia, la de la referencia leída');
});

test('sin referencia pero con sitios en data/places/: no crea otra referencia ni captura, y dice qué hacer', () => {
  const t = armar({
    referencia: { exists: false, image: null },
    enDisco: [{ id: 'fundicion', ref: REF }],
    nombre: 'A1',
  });

  assert.equal(t.places.mark(t.sinBurbuja), false);

  assert.match(t.registro.estados[0], /1 sitio\(s\) en data\/places\/ y falta referencia\.png: restáurala o borra data\/places\/.*No guardo nada/);
  assert.deepEqual(t.registro.orden, ['readReference'], 'ni oculta la burbuja ni captura');
  assert.deepEqual(t.registro.refs, []);
  assert.deepEqual(t.registro.saved, []);
});

test('sitios medidos con otra referencia (o sin marca) bloquean 📍 antes de capturar', () => {
  [
    [{ id: 'a', ref: REF }, { id: 'viejo', ref: 'referencia.png@450x455' }],
    [{ id: 'sinmarca', ref: null }],
  ].forEach((enDisco) => {
    const t = armar({ enDisco: enDisco, nombre: 'A1' });
    assert.equal(t.places.mark(t.sinBurbuja), false);
    assert.match(t.registro.estados[0], /otra referencia \((viejo|sinmarca)\).*borra data\/places\/ o restaura la referencia.*No guardo nada/);
    assert.deepEqual(t.registro.orden, ['readReference']);
    assert.deepEqual(t.registro.saved, []);
  });
});

test('sitios de la misma referencia no estorban', () => {
  const t = armar({ enDisco: [{ id: 'a', ref: REF }, { id: 'b', ref: REF }], nombre: 'A1' });
  assert.equal(t.places.mark(t.sinBurbuja), true);
});

test('sin referencia y sin sitios: el primer 📍 sigue creándola', () => {
  const t = armar({ referencia: { exists: false, image: null }, enDisco: [], nombre: 'A1' });
  assert.equal(t.places.mark(t.sinBurbuja), true);
});
