'use strict';

// Traduce coordenadas escritas en `baseResolution` (las de `targets.js`) a la
// resolución real del dispositivo. JS puro: ni globals de AutoJS6 ni requires
// fuera de este directorio.

function dimensionValida(n) {
  return typeof n === 'number' && isFinite(n) && n > 0;
}

// Devuelve los factores por eje, o lanza si alguna resolución no es usable.
function factores(baseRes, deviceRes) {
  if (!baseRes || !deviceRes) throw new Error('scaling: faltan baseRes o deviceRes');
  if (!dimensionValida(baseRes.width) || !dimensionValida(baseRes.height)) {
    throw new Error('scaling: baseRes con dimension <= 0: ' + baseRes.width + 'x' + baseRes.height);
  }
  if (!dimensionValida(deviceRes.width) || !dimensionValida(deviceRes.height)) {
    throw new Error('scaling: deviceRes con dimension <= 0: ' + deviceRes.width + 'x' + deviceRes.height);
  }
  return { x: deviceRes.width / baseRes.width, y: deviceRes.height / baseRes.height };
}

function numero(n, que) {
  if (typeof n !== 'number' || !isFinite(n)) throw new Error('scaling: ' + que + ' no es un numero: ' + n);
  return n;
}

function scalePoint(point, baseRes, deviceRes) {
  const f = factores(baseRes, deviceRes);
  if (!point) throw new Error('scaling: falta point');
  return {
    x: Math.round(numero(point.x, 'point.x') * f.x),
    y: Math.round(numero(point.y, 'point.y') * f.y),
  };
}

function scaleRect(rect, baseRes, deviceRes) {
  const f = factores(baseRes, deviceRes);
  if (!rect || rect.length !== 4) throw new Error('scaling: rect debe ser [x, y, w, h]');
  return [
    Math.round(numero(rect[0], 'rect[0]') * f.x),
    Math.round(numero(rect[1], 'rect[1]') * f.y),
    Math.round(numero(rect[2], 'rect[2]') * f.x),
    Math.round(numero(rect[3], 'rect[3]') * f.y),
  ];
}

module.exports = { scalePoint: scalePoint, scaleRect: scaleRect };
