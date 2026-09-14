'use strict';

// Panel «AUTOMATIZACIONES»: la lista flotante con dos filas por automatización
// —fila 1 el detector, fila 2 la acción— y un conmutador en cada una. Toca
// `floaty` y `ui` directamente, como el resto de `src/autojs/`; en Node solo se
// ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// Aquí NO hay política de modos. Conmutar avisa con la fila que se ha tocado,
// cruda, y ahí se acaba el trabajo del panel: quien calcula el modo nuevo es
// `toggleMode` (`src/core/target-store.js`) y quien lo aplica y lo persiste es
// `overlay.js`, que es el que tiene el store. No es una preferencia de diseño:
// `src/autojs/` no puede requerir `src/core/` (`CLAUDE.md` §Convenciones, solo
// `main.js` requiere entre directorios), así que el panel no tiene forma de
// calcularlo aunque quisiera.
//
// El permiso de superposición tampoco se comprueba aquí: lo hace `overlay.start()`
// antes de que este panel llegue a mostrarse.

const FILA_DETECTOR = 'detector';
const FILA_ACCION = 'action';

// Nombre del handler de un conmutador. Es la identidad de la fila dentro de la
// ventana: quien la dispara (el botón en el móvil, el test aquí) nombra la
// automatización y la fila, y nada más.
function claveDeFila(id, fila) {
  return `toggle:${id}:${fila}`;
}

// El texto de una fila viene del store, y el store lo escribió el móvil: un
// nombre con comillas o con `<` rompería el layout entero, no solo su fila.
function escapar(texto) {
  return String(texto)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Qué filas se ven encendidas, según el `mode` de la entrada:
//   off -> ninguna ; detect -> solo el detector ; act -> las dos.
// `mode` ausente es `act` (DATA.md §Schema, que es quien lo fija). Un valor
// que no sea ninguno de los tres enciende solo el detector: la fila que pulsa
// es la única que hace algo irreversible, y no se enciende sin decirlo.
function encendidas(modo) {
  const efectivo = (modo === undefined || modo === null) ? 'act' : modo;
  return {
    detector: efectivo !== 'off',
    action: efectivo === 'act',
  };
}

function indicador(encendido) {
  return encendido ? '🟢' : '🔴';
}

function conmutador(encendido) {
  return encendido ? 'ACTIVADO' : 'DESACTIVADO';
}

function etiquetas(entrada) {
  // Quien llama resuelve `actionName` desde `settings.defaultActionName`
  // (`effective`). Estos respaldos son solo la red que impide pintar una fila
  // en blanco: el panel no tiene settings y no puede heredar el default.
  const nombre = entrada.name ? entrada.name : entrada.id;
  return {
    detector: `Detectar ${nombre}`,
    action: entrada.actionName ? entrada.actionName : `Pulsar ${nombre}`,
  };
}

function filaXml(entrada, fila, texto, encendido) {
  return [
    '  <vertical margin="0 4">',
    `    <text text="${escapar(`${indicador(encendido)} ${texto}`)}" textSize="14sp"/>`,
    `    <button id="${escapar(claveDeFila(entrada.id, fila))}" text="${conmutador(encendido)}" textSize="12sp"/>`,
    '  </vertical>',
  ].join('\n');
}

function layoutDe(filas) {
  const lineas = ['<vertical padding="8">', '  <text text="AUTOMATIZACIONES" textSize="16sp" textStyle="bold"/>'];

  filas.forEach((entrada) => {
    const estado = encendidas(entrada.mode);
    const texto = etiquetas(entrada);
    lineas.push(filaXml(entrada, FILA_DETECTOR, texto.detector, estado.detector));
    lineas.push(filaXml(entrada, FILA_ACCION, texto.action, estado.action));
  });

  lineas.push('</vertical>');
  return lineas.join('\n');
}

// createPanel({onModeChange}) -> {show, hide}
function createPanel(deps) {
  const alConmutar = deps.onModeChange;

  let ventana = null;

  function registrarConmutador(destino, id, fila) {
    // La ventana no tiene `on`: el conmutador es la VISTA con ese id, expuesta
    // como propiedad. Comprobado en dispositivo el 2026-09-14 — «on no es una
    // funcion, es undefined» al abrir el panel.
    const clave = claveDeFila(id, fila);
    const vista = destino ? destino[clave] : null;
    if (!vista) throw new Error(`panel: el layout no declara el conmutador '${clave}'`);

    vista.on('click', () => {
      // Una ventana ya cerrada —o sustituida por un `show` posterior— no habla
      // en nombre del panel: sus conmutadores describen una lista vieja, y
      // atenderlos conmutaría a partir de un modo que ya cambió.
      if (ventana !== destino) return;
      // CRUDA: el id y la fila que se ha tocado. Ni el modo nuevo ni el store.
      alConmutar(id, fila);
    });
  }

  // show(filas): [{id, name, actionName, mode}]. Reconstruye el panel entero —
  // refrescar tras conmutar es otro `show`—, así que la ventana anterior se
  // cierra primero: apilarlas dejaría paneles muertos flotando sobre el juego,
  // y sus conmutadores seguirían avisando desde una lista ya vieja.
  function show(filas) {
    const lista = filas ? filas : [];
    hide();

    ui.run(() => {
      const nueva = floaty.window(layoutDe(lista));
      lista.forEach((entrada) => {
        registrarConmutador(nueva, entrada.id, FILA_DETECTOR);
        registrarConmutador(nueva, entrada.id, FILA_ACCION);
      });
      ventana = nueva;
    });
  }

  function hide() {
    if (!ventana) return;
    // Se suelta la referencia ANTES de cerrar: un segundo `hide()` no puede
    // volver a cerrar la misma ventana.
    const cerrando = ventana;
    ventana = null;
    ui.run(() => { cerrando.close(); });
  }

  return {
    show: show,
    hide: hide,
  };
}

module.exports = { createPanel: createPanel };
