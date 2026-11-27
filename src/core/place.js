'use strict';

// Un sitio guardado (docs/plans/campamento-flows.md §PR-4b): `{id, title, x, y,
// ref}` con (x, y) en px del minimapa de referencia, tal como lo localiza
// `minimap-locate`. `ref` dice contra QUÉ referencia se midió
// (`<fichero>@<ancho>x<alto>`, p. ej. `referencia.png@277x273`): con otra
// referencia, (x, y) ya no significa nada, y sin esa marca no habría forma de
// enterarse. Vive en `data/places/<id>.json`. Este módulo es la forma del dato:
// de un nombre del owner a un sitio válido, y la comprobación que se repite justo
// antes de tocar el disco (como `validateRoute` con las rutas).

const sitioTargetStore = require('./target-store');

// La forma del id es la de las rutas y los targets: acaba siendo el nombre de
// fichero `data/places/<id>.json` y no puede salirse de su carpeta.
const SITIO_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const SITIO_ID_MAX = 32;
// `ref`: nombre de fichero (sin carpeta) y tamaño en px.
const SITIO_REF = /^[A-Za-z0-9._-]+@[1-9][0-9]*x[1-9][0-9]*$/;

function sitioEsNumero(valor) {
  return typeof valor === 'number' && isFinite(valor);
}

// refOf(fichero, imagen) → 'referencia.png@277x273'. `imagen` tiene width y height.
function sitioRefOf(fichero, imagen) {
  return fichero + '@' + imagen.width + 'x' + imagen.height;
}

// fromName(text, pos, ref) → {ok: true, place} | {ok: false, reason}
// `pos` es `{x, y}`; `ref`, la marca de `refOf`. El nombre se pliega a ASCII con
// `slugify` (el mismo que usan las rutas): «../x» o «a/b» no llegan a ser una
// ruta de disco.
function sitioFromName(text, pos, ref) {
  const titulo = typeof text === 'string' ? text.trim() : '';
  if (titulo === '') return { ok: false, reason: 'sin nombre' };
  const id = sitioTargetStore.slugify(titulo);
  if (id === '') return { ok: false, reason: 'nombre no válido: usa letras o números' };
  return { ok: true, place: { id: id, title: titulo, x: pos.x, y: pos.y, ref: ref } };
}

// nextName(ids) → 'sitio-<n>', con la primera n ≥ 1 que no está en `ids`. Es el
// nombre que 📍 pone solo: el diálogo de nombre confundía al owner (7 de 10
// pulsaciones acabaron en «sin nombre», medido en el móvil el 2026-11-27).
function sitioSiguienteNombre(ids) {
  const usados = Array.isArray(ids) ? ids : [];
  let n = 1;
  while (usados.indexOf('sitio-' + n) !== -1) n += 1;
  return 'sitio-' + n;
}

// validate(place) → {ok: true} | {ok: false, errors: [string]}
function sitioValidate(place) {
  const errors = [];
  if (!place || typeof place !== 'object' || Array.isArray(place)) {
    return { ok: false, errors: ['place debe ser un objeto'] };
  }
  if (typeof place.id !== 'string' || place.id.length > SITIO_ID_MAX || !SITIO_ID.test(place.id)) {
    errors.push('place.id debe ser kebab-case (a-z, 0-9 y guiones), de 1 a ' + SITIO_ID_MAX + ' caracteres');
  }
  if (typeof place.title !== 'string' || place.title === '') errors.push('place.title debe ser un texto no vacío');
  if (!sitioEsNumero(place.x) || !sitioEsNumero(place.y)) errors.push('place.x y place.y deben ser números');
  if (typeof place.ref !== 'string' || !SITIO_REF.test(place.ref)) {
    errors.push('place.ref debe ser <fichero>@<ancho>x<alto>, la referencia con la que se midió');
  }
  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors };
}

module.exports = {
  fromName: sitioFromName,
  validate: sitioValidate,
  refOf: sitioRefOf,
  nextName: sitioSiguienteNombre,
};
