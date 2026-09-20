'use strict';

// SONDA: ¿ve el servicio de accesibilidad algo dentro del juego?
//
// No es parte del runtime. Es un script SUELTO que se lanza a mano desde
// AutoJS6 y contesta UNA pregunta, la que decide el diseño de todo lo demás:
//
//   ¿expone este juego un árbol de vistas de Android, o es un lienzo opaco?
//
// Si expusiera nodos con texto («AHUMADERO», «Crear», «CERRAR»), el camino
// bueno sería ese: leer la ventana en vez de comparar píxeles. Se acabarían las
// plantillas, el `threshold`, el `similarity` y —sobre todo— la captura de
// pantalla, que es la pieza que en este dispositivo no se sostiene. Si no
// expone nada, queda confirmado por medida que el único camino es la imagen, y
// esta sonda no hay que volver a correrla.
//
// Se lanza SOLA, no como proyecto: AutoJS6 → abrir este fichero → ▶. No toca
// nada, solo lee y escribe en el log.

// Segundos que espera antes de mirar, para dar tiempo a salir de AutoJS6 y
// dejar el ahumadero abierto en pantalla.
var ESPERA_S = 8;

// Techo de nodos que se recorren. Un árbol de una app normal son cientos; si
// esto se alcanza, el dato que importa (que HAY árbol) ya está dado.
var MAX_NODOS = 400;

// Cuántos nodos con texto se imprimen. Con ver unos cuantos basta para saber si
// el texto de la interfaz del juego está ahí.
var MAX_IMPRIMIR = 25;

auto.waitFor();

toast('Sonda: abre el ahumadero, miro en ' + ESPERA_S + ' s');
console.log('sonda: esperando ' + ESPERA_S + ' s — deja el ahumadero abierto en pantalla');
sleep(ESPERA_S * 1000);

console.log('sonda: paquete en primer plano = ' + intentar(currentPackage));
console.log('sonda: actividad = ' + intentar(currentActivity));

var raiz = null;
try {
  raiz = auto.root;
} catch (error) {
  console.log('sonda: `auto.root` ha lanzado (' + error.message + ')');
}

if (!raiz) {
  console.log('sonda: NO hay árbol de vistas — el juego es opaco para accesibilidad.');
  console.log('sonda: veredicto = SOLO IMAGEN. La detección tiene que ir por captura.');
  toast('Sonda: sin árbol de vistas');
} else {
  var visto = { nodos: 0, conTexto: 0, clickables: 0, clases: {}, textos: [] };
  recorrer(raiz, 0, visto);

  console.log('sonda: ' + visto.nodos + ' nodos, ' + visto.conTexto + ' con texto, '
    + visto.clickables + ' clickables');
  console.log('sonda: clases = ' + Object.keys(visto.clases).join(', '));
  for (var i = 0; i < visto.textos.length; i += 1) console.log('sonda:   ' + visto.textos[i]);

  if (visto.conTexto === 0) {
    console.log('sonda: veredicto = SOLO IMAGEN. Hay árbol, pero sin una sola vista con texto');
    console.log('sonda: fuera de la propia superficie: es el lienzo del juego, no su interfaz.');
  } else {
    console.log('sonda: veredicto = HAY INTERFAZ LEGIBLE. Esto cambia el diseño:');
    console.log('sonda: se puede detectar y pulsar por texto, sin captura de pantalla.');
  }
  toast('Sonda: ' + visto.nodos + ' nodos, ' + visto.conTexto + ' con texto');
}

console.log('sonda: fin');

// Recorrido en profundidad con techo. Cada nodo puede lanzar al consultarlo
// —un árbol vivo cambia mientras se lee—, así que cada lectura va protegida: la
// sonda tiene que llegar al veredicto aunque se le caiga una rama.
function recorrer(nodo, nivel, visto) {
  if (!nodo || visto.nodos >= MAX_NODOS) return;
  visto.nodos += 1;

  var clase = intentar(function () { return nodo.className(); });
  visto.clases[clase] = true;

  // Por `crudo` y no por `intentar`: `intentar` devuelve el centinela
  // '(vacío)' cuando no hay valor, y ese centinela es TEXTO. Contarlo como
  // contenido es lo que hizo que la sonda dijera «7 nodos, 7 con texto» sobre
  // un árbol de seis contenedores vacíos, y con ello el veredicto contrario al
  // que tocaba — el 2026-09-20, en el único dato que la sonda existe para dar.
  var dice = primeroConTexto([
    crudo(function () { return nodo.text(); }),
    crudo(function () { return nodo.desc(); }),
  ]);

  if (crudo(function () { return nodo.clickable(); }) === true) visto.clickables += 1;

  if (dice) {
    // La superficie del juego NO es la interfaz del juego. Un Unity expone
    // siempre su `SurfaceView` con la descripción «Game view», y es un rótulo
    // fijo del reproductor: contarlo como interfaz legible convierte a CUALQUIER
    // juego Unity en un falso positivo. Se imprime igual —es parte de la
    // evidencia— pero no cuenta para el veredicto.
    var esLaSuperficie = clase.indexOf('SurfaceView') !== -1;
    if (!esLaSuperficie) visto.conTexto += 1;
    if (visto.textos.length < MAX_IMPRIMIR) {
      visto.textos.push('«' + dice + '» ' + clase
        + (esLaSuperficie ? ' [la superficie, no cuenta]' : '')
        + ' en ' + intentar(function () { return nodo.bounds(); }));
    }
  }

  var cuantos = parseInt(intentar(function () { return nodo.childCount(); }), 10);
  if (isNaN(cuantos)) return;
  for (var i = 0; i < cuantos; i += 1) {
    // Por `crudo` y NO por `intentar`: este es el único sitio donde hace falta
    // el objeto y no su texto. Con el nodo convertido a cadena, la recursión no
    // baja del primer nivel y la sonda diría «no hay nada» en un árbol lleno,
    // que es justo el veredicto que no se puede equivocar.
    var hijo = crudo(function () { return nodo.child(i); });
    if (hijo) recorrer(hijo, nivel + 1, visto);
  }
}

// El primer valor que sea texto DE VERDAD. Un nodo sin texto puede devolver
// null, undefined o la cadena vacía según el nodo y la versión, y los tres son
// lo mismo: nada que leer.
function primeroConTexto(valores) {
  for (var i = 0; i < valores.length; i += 1) {
    var valor = valores[i];
    if (typeof valor === 'string' && valor !== '' && valor !== 'null') return valor;
  }
  return null;
}

function crudo(fn) {
  try {
    return fn();
  } catch (error) {
    return null;
  }
}

// Todo lo que esta sonda consulta puede no existir en esta versión de AutoJS6.
// Un «no existe» es un dato, no un motivo para no llegar al veredicto.
function intentar(fn) {
  try {
    var valor = fn();
    return valor === null || valor === undefined ? '(vacío)' : String(valor);
  } catch (error) {
    return '(no disponible: ' + error.message + ')';
  }
}
