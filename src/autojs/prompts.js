'use strict';

// Diálogos del sistema: preguntarle al owner mientras graba. Objeto plano, sin
// factory —la norma que ya fija `tapper.js`: no hay nada que recordar—. En Node
// solo se ejecuta con los globals falsos de `test/mocks/autojs-globals.js`.
//
// Se llaman desde el worker, NUNCA desde el hilo UI: `dialogs.*` bloquea hasta
// que el usuario responde, y en el hilo UI eso congela la interfaz —incluida la
// burbuja desde la que se pararía—.
//
// Aquí tampoco hay política: ni se valida lo que se escribe ni se decide qué
// pasa si se cancela. Eso es del flujo de grabación, que es quien sabe si toca
// repetir la pregunta o abortar el paso.

// confirm(texto) -> boolean
//
// Solo un `true` de verdad es un sí. `dialogs.confirm` puede devolver
// `undefined` (diálogo cerrado sin responder), y lo irreversible —sobreescribir
// una automatización ya grabada— no se dispara con algo que resulte ser truthy.
function confirm(texto) {
  return dialogs.confirm(texto) === true;
}

// ask(texto, pordefecto) -> string|null
//
// `null` es CANCELAR, y tiene que seguir siendo `null`: convertirlo en `''`
// borraría la diferencia entre «el usuario se ha ido» —que aborta el paso— y
// «ha escrito nada», que el flujo puede querer repreguntar. Por eso la cadena
// vacía escrita a mano se devuelve tal cual y no se confunde con cancelar.
function ask(texto, pordefecto) {
  const respuesta = dialogs.rawInput(texto, pordefecto === undefined ? '' : pordefecto);
  if (respuesta === null || respuesta === undefined) return null;
  return String(respuesta);
}

module.exports = { confirm: confirm, ask: ask };
