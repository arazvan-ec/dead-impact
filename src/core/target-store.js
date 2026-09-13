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
    targets[id] = Object.assign({}, repo[id]);
  });
  Object.keys(device).forEach((id) => {
    targets[id] = Object.assign({}, targets[id], device[id]);
  });
  return targets;
}

// sourceOf(id, repoTargets) → 'repo' | 'device'
// El origen se DERIVA de estar o no en la capa repo; nunca se persiste en el
// registro. Un campo `source` guardado se quedaría atrás en cuanto una entrada
// grabada se promocionara a `targets.js`.
function sourceOf(id, repoTargets) {
  return tiene(repoTargets, id) ? 'repo' : 'device';
}

module.exports = {
  merge: merge,
  sourceOf: sourceOf,
};
