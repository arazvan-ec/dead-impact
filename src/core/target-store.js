'use strict';

// Store de targets por capas: JS puro, sin globals de AutoJS6 y sin requires
// fuera de este directorio.
//
// Dos capas de la MISMA forma —repo (`src/config/targets.js`, versionada) y
// device (`data/targets.json`, la que escribe el móvil al grabar)— que se
// funden por campo sobre la unión de ids. Que compartan forma es lo que hace
// que un registro device con un id del repo sea, por construcción, una capa de
// ajustes (`{mode}` hoy, `threshold` mañana): no hay distinción
// completo/parcial ni whitelist de campos. El schema persistido lo fija
// `.claude/flywheel/DATA.md`; las reglas de política sobre él (qué campo puede
// venir de qué capa) las fija `overlay-config-mode.plan.md` §Contratos.
//
// Aquí no hay `parse` ni `serialize`: el texto JSON lo toca solo `store-fs.js`,
// que es quien lee y escribe el fichero.

const tieneClavePropia = Object.prototype.hasOwnProperty;

// `true` solo si `id` es una clave PROPIA de `mapa`. Los ids nacen de texto del
// usuario (`slugify`), así que un `toString` o un `constructor` llegarían aquí
// como ids normales: `mapa[id]` los encontraría heredados del prototipo y el
// store confundiría herencia con dato.
function tiene(mapa, id) {
  return !!mapa && typeof mapa === 'object' && tieneClavePropia.call(mapa, id);
}

function objetoO(valor) {
  return valor && typeof valor === 'object' ? valor : {};
}

// merge(repoTargets, deviceTargets) → targets
// Un registro por cada id de la UNIÓN de las dos capas, con la capa device
// pisando campo a campo lo que declara. Ninguna capa se muta y ningún registro
// del resultado aliasa un registro de entrada: quien recibe el fundido puede
// escribir en él (el panel conmuta `mode`) sin tocar la config del repo.
function merge(repoTargets, deviceTargets) {
  const repo = objetoO(repoTargets);
  const device = objetoO(deviceTargets);
  const targets = {};
  Object.keys(repo).forEach((id) => {
    if (!idUsable(id)) return;
    targets[id] = Object.assign({}, repo[id]);
  });
  Object.keys(device).forEach((id) => {
    if (!idUsable(id)) return;
    targets[id] = Object.assign({}, targets[id], sinFallback(device[id]));
  });
  return targets;
}

// La capa device NO aporta `fallback`, NUNCA, y aquí es por construcción y no
// por validación. `validate` decide la capa por el ID (`sourceOf`), así que un
// registro device con el id de un target del repo cuenta como repo y su
// `fallback` pasaba el filtro: bastaba editar `data/targets.json` a mano para
// encender el tap a ciegas por coordenadas sin haberlas calibrado, que es la
// salvaguarda mayor del spec. Quien declare `fallback` ahí no se queda además
// sin aviso: el composition root lo pone en cuarentena al ver la capa cruda.
function sinFallback(registro) {
  const entrada = objetoO(registro);
  if (entrada.fallback === undefined) return entrada;
  const salida = {};
  Object.keys(entrada).forEach((clave) => {
    if (clave !== 'fallback') salida[clave] = entrada[clave];
  });
  return salida;
}

// Un id que viene de un JSON escrito fuera de `slugify` puede ser cualquier
// cadena, y `targets[id] = …` con `'__proto__'` no crea una entrada: cambia el
// prototipo del objeto y el registro desaparece del fundido en silencio. Es la
// misma defensa que `tiene()` hace con `hasOwnProperty`, en el otro sentido.
function idUsable(id) {
  return id !== '__proto__' && id !== 'constructor' && id !== 'prototype';
}

// sourceOf(id, repoTargets) → 'repo' | 'device'
// El origen se DERIVA de estar o no en la capa repo; nunca se persiste en el
// registro. Un campo `source` guardado se quedaría atrás en cuanto una entrada
// grabada se promocionara a `targets.js`.
function sourceOf(id, repoTargets) {
  return tiene(repoTargets, id) ? 'repo' : 'device';
}

// --- espacio de ids -------------------------------------------------------
//
// Las dos capas comparten espacio de ids y forma de id, porque promocionar una
// entrada grabada a `src/config/targets.js` es copiarla tal cual. La forma la
// fija `.claude/flywheel/processes/add-tap-task.md` §Rules regla 1: kebab-case,
// 3–32 caracteres y `^[a-z0-9]([a-z0-9-]*[a-z0-9])?$`.

const MAX_ID = 32;
const ALFANUMERICO = /^[a-z0-9]$/;

// Plegado a ASCII por tabla y no por `String.prototype.normalize`: Rhino no
// garantiza `normalize`, y sin plegar, `Botón` daría `bot-n` — dos nombres
// distintos colisionando en el mismo id. Se aplica sobre el texto ya en
// minúsculas, así que la tabla solo lleva minúsculas. Las dos cadenas son
// posicionales: tienen que medir lo mismo.
const ACENTOS = 'áàäâãåéèëêíìïîóòöôõúùüûñçýÿ';
const PLANOS = 'aaaaaaeeeeiiiiooooouuuuncyy';

// Guiones repetidos a uno solo y ninguno en los bordes.
function colapsar(texto) {
  return texto.replace(/-+/g, '-').replace(/^-/, '').replace(/-$/, '');
}

// Recorta a `MAX_ID` sin dejar el guion colgando que deja un corte a mitad de
// separador: `abc-def-` no casa con la forma del id.
function recortarId(id) {
  return id.length <= MAX_ID ? id : id.slice(0, MAX_ID).replace(/-$/, '');
}

// slugify(texto) → id
// Normaliza la FORMA del id; no puede inventar caracteres, así que el mínimo de
// 3 no se fuerza aquí: un texto sin nada usable devuelve '' y es el flujo que
// pide el nombre (Stream E) quien vuelve a preguntar. Todo lo que devuelve
// distinto de '' casa con la forma del id.
function slugify(texto) {
  const fuente = typeof texto === 'string' ? texto.toLowerCase() : '';
  let salida = '';
  for (let i = 0; i < fuente.length; i++) {
    const caracter = fuente.charAt(i);
    const acento = ACENTOS.indexOf(caracter);
    const plano = acento === -1 ? caracter : PLANOS.charAt(acento);
    salida += ALFANUMERICO.test(plano) ? plano : '-';
  }
  return recortarId(colapsar(salida));
}

// `tomados` llega como el mapa de la unión (`merge`) o como lista de ids: el
// llamador tiene una u otra según el punto del flujo, y obligarle a convertir
// en cada llamada es una forma fácil de equivocarse.
function estaTomado(tomados, id) {
  if (Array.isArray(tomados)) return tomados.indexOf(id) !== -1;
  return tiene(tomados, id);
}

// uniqueId(base, tomados) → id
// `base`, `base-2`, `base-3`… El sufijo no puede sacar el id de los 32
// caracteres, así que la base se recorta para dejarle sitio.
function uniqueId(base, tomados) {
  if (!base) return '';
  if (!estaTomado(tomados, base)) return base;
  for (let n = 2; ; n++) {
    const sufijo = '-' + n;
    const raiz = colapsar(base.slice(0, MAX_ID - sufijo.length));
    const candidato = raiz + sufijo;
    if (!estaTomado(tomados, candidato)) return candidato;
  }
}

// resolveId(texto, repoTargets, deviceTargets) → {id, status}
//   'repo-conflict' ⇒ el flujo lo RECHAZA (salvaguarda §S del spec: un id ya
//     presente en el repo no se puede grabar; la capa device no lleva
//     `fallback`, así que grabarlo degradaría una automatización calibrada).
//   'device-exists' ⇒ pide confirmar, y si no se confirma el flujo reintenta
//     con `uniqueId` sobre la unión.
// El repo se mira primero: un id en las dos capas es rechazo, no confirmación.
function resolveId(texto, repoTargets, deviceTargets) {
  const id = slugify(texto);
  let status = 'free';
  if (sourceOf(id, repoTargets) === 'repo') status = 'repo-conflict';
  else if (tiene(deviceTargets, id)) status = 'device-exists';
  return { id: id, status: status };
}

// --- modos ----------------------------------------------------------------

// Los modos y su default viven AQUÍ y `config-validate` los importa de aquí,
// en vez de llevar cada módulo su copia. `toggleMode` decide la transición y
// `effective` resuelve la ausencia: si los dos llevaran su propia lista y su
// propio default, la fila que pinta el panel y la que ejecuta el watcher
// discreparían para la misma entrada en cuanto una de las dos cambiara. El
// sentido del require es el único posible: `config-validate` ya requiere este
// módulo, y al revés sería un ciclo.
const MODOS = ['off', 'detect', 'act'];
const MODO_POR_DEFECTO = 'act';

// toggleMode(actual, fila) → modo
// Única dueña de la transición de modos, y la aplica quien tiene el store
// (`overlay.js`), no el panel: `src/autojs/` no puede requerir `src/core/`.
//
//   detector: off→detect ; detect|act→off   (apagar el detector apaga la acción)
//   action:   act→detect ; off|detect→act   (encender la acción enciende el detector)
//
// Las dos implicaciones son la razón de que esto sea una función y no dos
// booleanos independientes: «acción encendida con el detector apagado» no
// existe por construcción, no por una validación posterior que alguien pueda
// saltarse. Con el detector en `off` no hay match ni máquina, así que un `act`
// superviviente sería una acción sobre un detector que no corre.
function toggleMode(actual, fila) {
  const modo = MODOS.indexOf(actual) === -1 ? MODO_POR_DEFECTO : actual;
  if (fila === 'detector') return modo === 'off' ? 'detect' : 'off';
  if (fila === 'action') return modo === 'act' ? 'detect' : 'act';
  return modo;
}

module.exports = {
  MODOS: MODOS,
  MODO_POR_DEFECTO: MODO_POR_DEFECTO,
  merge: merge,
  sourceOf: sourceOf,
  toggleMode: toggleMode,
  slugify: slugify,
  uniqueId: uniqueId,
  resolveId: resolveId,
};
