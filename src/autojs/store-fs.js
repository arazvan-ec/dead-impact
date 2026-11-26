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

// createStoreFs({log}) -> {loadDevice, saveDevice, saveTemplate, loadFlows}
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

  // loadFlows(dir) -> [{file, flow} | {file, error}]
  //
  // Lee los `*.json` de `dir` (`data/flows/`), por orden de nombre. NUNCA lanza,
  // por lo mismo que `loadDevice`: lo que hay aquí lo escribe el owner a mano o
  // el grabador, y un JSON a medias no puede impedir que la burbuja arranque. Un
  // fichero que no se lee o no parsea sale como `{file, error}` en vez de
  // callarse: quien llama (`main.js`) decide si lo enseña. Aquí tampoco se
  // valida el flujo: es `flow-validate`, y llega por inyección.
  //
  // `files.listDir(ruta, filtro)` resuelve `ruta` contra el directorio del
  // script y devuelve un array de Java, no de JS: se recorre por índice y no con
  // `map`, que Rhino no ofrece sobre él.
  function loadFlows(dir) {
    let nombres = [];
    try {
      const listados = files.listDir(dir, (nombre) => /\.json$/.test(nombre));
      for (let i = 0; i < listados.length; i += 1) nombres.push(String(listados[i]));
    } catch (error) {
      registrar(`store-fs: no se pudo listar ${dir}, sin flujos (${error})`);
      return [];
    }
    nombres = nombres.sort();

    return nombres.map((nombre) => {
      const ruta = `${dir}/${nombre}`;
      let contenido;
      try {
        contenido = JSON.parse(files.read(ruta));
      } catch (error) {
        registrar(`store-fs: flujo ${ruta} ilegible, se ignora (${error})`);
        return { file: ruta, error: `no se pudo leer o parsear: ${error}` };
      }
      if (!contenido || typeof contenido !== 'object' || Array.isArray(contenido)) {
        registrar(`store-fs: ${ruta} no contiene un objeto de flujo, se ignora`);
        return { file: ruta, error: 'no contiene un objeto de flujo' };
      }
      return { file: ruta, flow: contenido };
    });
  }

  return {
    loadFlows: loadFlows,
    loadDevice: loadDevice,
    saveDevice: saveDevice,
    saveTemplate: saveTemplate,
  };
}

module.exports = { createStoreFs: createStoreFs };
