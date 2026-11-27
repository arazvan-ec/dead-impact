'use strict';

// Adaptador de persistencia de la capa device del store: el ÚNICO dueño del
// texto JSON de `data/targets.json`. Parsea, serializa, escribe y guarda las
// plantillas recortadas. En Node solo se ejecuta con los globals falsos de
// `test/mocks/autojs-globals.js`.
//
// Por qué el texto JSON vive aquí y no en `src/core/target-store.js`: los
// adaptadores no pueden requerir `src/core/` (`CLAUDE.md` §Convenciones, solo
// `main.js` requiere entre directorios). Partir «parsear» de «leer» obligaría
// a reimplementar una de las dos mitades, así que el fichero —texto incluido—
// es de quien lo toca.
//
// Aquí tampoco hay política: `loadDevice` devuelve lo que haya, no valida
// campos ni resuelve modos. Validar es de `config-validate`, y fundir capas de
// `target-store`.

// createStoreFs({log}) -> {loadDevice, saveDevice, saveTemplate, loadFlows, loadRoutes,
//   saveRoute, loadPlaces, savePlace, readReference, saveReference}
function createStoreFs(deps) {
  const registrar = deps.log;

  // loadDevice(ruta) -> targets
  //
  // NUNCA lanza. Lo que hay en este fichero lo escribió el propio móvil: si un
  // JSON a medias impidiera arrancar, se perdería también la interfaz desde la
  // que se arreglaría. Todo lo que no sea un mapa de targets es un store vacío
  // y una línea de log.
  function loadDevice(ruta) {
    let texto;
    try {
      // `files.read` de un fichero ausente LANZA (igual que en el móvil), así
      // que el caso normal —la primera ejecución, sin nada grabado— se decide
      // por `exists` y no por la excepción.
      if (!files.exists(ruta)) return {};
      texto = files.read(ruta);
    } catch (error) {
      registrar(`store-fs: no se pudo leer ${ruta}, se ignora (${error})`);
      return {};
    }

    let contenido;
    try {
      contenido = JSON.parse(texto);
    } catch (error) {
      registrar(`store-fs: JSON inválido en ${ruta}, se ignora (${error})`);
      return {};
    }

    // `null` y los arrays también son `typeof 'object'`, y los dos dejarían al
    // resto del sistema iterando sobre algo que no es un mapa por id.
    if (!contenido || typeof contenido !== 'object' || Array.isArray(contenido)) {
      registrar(`store-fs: ${ruta} no contiene un objeto de targets, se ignora`);
      return {};
    }

    return contenido;
  }

  // saveDevice(ruta, targets) -> boolean
  //
  // Escribe el store COMPLETO a un temporal y lo mueve encima del destino: el
  // destino nunca queda a medias, y una escritura interrumpida no se lleva por
  // delante las entradas ya grabadas (que son trabajo del owner que todavía no
  // está en git).
  //
  // El formato —dos espacios y un salto final— es funcional: el diff en git es
  // lo que hace revisable el sync móvil → repo (spec D2). En una línea, el
  // owner no puede ver qué grabó.
  //
  // Devuelve si el store quedó publicado. El contrato del plan no documenta
  // valor de retorno y quien llama puede ignorarlo; un `files.move` que falla
  // en silencio, en cambio, dejaría la grabación perdida sin más señal que el log.
  function saveDevice(ruta, targets) {
    const texto = `${JSON.stringify(targets, null, 2)}\n`;
    const temporal = `${ruta}.tmp`;

    files.write(temporal, texto);
    // El destino va ABSOLUTO a proposito. `files.move` resuelve la ruta de
    // ORIGEN contra el directorio del script y la de DESTINO no (doc oficial:
    // `PFiles.move(path(path), newPath)`), asi que un destino relativo acaba en
    // `new File("data/targets.json")` — contra la raiz del sistema, donde no se
    // puede escribir. Comprobado en dispositivo el 2026-09-14.
    if (!files.move(temporal, files.path(ruta))) {
      registrar(`store-fs: no se pudo mover ${temporal} a ${ruta}, el store no se ha tocado`);
      files.remove(temporal);
      return false;
    }

    return true;
  }

  // saveTemplate(frame, rect, ruta)
  //
  // `rect` es el rectángulo EXACTO del arrastre, `[x, y, w, h]` en píxeles
  // nativos —la misma forma que `region` en `targets.js`—, y se guarda tal
  // cual: la plantilla es el recorte exacto, el margen es cosa de `region`.
  function saveTemplate(frame, rect, ruta) {
    const x = Math.round(rect[0]);
    const y = Math.round(rect[1]);
    const ancho = Math.round(rect[2]);
    const alto = Math.round(rect[3]);

    const recorte = images.clip(frame, x, y, ancho, alto);
    try {
      images.save(recorte, ruta, 'png', 100);
    } finally {
      // El recorte es una imagen NUEVA y se recicla aquí, pase lo que pase con
      // el guardado. El frame de `captureScreen()` no se recicla JAMÁS (lo dice
      // la doc de AutoJS6, y es la fuga que close-loot-bag dejó documentada):
      // comparar identidades es la red que impide llevárselo por delante si
      // `clip` llegara a devolver la misma imagen.
      if (recorte && recorte !== frame) recorte.recycle();
    }

    registrar(`store-fs: plantilla guardada ${ruta} (${ancho}x${alto})`);
  }

  // cargarJsonsDe(dir, cosa, clave) -> [{file, <clave>} | {file, error}]
  //
  // Lee los `*.json` de `dir`, por orden de nombre. NUNCA lanza, por lo mismo que
  // `loadDevice`: lo que hay aquí lo escribe el owner a mano o el grabador, y un
  // JSON a medias no puede impedir que la burbuja arranque. Un fichero que no se
  // lee o no parsea sale como `{file, error}` en vez de callarse: quien llama
  // (`main.js`) decide si lo enseña. Aquí tampoco se valida el contenido: es de
  // `flow-validate`, y llega por inyección. Sirve a flujos y a rutas, que son el
  // mismo trato (un directorio de JSONs): `cosa` solo da nombre a los mensajes.
  //
  // `files.listDir(ruta, filtro)` resuelve `ruta` contra el directorio del
  // script y devuelve un array de Java, no de JS: se recorre por índice y no con
  // `map`, que Rhino no ofrece sobre él.
  function cargarJsonsDe(dir, cosa, clave) {
    let nombres = [];
    try {
      const listados = files.listDir(dir, (nombre) => /\.json$/.test(nombre));
      for (let i = 0; i < listados.length; i += 1) nombres.push(String(listados[i]));
    } catch (error) {
      registrar(`store-fs: no se pudo listar ${dir}, sin ${cosa}s (${error})`);
      return [];
    }
    nombres = nombres.sort();

    return nombres.map((nombre) => {
      const ruta = `${dir}/${nombre}`;
      let contenido;
      try {
        contenido = JSON.parse(files.read(ruta));
      } catch (error) {
        registrar(`store-fs: ${cosa} ${ruta} ilegible, se ignora (${error})`);
        return { file: ruta, error: `no se pudo leer o parsear: ${error}` };
      }
      if (!contenido || typeof contenido !== 'object' || Array.isArray(contenido)) {
        registrar(`store-fs: ${ruta} no contiene un objeto de ${cosa}, se ignora`);
        return { file: ruta, error: `no contiene un objeto de ${cosa}` };
      }
      const entrada = { file: ruta };
      entrada[clave] = contenido;
      return entrada;
    });
  }

  // loadFlows(dir) -> [{file, flow} | {file, error}]    (`data/flows/`)
  function loadFlows(dir) {
    return cargarJsonsDe(dir, 'flujo', 'flow');
  }

  // loadRoutes(dir) -> [{file, route} | {file, error}]  (`data/routes/`)
  function loadRoutes(dir) {
    return cargarJsonsDe(dir, 'ruta', 'route');
  }

  // escribirJson(destino, objeto, perdido) -> boolean   (`perdido`: «la ruta», «el sitio»)
  //
  // Escribe `destino` por el mismo camino que `saveDevice`: temporal y
  // `files.move` con destino ABSOLUTO (`files.move` no resuelve el suyo,
  // comprobado en dispositivo el 2026-09-14). Quien llama ya validó el objeto y
  // su `id`, que solo deja `[a-z0-9-]` y por tanto un nombre de fichero que no se
  // sale de su carpeta; este módulo no valida.
  //
  // La carpeta puede no existir en el móvil (la primera ruta o el primer sitio se
  // graban antes de que nadie la cree): `ensureDir` crea la que contiene al
  // fichero.
  function escribirJson(destino, objeto, perdido) {
    const temporal = `${destino}.tmp`;

    files.ensureDir(temporal);
    files.write(temporal, `${JSON.stringify(objeto, null, 2)}\n`);
    if (!files.move(temporal, files.path(destino))) {
      registrar(`store-fs: no se pudo mover ${temporal} a ${destino}, ${perdido} no se ha guardado`);
      files.remove(temporal);
      return false;
    }
    return true;
  }

  // saveRoute(dir, route) -> boolean   (`<dir>/<route.id>.json`)
  function saveRoute(dir, route) {
    const destino = `${dir}/${route.id}.json`;
    if (!escribirJson(destino, route, 'la ruta')) return false;
    registrar(`store-fs: ruta guardada ${destino} (${route.steps.length} pasos)`);
    return true;
  }

  // loadPlaces(dir) -> [{file, place} | {file, error}]  (`data/places/`)
  function loadPlaces(dir) {
    return cargarJsonsDe(dir, 'sitio', 'place');
  }

  // savePlace(dir, place) -> boolean   (`<dir>/<place.id>.json`)
  function savePlace(dir, place) {
    const destino = `${dir}/${place.id}.json`;
    if (!escribirJson(destino, place, 'el sitio')) return false;
    registrar(`store-fs: sitio guardado ${destino} (${place.x}, ${place.y})`);
    return true;
  }

  // readReference(ruta) -> {exists, image}
  //
  // La referencia del localizador (PNG del minimapa del primer sitio). Son tres
  // casos y no dos, porque confundirlos es perder trabajo: `exists: false` es que
  // no hay referencia aún; `exists: true` con `image: null` es un fichero que no
  // se pudo leer, y quien llama NO puede tratarlo como «no hay» (crearía otra
  // referencia encima y todos los sitios guardados dejarían de valer).
  //
  // La imagen es NUESTRA: quien llama la recicla.
  function readReference(ruta) {
    if (!files.exists(ruta)) return { exists: false, image: null };
    let imagen = null;
    try {
      imagen = images.read(ruta);
    } catch (error) {
      registrar(`store-fs: no se pudo leer la referencia ${ruta} (${error})`);
    }
    return { exists: true, image: imagen || null };
  }

  // saveReference(ruta, imagen) -> boolean
  //
  // PNG a calidad 100 y en temporal + move, como las plantillas: a menos de 100
  // el móvil necesita un plugin que no tiene (comprobado en la sonda). La imagen
  // no se recicla aquí: es de quien la pasa. El resultado lo da el `move`
  // (si `images.save` no escribió el temporal, no hay nada que mover).
  function saveReference(ruta, imagen) {
    const temporal = `${ruta}.tmp`;
    files.ensureDir(temporal);
    try {
      images.save(imagen, temporal, 'png', 100);
    } catch (error) {
      registrar(`store-fs: no se pudo guardar la referencia ${temporal} (${error})`);
      files.remove(temporal);
      return false;
    }
    if (!files.move(temporal, files.path(ruta))) {
      registrar(`store-fs: no se pudo mover ${temporal} a ${ruta}, la referencia no se ha guardado`);
      files.remove(temporal);
      return false;
    }
    registrar(`store-fs: referencia guardada ${ruta} (${imagen.width}x${imagen.height})`);
    return true;
  }

  return {
    loadFlows: loadFlows,
    loadRoutes: loadRoutes,
    saveRoute: saveRoute,
    loadPlaces: loadPlaces,
    savePlace: savePlace,
    readReference: readReference,
    saveReference: saveReference,
    loadDevice: loadDevice,
    saveDevice: saveDevice,
    saveTemplate: saveTemplate,
  };
}

module.exports = { createStoreFs: createStoreFs };
