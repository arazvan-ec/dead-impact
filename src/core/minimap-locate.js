'use strict';

// Localizador del minimapa (docs/plans/campamento-flows.md §PR-4b). El minimapa
// está centrado en el personaje y su contenido se mueve al revés de lo que anda,
// así que buscar trozos del minimapa ACTUAL dentro de uno de REFERENCIA da dónde
// está el personaje respecto al punto donde se hizo la referencia. Buscar cada
// trozo es del adaptador (`src/autojs/minimap.js`); este módulo solo decide, con
// lo que encontró cada trozo, si hay posición o no. Puro: se prueba en Node sin
// imágenes.
//
// Por qué consenso y no «el primero que encuentre»: la sonda del 2026-11-27 en el
// móvil midió que dos trozos coinciden al píxel en 3 de 4 tramos y discrepan 8 px
// en el cuarto. Un trozo solo, o dos que no coinciden, no dicen cuál es el bueno:
// se prefiere no localizar a navegar con una posición equivocada.

// Lo que un trozo puede haber encontrado: `{x, y}` (desplazamiento del personaje
// en px de minimapa: andar hacia arriba da y negativa) o `null` (no lo encontró).
function minimapaEncontrado(resultado) {
  return !!resultado && typeof resultado.x === 'number' && isFinite(resultado.x)
    && typeof resultado.y === 'number' && isFinite(resultado.y);
}

function minimapaCoinciden(a, b, tolerancia) {
  return Math.abs(a.x - b.x) <= tolerancia && Math.abs(a.y - b.y) <= tolerancia;
}

// El grupo más grande en el que TODOS coinciden con TODOS (no solo con el que lo
// abre): con tres trozos A~B y B~C pero A≁C, aceptar los tres daría una media que
// ni A ni C respaldan. A igual tamaño gana el primero.
function minimapaMejorGrupo(encontrados, tolerancia) {
  let mejor = [];
  encontrados.forEach((ancla) => {
    const grupo = [ancla];
    encontrados.forEach((otro) => {
      if (otro === ancla) return;
      if (grupo.every((miembro) => minimapaCoinciden(miembro, otro, tolerancia))) grupo.push(otro);
    });
    if (grupo.length > mejor.length) mejor = grupo;
  });
  return mejor;
}

// Décima de píxel: la media de dos enteros ya es .5 y la de tres, un periódico
// que no se quiere ver en un JSON ni en un log. Más fino que la precisión real
// del localizador (~1-3 px).
function minimapaDecima(n) {
  return Math.round(n * 10) / 10;
}

function minimapaTexto(r) {
  return '(' + r.x + ', ' + r.y + ')';
}

// locate(results, tolerancePx) → {ok: true, x, y, agree} | {ok: false, reason}
// `results`: un elemento por trozo, `{x, y}` o `null`. Hay posición solo si al
// menos DOS trozos coinciden dentro de ±`tolerancePx` en cada eje; es la media
// del grupo que coincide (`agree` = cuántos). Un trozo que discrepa se ignora.
function minimapaLocate(results, tolerancePx) {
  const lista = Array.isArray(results) ? results : [];
  const encontrados = lista.filter(minimapaEncontrado);
  if (encontrados.length === 0) {
    return { ok: false, reason: 'ningún trozo encontrado de ' + lista.length };
  }
  if (encontrados.length === 1) {
    return { ok: false, reason: 'solo 1 trozo encontrado de ' + lista.length + ', hacen falta 2 que coincidan' };
  }
  const grupo = minimapaMejorGrupo(encontrados, tolerancePx);
  if (grupo.length < 2) {
    return {
      ok: false,
      reason: 'los trozos no coinciden (±' + tolerancePx + ' px): ' + encontrados.map(minimapaTexto).join(' '),
    };
  }
  const suma = grupo.reduce((acc, r) => ({ x: acc.x + r.x, y: acc.y + r.y }), { x: 0, y: 0 });
  return {
    ok: true,
    x: minimapaDecima(suma.x / grupo.length),
    y: minimapaDecima(suma.y / grupo.length),
    agree: grupo.length,
  };
}

module.exports = { locate: minimapaLocate };
