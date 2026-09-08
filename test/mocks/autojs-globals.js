'use strict';

// Globals falsos de AutoJS6 para poder ejecutar `src/autojs/` en Node.
//
// No es una suite: `run-tests.sh` usa el glob `test/*.test.js` precisamente
// para que este fichero no se recoja como test vacío.
//
// `install(overrides)` planta los globals sobre `globalThis` y devuelve los
// espías; `uninstall()` restaura exactamente lo que había (borrando las claves
// que no existían). Cada test instala lo suyo y desinstala al terminar.
//
// Globals cubiertos: `images.{requestScreenCapture,captureScreen,read,matchTemplate,clip}`,
// `press`, `auto.waitFor`, `device.{width,height}`, `toast`, `sleep` y `java`.
//
// `java` no está en la lista original del plan pero es imprescindible: sobre
// Rhino, pasar un array de JavaScript a un método Java que espera `int[]`
// convierte una COPIA, así que lo que Java escriba en él (y `getPixels` es un
// parámetro de salida) no vuelve al lado JavaScript. El buffer hay que
// reservarlo como array Java de verdad, con
// `java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, n)`. Falsear
// `java` aquí permite que `src/autojs/screen.js` tenga UN solo camino de
// código, el mismo en Node que en el móvil, en vez de una rama `typeof java`
// que dejaría el camino real sin cubrir.

const GLOBALES = ['images', 'press', 'auto', 'device', 'toast', 'sleep', 'java'];

let previos = null;

// Imagen falsa con la forma que usa `src/autojs/`: `width`, `height`,
// `getBitmap().getPixels(...)`, `recycle()` y `recycled`.
// - `{width, height, pixels}` — `pixels` es ARGB por fila mayor, longitud w*h.
// - `{width, height, color}` — relleno uniforme.
function crearImagen(opciones) {
  const ancho = opciones.width;
  const alto = opciones.height;
  let pixels = opciones.pixels;
  if (!pixels) {
    const color = opciones.color === undefined ? 0xff000000 : opciones.color;
    pixels = new Array(ancho * alto);
    for (let i = 0; i < pixels.length; i += 1) pixels[i] = color;
  }
  if (pixels.length !== ancho * alto) {
    throw new Error(`imagen falsa incoherente: ${pixels.length} pixeles para ${ancho}x${alto}`);
  }

  const imagen = {
    nombre: opciones.nombre || 'imagen',
    width: ancho,
    height: alto,
    pixels: pixels,
    recycled: false,
    recycleCount: 0,
    getPixelsCalls: [],
  };

  const bitmap = {
    // Firma de android.graphics.Bitmap.getPixels: escribe en `destino` y
    // valida límites igual que Android (lanza si el recorte se sale).
    getPixels: function (destino, offset, stride, x, y, anchoRecorte, altoRecorte) {
      imagen.getPixelsCalls.push({
        offset: offset, stride: stride, x: x, y: y, width: anchoRecorte, height: altoRecorte,
      });
      if (imagen.recycled) throw new Error('getPixels sobre una imagen reciclada');
      if (x < 0 || y < 0 || anchoRecorte < 0 || altoRecorte < 0 ||
          x + anchoRecorte > ancho || y + altoRecorte > alto) {
        throw new Error(`getPixels fuera de límites: [${x},${y},${anchoRecorte},${altoRecorte}] sobre ${ancho}x${alto}`);
      }
      for (let fila = 0; fila < altoRecorte; fila += 1) {
        for (let columna = 0; columna < anchoRecorte; columna += 1) {
          destino[offset + fila * stride + columna] = pixels[(y + fila) * ancho + (x + columna)];
        }
      }
    },
  };

  imagen.getBitmap = function () { return bitmap; };
  imagen.recycle = function () {
    imagen.recycleCount += 1;
    imagen.recycled = true;
  };

  return imagen;
}

// MatchingResult falso: `matches` (array de {point, similarity}) y `best()`
// como MÉTODO — así lo documenta docs.autojs6.com.
function crearResultado(matches) {
  const lista = matches || [];
  return {
    matches: lista,
    points: lista.map((m) => m.point),
    first: function () { return lista.length ? lista[0] : null; },
    best: function () {
      let mejor = null;
      lista.forEach((m) => {
        if (!mejor || m.similarity > mejor.similarity) mejor = m;
      });
      return mejor;
    },
  };
}

// Convierte un override en función: acepta una función, un array (consumido en
// orden, el último valor se repite), un mapa por clave o un valor fijo.
function comoFuncion(valor, pordefecto) {
  if (valor === undefined) return pordefecto;
  if (typeof valor === 'function') return valor;
  if (Array.isArray(valor)) {
    let i = 0;
    return function () {
      const elemento = valor[Math.min(i, valor.length - 1)];
      i += 1;
      return valor.length ? elemento : null;
    };
  }
  return function () { return valor; };
}

function install(overrides) {
  if (previos) throw new Error('los globals ya estaban instalados: falta un uninstall()');
  const opciones = overrides || {};

  previos = {};
  GLOBALES.forEach((clave) => {
    previos[clave] = Object.prototype.hasOwnProperty.call(globalThis, clave)
      ? { presente: true, valor: globalThis[clave] }
      : { presente: false };
  });

  const spies = {
    auto: { waitFor: 0 },
    images: {
      requestScreenCapture: 0,
      captureScreen: 0,
      read: [],
      matchTemplate: [],
      clip: [],
    },
    press: [],
    toasts: [],
    sleeps: [],
    logs: [],
    buffers: [],
  };

  const resolucion = opciones.device || { width: 1080, height: 2400 };
  const permiso = comoFuncion(opciones.requestScreenCapture, function () { return true; });
  const leer = comoFuncion(opciones.read, function (ruta) {
    return crearImagen({ width: 40, height: 40, nombre: ruta });
  });
  const capturar = comoFuncion(opciones.captureScreen, function () {
    return crearImagen({ width: resolucion.width, height: resolucion.height, nombre: 'frame' });
  });
  const emparejar = comoFuncion(opciones.matchTemplate, function () { return crearResultado([]); });
  const recortar = comoFuncion(opciones.clip, function (img) { return img; });

  globalThis.images = {
    requestScreenCapture: function (landscape) {
      spies.images.requestScreenCapture += 1;
      return permiso(landscape);
    },
    captureScreen: function () {
      spies.images.captureScreen += 1;
      return capturar();
    },
    read: function (ruta) {
      spies.images.read.push(ruta);
      return leer(ruta);
    },
    matchTemplate: function (img, plantilla, opcionesMatch) {
      spies.images.matchTemplate.push({ img: img, template: plantilla, options: opcionesMatch });
      return emparejar(img, plantilla, opcionesMatch);
    },
    clip: function (img, x, y, w, h) {
      spies.images.clip.push({ img: img, x: x, y: y, w: w, h: h });
      return recortar(img, x, y, w, h);
    },
  };

  globalThis.press = function (x, y, durationMs) {
    spies.press.push({ x: x, y: y, durationMs: durationMs });
    return true;
  };

  globalThis.auto = {
    waitFor: function () { spies.auto.waitFor += 1; },
  };

  globalThis.device = { width: resolucion.width, height: resolucion.height };

  globalThis.toast = function (mensaje) { spies.toasts.push(mensaje); };

  globalThis.sleep = function (ms) { spies.sleeps.push(ms); };

  // `java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, n)`: en el
  // móvil devuelve un `int[]` real; aquí, un array de ceros que sí se rellena
  // por referencia. Los buffers reservados quedan en `spies.buffers`.
  globalThis.java = {
    lang: {
      Integer: { TYPE: 'int' },
      reflect: {
        Array: {
          newInstance: function (tipo, longitud) {
            const buffer = new Array(longitud);
            for (let i = 0; i < longitud; i += 1) buffer[i] = 0;
            spies.buffers.push({ tipo: tipo, longitud: longitud });
            return buffer;
          },
        },
      },
    },
  };

  // `log` no es global de AutoJS6 que necesitemos falsear (los adaptadores lo
  // reciben inyectado), pero el espía va aquí para que los tests lo compartan.
  spies.log = function (mensaje) { spies.logs.push(mensaje); };

  return spies;
}

function uninstall() {
  if (!previos) return;
  GLOBALES.forEach((clave) => {
    const anterior = previos[clave];
    if (anterior.presente) globalThis[clave] = anterior.valor;
    else delete globalThis[clave];
  });
  previos = null;
}

module.exports = {
  install: install,
  uninstall: uninstall,
  crearImagen: crearImagen,
  crearResultado: crearResultado,
};
