'use strict';

// Validación del atlas de pantallas (`docs/plans/atlas-del-juego.md` §Forma de
// los datos): JS puro, sin fs y sin requires. Recibe la pantalla (o la lista de
// pantallas) y los ids de target conocidos; quien carga los ficheros es otro.
//
//   Pantalla = { id, nombre, nombre_es?, origen: 'movil' | 'web', fuente: string[],
//                reconocer: Recognizer[], nota?,
//                elementos: [{ id, que, region?, accion?, peligro?, fuente? }],
//                transiciones: [{ elemento, lleva_a }], peligro? }
//
// El `Recognizer` es el de `flow-validate` (`docs/plans/campamento-flows.md`
// §Forma de los datos): `always`, `template` con un target, `text` con una
// región. `flow-validate` no exporta su comprobación de reconocedores (es
// privada y va atada al prefijo `flow.nodes.<id>`), así que aquí se ESPEJA con
// las mismas reglas, más una: la región de un `text` cabe en la pantalla. No
// admite `features`, que el atlas no usa (PR-6 del plan de flujos).
//
// Una pantalla se reconoce si casa CUALQUIERA de sus reconocedores. `reconocer`
// puede ir vacío solo si `nota` dice por qué (pantallas de la web que aún no
// se han visto en el móvil: nunca se inventa una región).
//
// Devuelve el mismo formato que `flow-validate`: `{ok: true}` o
// `{ok: false, errors: [string]}`.

const ATLAS_ANCHO = 2316;
const ATLAS_ALTO = 1080;
const ATLAS_ORIGENES = ['movil', 'web'];
const ATLAS_KINDS_RECONOCER = ['always', 'template', 'text'];
const ATLAS_KINDS_ACCION = ['none', 'tap', 'back'];
const ATLAS_DESCONOCIDA = 'desconocida';
const ATLAS_ID = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
const ATLAS_ID_MAX = 40;

const ATLAS_CLAVES_PANTALLA = ['id', 'nombre', 'nombre_es', 'origen', 'fuente', 'reconocer', 'nota',
  'elementos', 'transiciones', 'peligro'];
const ATLAS_CLAVES_ELEMENTO = ['id', 'que', 'region', 'accion', 'peligro', 'fuente'];
const ATLAS_CLAVES_TRANSICION = ['elemento', 'lleva_a'];

function atlasEsNumero(valor) {
  return typeof valor === 'number' && isFinite(valor);
}

function atlasEsObjeto(valor) {
  return !!valor && typeof valor === 'object' && !Array.isArray(valor);
}

function atlasEsTexto(valor) {
  return typeof valor === 'string' && valor !== '';
}

function atlasTieneTarget(conocidos, id) {
  if (conocidos instanceof Set) return conocidos.has(id);
  return Array.isArray(conocidos) && conocidos.indexOf(id) !== -1;
}

function atlasIdValido(id) {
  return typeof id === 'string' && id.length <= ATLAS_ID_MAX && ATLAS_ID.test(id);
}

// [x, y, w, h] con w, h > 0 y el rectángulo entero dentro de la pantalla.
function atlasRegionValida(region) {
  if (!Array.isArray(region) || region.length !== 4 || !region.every(atlasEsNumero)) return false;
  const x = region[0];
  const y = region[1];
  const w = region[2];
  const h = region[3];
  return x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= ATLAS_ANCHO && y + h <= ATLAS_ALTO;
}

function atlasPuntoValido(punto) {
  return atlasEsObjeto(punto) && atlasEsNumero(punto.x) && atlasEsNumero(punto.y)
    && punto.x >= 0 && punto.x <= ATLAS_ANCHO && punto.y >= 0 && punto.y <= ATLAS_ALTO;
}

function atlasClavesExtra(objeto, permitidas) {
  return Object.keys(objeto).filter((clave) => permitidas.indexOf(clave) === -1);
}

function atlasValidarRecognizer(prefijo, recognize, conocidos, errors) {
  if (!atlasEsObjeto(recognize) || ATLAS_KINDS_RECONOCER.indexOf(recognize.kind) === -1) {
    errors.push(prefijo + 'kind debe ser uno de ' + ATLAS_KINDS_RECONOCER.join(', '));
    return;
  }
  if (recognize.kind === 'template') {
    if (typeof recognize.target !== 'string' || !atlasTieneTarget(conocidos, recognize.target)) {
      errors.push(prefijo + 'target "' + recognize.target + '" no es un target conocido');
    }
  }
  if (recognize.kind === 'text') {
    if (!atlasEsTexto(recognize.text)) errors.push(prefijo + 'text debe ser un texto no vacío');
    if (!atlasRegionValida(recognize.region)) {
      errors.push(prefijo + 'region debe ser [x, y, w, h] dentro de ' + ATLAS_ANCHO + 'x' + ATLAS_ALTO);
    }
  }
}

function atlasValidarFuente(prefijo, fuente, errors) {
  if (!Array.isArray(fuente) || fuente.length === 0 || !fuente.every(atlasEsTexto)) {
    errors.push(prefijo + 'fuente debe ser una lista no vacía de textos (rutas de los ficheros de origen)');
  }
}

function atlasValidarAccion(prefijo, elemento, errors) {
  const accion = elemento.accion;
  if (!atlasEsObjeto(accion) || ATLAS_KINDS_ACCION.indexOf(accion.kind) === -1) {
    errors.push(prefijo + 'accion.kind debe ser uno de ' + ATLAS_KINDS_ACCION.join(', '));
    return;
  }
  if (accion.kind === 'tap') {
    if (accion.at === 'match') {
      // «match» pulsa donde se encontró el elemento: sin región no hay dónde.
      if (elemento.region === undefined) errors.push(prefijo + 'accion tap at "match" necesita region');
    } else if (!atlasPuntoValido(accion.at)) {
      errors.push(prefijo + 'accion.at debe ser "match" o {x, y} dentro de ' + ATLAS_ANCHO + 'x' + ATLAS_ALTO);
    }
  }
}

function atlasValidarElemento(prefijo, elemento, errors) {
  if (!atlasEsObjeto(elemento)) {
    errors.push(prefijo + 'debe ser un objeto');
    return;
  }
  atlasClavesExtra(elemento, ATLAS_CLAVES_ELEMENTO).forEach((clave) => {
    errors.push(prefijo + 'clave desconocida "' + clave + '"');
  });
  if (!atlasIdValido(elemento.id)) errors.push(prefijo + 'id debe ser kebab-case (a-z, 0-9 y guiones, hasta ' + ATLAS_ID_MAX + ')');
  if (!atlasEsTexto(elemento.que)) errors.push(prefijo + 'que debe ser un texto no vacío');
  if (elemento.region !== undefined && !atlasRegionValida(elemento.region)) {
    errors.push(prefijo + 'region debe ser [x, y, w, h] dentro de ' + ATLAS_ANCHO + 'x' + ATLAS_ALTO);
  }
  if (elemento.peligro !== undefined && !atlasEsTexto(elemento.peligro)) {
    errors.push(prefijo + 'peligro debe ser un texto no vacío');
  }
  if (elemento.fuente !== undefined) atlasValidarFuente(prefijo, elemento.fuente, errors);
  if (elemento.accion !== undefined) {
    atlasValidarAccion(prefijo, elemento, errors);
    // Un elemento peligroso no lleva acción: un flujo que la copiara pulsaría
    // «Acelerar» o un anuncio a ciegas. Quien lo necesite escribe la suya.
    if (elemento.peligro !== undefined) {
      errors.push(prefijo + 'un elemento con peligro no puede llevar accion');
    }
  }
}

// validatePantalla(pantalla, knownTargetIds) → {ok: true} | {ok: false, errors: [string]}
// `knownTargetIds`: Set o array con los ids de `targets`. Sin él ningún target
// es conocido y un reconocedor `template` se rechaza (como en `flow-validate`).
// No mira a dónde lleva cada transición: eso es del atlas entero.
function atlasValidatePantalla(pantalla, knownTargetIds) {
  const errors = [];
  if (!atlasEsObjeto(pantalla)) return { ok: false, errors: ['pantalla debe ser un objeto'] };

  atlasClavesExtra(pantalla, ATLAS_CLAVES_PANTALLA).forEach((clave) => {
    errors.push('pantalla: clave desconocida "' + clave + '"');
  });
  if (!atlasIdValido(pantalla.id)) {
    errors.push('pantalla.id debe ser kebab-case (a-z, 0-9 y guiones, hasta ' + ATLAS_ID_MAX + ')');
  }
  if (!atlasEsTexto(pantalla.nombre)) errors.push('pantalla.nombre debe ser un texto no vacío');
  if (pantalla.nombre_es !== undefined && !atlasEsTexto(pantalla.nombre_es)) {
    errors.push('pantalla.nombre_es debe ser un texto no vacío');
  }
  if (ATLAS_ORIGENES.indexOf(pantalla.origen) === -1) {
    errors.push('pantalla.origen debe ser uno de ' + ATLAS_ORIGENES.join(', '));
  }
  atlasValidarFuente('pantalla: ', pantalla.fuente, errors);
  if (pantalla.peligro !== undefined && !atlasEsTexto(pantalla.peligro)) {
    errors.push('pantalla.peligro debe ser un texto no vacío');
  }
  if (pantalla.nota !== undefined && !atlasEsTexto(pantalla.nota)) {
    errors.push('pantalla.nota debe ser un texto no vacío');
  }

  if (!Array.isArray(pantalla.reconocer)) {
    errors.push('pantalla.reconocer debe ser una lista de reconocedores (vacía solo con nota)');
  } else {
    if (pantalla.reconocer.length === 0 && !atlasEsTexto(pantalla.nota)) {
      errors.push('pantalla.reconocer vacío necesita una nota que diga por qué');
    }
    pantalla.reconocer.forEach((recognize, i) => {
      atlasValidarRecognizer('pantalla.reconocer[' + i + ']: ', recognize, knownTargetIds, errors);
    });
  }

  const ids = {};
  if (!Array.isArray(pantalla.elementos)) {
    errors.push('pantalla.elementos debe ser una lista');
  } else {
    pantalla.elementos.forEach((elemento, i) => {
      const id = atlasEsObjeto(elemento) && typeof elemento.id === 'string' ? elemento.id : '#' + i;
      atlasValidarElemento('pantalla.elementos.' + id + ': ', elemento, errors);
      if (ids[id]) errors.push('pantalla.elementos: id "' + id + '" repetido');
      ids[id] = true;
    });
  }

  if (!Array.isArray(pantalla.transiciones)) {
    errors.push('pantalla.transiciones debe ser una lista');
  } else {
    pantalla.transiciones.forEach((transicion, i) => {
      const prefijo = 'pantalla.transiciones[' + i + ']: ';
      if (!atlasEsObjeto(transicion)) {
        errors.push(prefijo + 'debe ser un objeto');
        return;
      }
      atlasClavesExtra(transicion, ATLAS_CLAVES_TRANSICION).forEach((clave) => {
        errors.push(prefijo + 'clave desconocida "' + clave + '"');
      });
      if (typeof transicion.elemento !== 'string' || !Object.prototype.hasOwnProperty.call(ids, transicion.elemento)) {
        errors.push(prefijo + 'elemento "' + transicion.elemento + '" no existe en la pantalla');
      }
      if (!atlasEsTexto(transicion.lleva_a)) errors.push(prefijo + 'lleva_a debe ser un id de pantalla o "' + ATLAS_DESCONOCIDA + '"');
    });
  }

  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors };
}

// validate(pantallas, knownTargetIds) → {ok: true} | {ok: false, errors: [string]}
// El atlas es la lista de pantallas. Cada una pasa `validatePantalla`; además
// los ids son únicos y todo `lleva_a` es una pantalla del atlas o
// «desconocida» (el destino que aún no se ha visto).
function atlasValidate(pantallas, knownTargetIds) {
  if (!Array.isArray(pantallas)) return { ok: false, errors: ['atlas debe ser una lista de pantallas'] };
  const errors = [];
  const ids = {};
  pantallas.forEach((pantalla) => {
    if (atlasEsObjeto(pantalla) && typeof pantalla.id === 'string') {
      if (ids[pantalla.id]) errors.push('atlas: id de pantalla "' + pantalla.id + '" repetido');
      ids[pantalla.id] = true;
    }
  });
  pantallas.forEach((pantalla, i) => {
    const etiqueta = atlasEsObjeto(pantalla) && typeof pantalla.id === 'string' ? pantalla.id : '#' + i;
    const resultado = atlasValidatePantalla(pantalla, knownTargetIds);
    if (!resultado.ok) {
      resultado.errors.forEach((error) => errors.push(etiqueta + ': ' + error));
    }
    if (!atlasEsObjeto(pantalla) || !Array.isArray(pantalla.transiciones)) return;
    pantalla.transiciones.forEach((transicion) => {
      const destino = atlasEsObjeto(transicion) ? transicion.lleva_a : undefined;
      if (atlasEsTexto(destino) && destino !== ATLAS_DESCONOCIDA && !Object.prototype.hasOwnProperty.call(ids, destino)) {
        errors.push(etiqueta + ': lleva_a "' + destino + '" no es una pantalla del atlas');
      }
    });
  });
  return errors.length === 0 ? { ok: true } : { ok: false, errors: errors };
}

module.exports = {
  validate: atlasValidate,
  validatePantalla: atlasValidatePantalla,
  DESCONOCIDA: ATLAS_DESCONOCIDA,
  ANCHO: ATLAS_ANCHO,
  ALTO: ATLAS_ALTO,
};
