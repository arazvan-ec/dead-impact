'use strict';

// AutoJS6 ejecuta `src/` sobre Rhino, que acepta ES5 + let/const, arrow
// functions y template strings, pero no el resto de ES2015+. La norma está en
// `docs/flywheel-legacy/specs/close-loot-bag.plan.md` (§Norma de sintaxis) y aquí
// se comprueba por grep sobre el fuente.
//
// La lista no es solo sintaxis: cae aquí todo lo que Rhino NO ejecuta como
// Node. `require.main` es el caso peligroso, porque no revienta — evalua a
// falso y el fichero simplemente no arranca. Un `if (require.main === module)`
// puesto para poder requerir el entrypoint desde un test se lleva por delante
// la app en el movil, en silencio y solo alli.
//
// El grep va sobre el código con comentarios y literales de texto ya retirados:
// un `...` dentro de un comentario o un `?.` dentro de un string no son
// sintaxis y no deben tumbar la suite. Efecto colateral aceptado: lo que viva
// dentro de una interpolación `${...}` tampoco se inspecciona.
//
// Este fichero corre en Node 22, no en Rhino: la norma aplica a lo que ejecuta
// el movil (`src/` y `main.js`, el entrypoint que declara `project.json`), no a
// `test/`. `main.js` entra por nombre y no por vivir en un directorio: es el
// unico fichero de codigo en la raiz, y dejarlo fuera fue justo el hueco que se
// abrio al crearlo (el guardian escaneaba solo `src/`).

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const RAIZ = path.join(__dirname, '..');
const RAIZ_SRC = path.join(RAIZ, 'src');
const ENTRYPOINT = path.join(RAIZ, 'main.js');

// `(?<![.\w$])` evita acusar a una propiedad (`obj.class`) o a un identificador
// que solo contiene la palabra (`module.exports`, `exports.foo`: tras «export»
// va una «s», así que `\b` no casa).
const REGLAS = [
  { nombre: '??', patron: /\?\?/ },
  { nombre: '?.', patron: /\?\.(?![0-9])/ },
  { nombre: 'spread/rest ...', patron: /\.\.\./ },
  { nombre: 'async', patron: /(?<![.\w$])async\b/ },
  { nombre: 'await', patron: /(?<![.\w$])await\b/ },
  { nombre: 'class', patron: /(?<![.\w$])class\b/ },
  { nombre: 'import', patron: /(?<![.\w$])import\b/ },
  { nombre: 'export', patron: /(?<![.\w$])export\b/ },
  // No es sintaxis ES2015+: es un nodismo. Rhino no lo define, asi que un guard
  // de autorun evalua a falso y el entrypoint no corre. Fallo mudo, en el movil.
  { nombre: 'require.main', patron: /(?<![.\w$])require\.main\b/ },
];

// Sustituye comentarios y literales de texto por vacío conservando los saltos
// de línea, para que el número de línea del hallazgo siga siendo el del fichero.
function soloCodigo(fuente) {
  let salida = '';
  let estado = 'codigo';
  let i = 0;
  while (i < fuente.length) {
    const c = fuente[i];
    const siguiente = fuente[i + 1];
    if (estado === 'codigo') {
      if (c === '/' && siguiente === '/') { estado = 'linea'; i += 2; continue; }
      if (c === '/' && siguiente === '*') { estado = 'bloque'; i += 2; continue; }
      if (c === "'" || c === '"' || c === '`') { estado = c; i += 1; continue; }
      salida += c;
      i += 1;
      continue;
    }
    if (estado === 'linea') {
      if (c === '\n') { estado = 'codigo'; salida += '\n'; }
      i += 1;
      continue;
    }
    if (estado === 'bloque') {
      if (c === '*' && siguiente === '/') { estado = 'codigo'; i += 2; continue; }
      if (c === '\n') salida += '\n';
      i += 1;
      continue;
    }
    // dentro de un literal de texto: `estado` es la comilla que lo abrió
    if (c === '\\') { i += 2; continue; }
    if (c === estado) { estado = 'codigo'; i += 1; continue; }
    if (c === '\n') salida += '\n';
    i += 1;
  }
  return salida;
}

function buscarProhibido(fuente) {
  const lineas = soloCodigo(fuente).split('\n');
  const hallazgos = [];
  lineas.forEach((linea, indice) => {
    REGLAS.forEach((regla) => {
      if (regla.patron.test(linea)) hallazgos.push({ regla: regla.nombre, linea: indice + 1 });
    });
  });
  return hallazgos;
}

function ficherosJs(directorio) {
  if (!fs.existsSync(directorio)) return [];
  const entradas = fs.readdirSync(directorio, { withFileTypes: true });
  const encontrados = [];
  entradas.forEach((entrada) => {
    const ruta = path.join(directorio, entrada.name);
    if (entrada.isDirectory()) encontrados.push(...ficherosJs(ruta));
    else if (entrada.name.endsWith('.js')) encontrados.push(ruta);
  });
  return encontrados;
}

test('el detector caza cada construcción prohibida', () => {
  const casos = [
    ['??', 'const a = b ?? c;'],
    ['?.', 'const a = b?.c;'],
    ['spread/rest ...', 'const a = [...b];'],
    ['async', 'const f = async () => 1;'],
    ['await', 'const a = await f();'],
    ['class', 'class Tapper {}'],
    ['import', 'import x from "y";'],
    ['export', 'export const a = 1;'],
    ['require.main', 'if (require.main === module) main();'],
  ];
  casos.forEach(([regla, fuente]) => {
    const reglas = buscarProhibido(fuente).map((h) => h.regla);
    assert.ok(reglas.includes(regla), `no detectó ${regla} en: ${fuente}`);
  });
});

test('el detector no acusa la sintaxis permitida en Rhino', () => {
  const permitido = [
    'const scaling = require("./scaling");',
    'let n = 0;',
    'const suma = (a, b) => a + b;',
    'const s = `punto ${x},${y}`;',
    'module.exports = { toTap: toTap };',
    'exports.toTap = toTap;',
    'const d = cond ? 1 : 2;',
    'const clase = obj.class;',
    'const main = require("./main");',
    'const m = app.require.main;',
    'module.exports = { main: main };',
  ].join('\n');
  assert.deepEqual(buscarProhibido(permitido), []);
});

test('el detector ignora comentarios y literales de texto', () => {
  const fuente = [
    '// spread ... y async/await documentados aquí',
    '/* class Foo {} dentro de un bloque */',
    'const mensaje = "usa a?.b o [...xs]";',
    "const otro = 'export default';",
  ].join('\n');
  assert.deepEqual(buscarProhibido(fuente), []);
});

test('el codigo que corre en el movil cumple la norma de sintaxis de Rhino', () => {
  const infracciones = [];
  const ficheros = ficherosJs(RAIZ_SRC);
  // El entrypoint corre en Rhino igual que `src/`, asi que se vigila igual.
  assert.ok(fs.existsSync(ENTRYPOINT), 'main.js es el entrypoint de project.json: tiene que existir');
  ficheros.push(ENTRYPOINT);
  ficheros.forEach((fichero) => {
    const relativo = path.relative(RAIZ, fichero);
    buscarProhibido(fs.readFileSync(fichero, 'utf8')).forEach((hallazgo) => {
      infracciones.push(`${relativo}:${hallazgo.linea} usa ${hallazgo.regla}`);
    });
  });
  assert.deepEqual(infracciones, [], `sintaxis no soportada por Rhino:\n${infracciones.join('\n')}`);
});

// --- Ámbito compartido: los nombres de nivel superior tienen que ser únicos ---
//
// AutoJS6 carga los módulos con jvm-npm, que NO les da ámbito propio: los
// cuerpos se evalúan todos en uno compartido. Node sí se lo da, así que la
// suite entera puede estar verde y el móvil no arrancar.
//
// Comprobado en dispositivo el 2026-09-13: `const targetStore` declarado en
// main.js:27 y en config-validate.js:15 dio «TypeError: redeclaración de
// variable ("const targetStore" existe)» cargando main.js:22 — antes de que la
// línea 27 llegara a ejecutarse, que es lo que delata que el ámbito es común.
//
// El `const` duplicado al menos avisa. La función duplicada NO: se sobrescribe
// callada y gana la última en cargarse. `recortar` eran dos funciones sin nada
// que ver —recortar un rectángulo a la pantalla (recorder-machine) y truncar un
// id (target-store)— y ganaba la del id por cargarse después, así que el
// grabador dejaba de recortar a los bordes de la pantalla sin que nada fallara.
// Por eso la regla cubre const, let, var, function y class, y no solo lo que
// revienta.
const DECLARACION = /^(?:const|let|var|function|class)\s+([A-Za-z_$][\w$]*)/;

// Nivel superior = columna 0. Lo anidado va indentado y tiene su propio ámbito
// dentro de la función que lo contiene, así que no colisiona entre ficheros.
function nombresDeNivelSuperior(fuente) {
  const nombres = [];
  soloCodigo(fuente).split('\n').forEach((linea, indice) => {
    const encontrado = DECLARACION.exec(linea);
    if (encontrado) nombres.push({ nombre: encontrado[1], linea: indice + 1 });
  });
  return nombres;
}

test('el detector de nombres solo mira el nivel superior', () => {
  const fuente = [
    'const visible = 1;',
    'function visibleF() {',
    '  const anidado = 2;',
    '  function anidadaF() {}',
    '}',
    '// const enComentario = 3;',
    'const texto = "const enTexto = 4;";',
  ].join('\n');
  const nombres = nombresDeNivelSuperior(fuente).map((d) => d.nombre);
  assert.deepEqual(nombres, ['visible', 'visibleF', 'texto']);
});

test('ningún nombre de nivel superior se declara en dos ficheros del móvil', () => {
  const ficheros = ficherosJs(RAIZ_SRC);
  ficheros.push(ENTRYPOINT);
  const porNombre = new Map();
  ficheros.forEach((fichero) => {
    const relativo = path.relative(RAIZ, fichero);
    nombresDeNivelSuperior(fs.readFileSync(fichero, 'utf8')).forEach((declarado) => {
      if (!porNombre.has(declarado.nombre)) porNombre.set(declarado.nombre, []);
      porNombre.get(declarado.nombre).push(`${relativo}:${declarado.linea}`);
    });
  });
  const colisiones = [];
  porNombre.forEach((sitios, nombre) => {
    if (sitios.length > 1) colisiones.push(`${nombre} — ${sitios.join('  ')}`);
  });
  assert.deepEqual(colisiones, [], `nombres declarados en más de un fichero (en el móvil comparten ámbito):\n${colisiones.join('\n')}`);
});

// Lo mismo contra los globals de AutoJS6: el ámbito compartido también es el
// suyo. El 2026-11-26 el `const settings` de main.js chocó con el módulo global
// `settings` de una versión nueva de AutoJS6 y el script murió al arrancar.
const RUTA_GLOBALES = path.join(__dirname, 'autojs-globales.txt');

test('ningún nombre de nivel superior del móvil pisa un global de AutoJS6', () => {
  const reservados = new Set(fs.readFileSync(RUTA_GLOBALES, 'utf8').split('\n')
    .map((linea) => linea.trim()).filter((linea) => linea && linea.charAt(0) !== '#'));
  assert.ok(reservados.has('settings'), 'la lista de globals de AutoJS6 está vacía o rota');
  const ficheros = ficherosJs(RAIZ_SRC);
  ficheros.push(ENTRYPOINT);
  const pisados = [];
  ficheros.forEach((fichero) => {
    nombresDeNivelSuperior(fs.readFileSync(fichero, 'utf8')).forEach((declarado) => {
      if (reservados.has(declarado.nombre)) {
        pisados.push(`${declarado.nombre} — ${path.relative(RAIZ, fichero)}:${declarado.linea}`);
      }
    });
  });
  assert.deepEqual(pisados, [], `nombres que ya son globals de AutoJS6 (renómbralos):\n${pisados.join('\n')}`);
});

// --- La API de AutoJS6 que el codigo invoca tiene que EXISTIR ---------------
//
// Un mock no puede validar que un metodo exista: solo confirma la suposicion
// con la que se escribio. Tres vueltas de dispositivo lo demostraron con la
// suite en verde — `floaty.checkPermission` (era `hasPermission`),
// `runtime.getImages` (no existe) y `window.on` (no existe: son las vistas
// hijas). Contra eso solo vale una fuente externa, y la hay: las declaraciones
// oficiales de AutoJS6, congeladas en `test/autojs-api.txt`.
//
// Lo que esto NO cubre: los metodos de los objetos que devuelve la API (una
// ventana, una vista, un Image). Esos los sujeta la fidelidad de los dobles.
const RUTA_API = path.join(__dirname, 'autojs-api.txt');

function apiDeclarada() {
  const permitidos = {};
  fs.readFileSync(RUTA_API, 'utf8').split('\n').forEach((linea) => {
    const limpia = linea.trim();
    if (!limpia || limpia.charAt(0) === '#') return;
    const punto = limpia.indexOf('.');
    const global = limpia.slice(0, punto);
    if (!permitidos[global]) permitidos[global] = [];
    permitidos[global].push(limpia.slice(punto + 1));
  });
  return permitidos;
}

test('el snapshot de la API de AutoJS6 existe y trae los globales que usamos', () => {
  const permitidos = apiDeclarada();
  ['floaty', 'images', 'files', 'dialogs', 'device', 'ui', 'threads', 'console'].forEach((global) => {
    assert.ok(permitidos[global] && permitidos[global].length > 0, `sin superficie para '${global}'`);
  });
  assert.ok(permitidos.floaty.indexOf('hasPermission') !== -1, 'hasPermission es el nombre real');
  assert.equal(permitidos.floaty.indexOf('checkPermission'), -1,
    'checkPermission NO existe: si reaparece aquí, el snapshot está mal generado');
});

test('el código del móvil solo llama a métodos que AutoJS6 declara', () => {
  const permitidos = apiDeclarada();
  const globales = Object.keys(permitidos);
  const ficheros = ficherosJs(RAIZ_SRC);
  ficheros.push(ENTRYPOINT);

  const inventados = [];
  ficheros.forEach((fichero) => {
    const relativo = path.relative(RAIZ, fichero);
    soloCodigo(fs.readFileSync(fichero, 'utf8')).split('\n').forEach((linea, indice) => {
      globales.forEach((global) => {
        const patron = new RegExp('(?:^|[^.\\w$])' + global + '\\.([A-Za-z_$][\\w$]*)', 'g');
        let encontrado;
        while ((encontrado = patron.exec(linea)) !== null) {
          if (permitidos[global].indexOf(encontrado[1]) === -1) {
            inventados.push(`${relativo}:${indice + 1} usa ${global}.${encontrado[1]}`);
          }
        }
      });
    });
  });

  assert.deepEqual(inventados, [],
    `métodos que AutoJS6 no declara (si la doc los respalda, regenera test/autojs-api.txt):\n${inventados.join('\n')}`);
});
