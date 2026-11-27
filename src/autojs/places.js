'use strict';

// 📍: guardar el sitio donde está el personaje (`docs/plans/campamento-flows.md`
// §PR-4b, entrega 4b-1). Sin gestos ni toques: solo mira el minimapa. Tampoco hay
// «ir a»: eso es 4b-2.
//
// El primer 📍 no localiza nada: el minimapa de ese momento pasa a ser la
// REFERENCIA y el sitio queda en (0, 0). Los siguientes buscan trozos del
// minimapa actual en la referencia y guardan lo que el consenso dé (la referencia
// puede ser también un mapa del Campamento cosido aparte y más grande que un
// minimapa: aquí no importa su tamaño). Si no hay consenso se dice en la línea de
// la burbuja y NO se guarda nada.
//
// Sin toasts: son ventanas del sistema que acaban dentro de las capturas. Los
// avisos van por `setStatus` (la línea de la burbuja) y por el log.
//
// Corre en el worker del overlay, nunca en el hilo de la interfaz: `dialogs.*` y
// la captura bloquean.

// createPlaces(deps) -> {mark}
// deps: log, prompts, minimap {current, reference, localize},
//       fromName(texto, pos, ref) → {ok, place} | {ok: false, reason},
//       refOf(fichero, imagen) → ref, referenceName (el fichero de la referencia),
//       placesOnDisk() → [{id, ref}] (ref: texto o null),
//       readReference() → {exists, image}, saveReference(imagen) → boolean,
//       savePlace(place) → boolean, setStatus(texto).
function createPlaces(deps) {
  const registrar = deps.log;

  // Un fallo de localización: la línea del log que pide el plan y la de la
  // burbuja. Nada se guarda en ningún camino que pase por aquí.
  function noLocalizado(motivo) {
    registrar(`sitio: no localizado (${motivo})`);
    deps.setStatus(`📍 No localizado: ${motivo}. No guardo nada`);
    return false;
  }

  function soltar(imagen) {
    try {
      if (imagen) imagen.recycle();
    } catch (error) {
      registrar(`sitio: no se pudo liberar una imagen (${error})`);
    }
  }

  // Dónde está el personaje respecto a la referencia, o por qué no se sabe.
  // `referencia` es lo que devolvió `readReference`.
  function posicion(referencia, actual) {
    if (!referencia.exists) return { ok: true, x: 0, y: 0, nueva: true };
    const resultado = deps.minimap.localize(referencia.image, actual);
    return resultado.ok ? { ok: true, x: resultado.x, y: resultado.y, nueva: false } : resultado;
  }

  // Por qué los sitios que ya hay no valen con la referencia de ahora, o null.
  // Una marca `ref` que no es la de la referencia actual (o que falta) es un
  // sitio medido contra otra cosa: ni se mezcla con los nuevos ni se usa.
  function conflictoDeReferencia(referencia, guardados) {
    if (guardados.length === 0) return null;
    if (!referencia.exists) {
      return `hay ${guardados.length} sitio(s) en data/places/ y falta ${deps.referenceName}: restáurala o borra data/places/`;
    }
    const actual = deps.refOf(deps.referenceName, referencia.image);
    const ajenos = guardados.filter((g) => g.ref !== actual).map((g) => g.id);
    if (ajenos.length === 0) return null;
    return `sitios medidos con otra referencia (${ajenos.join(', ')}) y la de ahora es ${actual}: borra data/places/ o restaura la referencia`;
  }

  // El nombre del sitio, o null si el owner no lo da o no es usable. Un id que ya
  // existe se confirma antes de sustituirlo: el JSON es trabajo del owner.
  function pedirSitio(pos, ref, ids) {
    const texto = deps.prompts.ask('Nombre del sitio', '');
    const hecho = deps.fromName(texto, pos, ref);
    if (!hecho.ok) {
      registrar(`sitio: localizado en (${pos.x}, ${pos.y}) pero ${hecho.reason}, no se guarda`);
      deps.setStatus(`📍 ${hecho.reason}: no guardo nada`);
      return null;
    }
    if (ids.indexOf(hecho.place.id) !== -1
      && deps.prompts.confirm(`Ya tienes «${hecho.place.id}». ¿La sustituyo?`) !== true) {
      registrar(`sitio: ${hecho.place.id} ya existe y no se sustituye`);
      deps.setStatus(`📍 «${hecho.place.id}» ya existe: no guardo nada`);
      return null;
    }
    return hecho.place;
  }

  // mark(sinBurbuja) -> boolean (¿se guardó el sitio?)
  //
  // `sinBurbuja(fn)` corre `fn` con la burbuja oculta y devuelve lo que `fn`
  // devuelve: la burbuja puede estar encima del minimapa (se arrastra a
  // cualquier parte) y saldría dentro de la referencia y de cada búsqueda.
  // Primero se mira si hay referencia, porque de ello depende qué toma se hace:
  // la que va a SER la referencia es doble y exigente (`minimap.reference`).
  function mark(sinBurbuja) {
    const referencia = deps.readReference();
    if (referencia.exists && !referencia.image) return noLocalizado('la referencia no se puede leer');

    // Los sitios de `data/places/` solo valen con la referencia con la que se
    // midieron. Sin referencia, una nueva dejaría huérfanos los que hay; con
    // otra, sus (x, y) ya no significan nada. Se rechaza ANTES de capturar.
    const guardados = deps.placesOnDisk();
    const conflicto = conflictoDeReferencia(referencia, guardados);
    if (conflicto) return noLocalizado(conflicto);
    const ids = guardados.map((g) => g.id);

    let toma = null;
    try {
      toma = sinBurbuja(() => (referencia.exists ? deps.minimap.current() : deps.minimap.reference()));
      if (toma.error) return noLocalizado(toma.error);

      const pos = posicion(referencia, toma.image);
      if (!pos.ok) return noLocalizado(pos.reason);

      const sitio = pedirSitio(pos, deps.refOf(deps.referenceName, pos.nueva ? toma.image : referencia.image), ids);
      if (!sitio) return false;

      // La referencia va ANTES que el sitio: si solo se escribiera el sitio, un
      // fallo dejaría un (0, 0) sin referencia con la que localizar el resto.
      if (pos.nueva && !deps.saveReference(toma.image)) {
        registrar('sitio: no se pudo guardar la referencia, no se guarda el sitio');
        deps.setStatus('📍 No pude guardar la referencia: no guardo nada');
        return false;
      }
      if (!deps.savePlace(sitio)) {
        registrar(`sitio: no se pudo guardar ${sitio.id}`);
        deps.setStatus(`📍 No pude guardar «${sitio.title}»`);
        return false;
      }

      registrar(`sitio: ${sitio.id} en (${sitio.x}, ${sitio.y})`);
      deps.setStatus(pos.nueva
        ? `📍 Referencia creada: «${sitio.title}» en (0, 0)`
        : `📍 «${sitio.title}» en (${sitio.x}, ${sitio.y})`);
      return true;
    } finally {
      soltar(toma && toma.image);
      soltar(referencia.image);
    }
  }

  return { mark: mark };
}

module.exports = { createPlaces: createPlaces };
