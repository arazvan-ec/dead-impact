'use strict';

// SONDA: ¿el OCR lee el panel de una estación y distingue «Crear» de «Acelerar»?
//
// Premisa de PR-3 y de la casilla 3 del objetivo actual
// (`docs/plans/campamento-flows.md`): el flujo de la ronda abre el panel,
// comprueba el título por OCR, y pulsa el botón de abajo a la derecha SOLO si
// pone «Crear». Con una receta en marcha ese mismo botón, en el mismo sitio, es
// «Acelerar» y gasta gemas. Antes de escribir el flujo hay que medir en el móvil:
//   1. si el título «NOMBRE • NIVEL» se lee, y con qué confianza y caja;
//   2. si «Se puede crear: N» se lee en cada una de las 4 filas;
//   3. si el texto del botón se lee y se clasifica bien (Crear / Acelerar);
//   4. si las tres lecturas seguidas dan lo mismo (estabilidad) y cuánto tarda.
//
// Regiones y coordenadas de `docs/research/campamento-video.md` (2316x1080).
// El botón no tiene recuadro medido en el vídeo: se usa una banda ancha
// alrededor de (1805, 983) y esta sonda dice dónde cae el texto.
//
// Cómo se usa:
//   1. Cierra el script principal («salir» en la burbuja).
//   2. Abre el panel de una estación (conviene probar con uno vacío y con una
//      receta en marcha, en dos ejecuciones).
//   3. Ejecuta este fichero desde AutoJS6, acepta la captura y vuelve al juego
//      en menos de 8 s. No toques nada: la sonda NO pulsa nada.
//   4. Pasa a Claude la carpeta Pictures/dead-impact-sonda-panel/ (resumen.txt
//      y las capturas).

// [x, y, ancho, alto] en píxeles del móvil (2316x1080).
var TITULO = [110, 25, 500, 75];
var FILAS_Y = [196, 387, 578, 769];
var BOTON = [1500, 940, 610, 86];
var LECTURAS = 3;
var HUECO_MS = 1000;
var ESPERA_MS = 8000;
// Con menos confianza que esto el botón no se da por «Crear» aunque el texto
// case: un «Crear» mal leído no puede acabar en un toque sobre «Acelerar».
var CONF_MIN_CREAR = 0.6;
var ANCHO_ESPERADO = 2316;
var ALTO_ESPERADO = 1080;
var MARGEN_CAJA = 20;
var ESTACIONES = ['FUNDICION', 'BANCO DE CARPINTERO', 'MESA DE COSTURA', 'AHUMADERO'];
var CARPETA = files.join(files.getSdcardPath(), 'Pictures/dead-impact-sonda-panel');

function regionFila(i) {
  var y = FILAS_Y[i];
  return [280, y + 25, 330, 50];
}

var lineas = [];
function anotar(texto) {
  console.log('panel: ' + texto);
  lineas.push(texto);
}

function guardarResumen() {
  try {
    files.write(files.join(CARPETA, 'resumen.txt'), lineas.join('\n') + '\n');
  } catch (e) {
    console.log('panel: no se pudo escribir resumen.txt: ' + e);
  }
}

// --- Lectura del texto -------------------------------------------------------

var ACENTOS = { 'á': 'a', 'à': 'a', 'ä': 'a', 'â': 'a', 'é': 'e', 'è': 'e', 'ë': 'e', 'ê': 'e',
  'í': 'i', 'ì': 'i', 'ï': 'i', 'î': 'i', 'ó': 'o', 'ò': 'o', 'ö': 'o', 'ô': 'o',
  'ú': 'u', 'ù': 'u', 'ü': 'u', 'û': 'u', 'ñ': 'n' };

// Minúsculas y sin acentos. Sin `String.prototype.normalize`: Rhino no lo trae
// en todas las versiones.
function normalizar(texto) {
  var bajo = String(texto).toLowerCase();
  var salida = '';
  for (var i = 0; i < bajo.length; i += 1) {
    var c = bajo.charAt(i);
    salida += ACENTOS[c] !== undefined ? ACENTOS[c] : c;
  }
  return salida;
}

// Palabras de solo letras: lo que no sea letra (números, •, 💎, signos) separa.
function palabras(texto) {
  return normalizar(texto).split(/[^a-z]+/).filter(function (p) { return p.length > 0; });
}

function distancia(a, b) {
  var fila = [];
  for (var j = 0; j <= b.length; j += 1) fila.push(j);
  for (var i = 1; i <= a.length; i += 1) {
    var previo = fila[0];
    fila[0] = i;
    for (var k = 1; k <= b.length; k += 1) {
      var guardado = fila[k];
      var coste = a.charAt(i - 1) === b.charAt(k - 1) ? 0 : 1;
      fila[k] = Math.min(fila[k] + 1, fila[k - 1] + 1, previo + coste);
      previo = guardado;
    }
  }
  return fila[b.length];
}

// «Se puede crear: N». Devuelve el número, o null si no está el texto o no hay
// número tras él. «SE PUEDE CREAR:0» da 0.
function parsearSePuedeCrear(texto) {
  var m = /se\s*puede\s*crear\s*[:;.,]?\s*(\d+)/.exec(normalizar(texto));
  return m ? parseInt(m[1], 10) : null;
}

// Título «NOMBRE • NIVEL»: el nombre son las palabras hasta el nivel. Se quitan
// del final las palabras de una letra (el • mal leído) y los números romanos.
function parsearTitulo(texto) {
  var ps = palabras(texto);
  var nivel = '';
  while (ps.length > 0) {
    var ultima = ps[ps.length - 1];
    if (ultima.length <= 1 || /^[ivx]+$/.test(ultima)) {
      if (/^[ivx]+$/.test(ultima) && nivel === '') nivel = ultima.toUpperCase();
      ps.pop();
    } else {
      break;
    }
  }
  var nombre = ps.join(' ').toUpperCase();
  return { nombre: nombre, nivel: nivel, conocida: ESTACIONES.indexOf(nombre) >= 0 };
}

// Botón: Crear solo si las palabras son EXACTAMENTE «crear» y la confianza llega.
// Cualquier palabra parecida a «acelerar» (hasta 2 letras mal leídas) lo hace
// Acelerar, y gana aunque «crear» también aparezca. Todo lo demás, desconocido.
function clasificarBoton(texto, confianza) {
  var ps = palabras(texto);
  for (var i = 0; i < ps.length; i += 1) {
    if (distancia(ps[i], 'acelerar') <= 2) return 'Acelerar';
  }
  if (ps.length === 1 && ps[0] === 'crear' && confianza >= CONF_MIN_CREAR) return 'Crear';
  return 'desconocido';
}

// --- OCR de una región -------------------------------------------------------

function guardar(imagen, nombre) {
  try {
    images.save(imagen, files.join(CARPETA, nombre), 'jpg', 95);
  } catch (e) {
    anotar('no se pudo guardar ' + nombre + ': ' + e);
  }
}

// Lee una región del frame: recorta, guarda el recorte, ocr.detect y junta las
// cajas en un texto. El frame NO se recicla (es de captureScreen); el recorte sí.
// Las cajas de ocr.detect vienen relativas al recorte: `caja` sale en píxeles
// del móvil.
function leerRegion(frame, region, nombreRecorte) {
  var lectura = { region: region, texto: '', confianza: 0, ms: 0, cajas: 0, caja: null, error: null };
  var recorte = null;
  var cajas = null;
  var arranque = Date.now();
  try {
    recorte = images.clip(frame, region[0], region[1], region[2], region[3]);
    guardar(recorte, nombreRecorte);
    arranque = Date.now();
    cajas = ocr.detect(recorte);
  } catch (e) {
    lectura.error = String(e).split('\n')[0];
  }
  lectura.ms = Date.now() - arranque;
  if (recorte) recorte.recycle();
  if (!cajas) return lectura;

  var textos = [];
  // Sin ningún dato numérico de confianza, la confianza es 0, no 1: un «Crear»
  // sin confianza no puede pasar el umbral.
  var minima = null;
  var caja = null;
  for (var i = 0; i < cajas.length; i += 1) {
    var c = cajas[i];
    textos.push(String(c.label));
    if (typeof c.confidence === 'number' && (minima === null || c.confidence < minima)) minima = c.confidence;
    if (c.bounds) {
      var b = {
        izq: region[0] + c.bounds.left, arr: region[1] + c.bounds.top,
        der: region[0] + c.bounds.right, aba: region[1] + c.bounds.bottom,
      };
      caja = caja === null ? b : {
        izq: Math.min(caja.izq, b.izq), arr: Math.min(caja.arr, b.arr),
        der: Math.max(caja.der, b.der), aba: Math.max(caja.aba, b.aba),
      };
    }
  }
  lectura.texto = textos.join(' ');
  lectura.confianza = minima === null ? 0 : minima;
  lectura.cajas = cajas.length;
  lectura.caja = caja;
  return lectura;
}

function conf(lectura) {
  return lectura.cajas > 0 ? lectura.confianza.toFixed(2) : '-';
}

function textoCaja(caja) {
  return caja === null ? 'sin caja' : 'caja (' + caja.izq + ',' + caja.arr + ')-(' + caja.der + ',' + caja.aba + ')';
}

function lineaRegion(etiqueta, lectura) {
  var fin = lectura.error !== null ? 'ERROR ' + lectura.error : '«' + lectura.texto + '» conf ' + conf(lectura) + ' · ' + lectura.cajas + ' cajas';
  return '  ' + etiqueta + ' [' + lectura.region.join(',') + ']: ' + fin + ' · ' + lectura.ms + ' ms';
}

// Una lectura entera del panel: título, 4 filas y botón, más el veredicto.
function leerPanel(frame, k) {
  var p = 'L' + k + '-';
  guardar(frame, p + 'pantalla.jpg');
  var titulo = leerRegion(frame, TITULO, p + 'titulo.jpg');
  var filas = [];
  for (var i = 0; i < FILAS_Y.length; i += 1) {
    filas.push(leerRegion(frame, regionFila(i), p + 'fila' + (i + 1) + '.jpg'));
  }
  var boton = leerRegion(frame, BOTON, p + 'boton.jpg');
  var est = parsearTitulo(titulo.texto);
  var veredicto = {
    estacion: est.nombre === '' ? 'desconocida' : est.nombre,
    nivel: est.nivel,
    conocida: est.conocida,
    filas: filas.map(function (f) { return parsearSePuedeCrear(f.texto); }),
    boton: clasificarBoton(boton.texto, boton.confianza),
  };
  return { titulo: titulo, filas: filas, boton: boton, veredicto: veredicto };
}

function textoVeredicto(v) {
  var ns = v.filas.map(function (n) { return n === null ? '?' : String(n); }).join(', ');
  var nivel = v.nivel === '' ? 'sin nivel' : 'nivel ' + v.nivel;
  return 'estación ' + v.estacion + ' (' + nivel + (v.conocida ? ', conocida' : ', NO está en la lista') + ') · N por fila = ' + ns + ' · botón ' + v.boton;
}

function clave(v) {
  return [v.estacion, v.filas.join(','), v.boton].join('|');
}

function todasIguales(valores) {
  for (var i = 1; i < valores.length; i += 1) if (valores[i] !== valores[0]) return false;
  return true;
}

// --- Programa ----------------------------------------------------------------

files.ensureDir(files.join(CARPETA, 'x'));

if (typeof ocr === 'undefined' || typeof ocr.detect !== 'function') {
  anotar('este AutoJS6 no tiene ocr.detect — no se puede seguir');
  guardarResumen();
  exit();
}


if (!images.requestScreenCapture({ oneShot: false })) {
  anotar('permiso de captura denegado — no se puede seguir');
  guardarResumen();
  exit();
}
toast('Sonda panel: vuelve al juego con el panel abierto, 8 s');
anotar('8 s para volver al juego con el panel de una estación abierto. No toques la pantalla: la sonda no pulsa nada.');
sleep(ESPERA_MS);

// La primera captura tras volver al juego salió cortada en sonda-caminar: se
// descarta una antes de leer.
try { images.captureScreen(); } catch (e) { anotar('captura de descarte falló: ' + e); }
sleep(500);

var resultados = [];
for (var k = 1; k <= LECTURAS; k += 1) {
  var t0 = Date.now();
  var frame = null;
  try {
    frame = images.captureScreen();
  } catch (e) {
    anotar('lectura ' + k + ': captura falló: ' + e);
  }
  if (!frame) {
    anotar('lectura ' + k + '/' + LECTURAS + ': sin frame');
  } else {
    var capturaMs = Date.now() - t0;
    // El tamaño se mira en la CAPTURA (el juego en horizontal), no en `device`,
    // que sigue a la orientación de AutoJS6 mientras está delante.
    var ancho = typeof frame.getWidth === 'function' ? frame.getWidth() : frame.width;
    var alto = typeof frame.getHeight === 'function' ? frame.getHeight() : frame.height;
    if (ancho !== ANCHO_ESPERADO || alto !== ALTO_ESPERADO) {
      anotar('AVISO: captura de ' + ancho + 'x' + alto + ', las regiones son para ' + ANCHO_ESPERADO + 'x' + ALTO_ESPERADO);
    }
    var r = leerPanel(frame, k);
    resultados.push(r);
    anotar('lectura ' + k + '/' + LECTURAS + ' (captura ' + capturaMs + ' ms)');
    anotar(lineaRegion('título', r.titulo));
    anotar('  título · ' + textoCaja(r.titulo.caja));
    for (var i = 0; i < r.filas.length; i += 1) anotar(lineaRegion('fila ' + (i + 1), r.filas[i]));
    anotar(lineaRegion('botón', r.boton));
    anotar('  botón · ' + textoCaja(r.boton.caja));
    anotar('  veredicto: ' + textoVeredicto(r.veredicto));
  }
  if (k < LECTURAS) sleep(HUECO_MS);
}

if (resultados.length === 0) {
  anotar('ninguna lectura terminó — no hay veredicto');
} else {
  // Estabilidad: las lecturas dan lo mismo en estación, N por fila y botón.
  var claves = resultados.map(function (x) { return clave(x.veredicto); });
  var textos = resultados.map(function (x) {
    return [x.titulo.texto, x.filas.map(function (f) { return f.texto; }).join('/'), x.boton.texto].join('|');
  });
  var estable = resultados.length === LECTURAS && todasIguales(claves);
  anotar('estabilidad (' + resultados.length + ' lecturas): veredicto ' + (estable ? 'ESTABLE' : 'INESTABLE')
    + ' · texto OCR idéntico ' + (todasIguales(textos) ? 'sí' : 'no'));
  if (estable) anotar('veredicto final: ' + textoVeredicto(resultados[0].veredicto));

  // Caja del texto del título (unión de las lecturas), para ajustar la región.
  var union = null;
  resultados.forEach(function (x) {
    var c = x.titulo.caja;
    if (c === null) return;
    union = union === null ? c : {
      izq: Math.min(union.izq, c.izq), arr: Math.min(union.arr, c.arr),
      der: Math.max(union.der, c.der), aba: Math.max(union.aba, c.aba),
    };
  });
  if (union === null) {
    anotar('caja del título: no se midió (ocr.detect no dio bounds)');
  } else {
    var sx = Math.max(0, union.izq - MARGEN_CAJA);
    var sy = Math.max(0, union.arr - MARGEN_CAJA);
    anotar('caja del título medida: (' + union.izq + ',' + union.arr + ')-(' + union.der + ',' + union.aba + '), '
      + (union.der - union.izq) + 'x' + (union.aba - union.arr) + ' px; región actual [' + TITULO.join(',') + ']');
    anotar('región sugerida con margen de ' + MARGEN_CAJA + ' px: [' + sx + ',' + sy + ','
      + (union.der + MARGEN_CAJA - sx) + ',' + (union.aba + MARGEN_CAJA - sy) + ']');
  }
}

anotar('terminado. Capturas y resumen en ' + CARPETA);
guardarResumen();
toast('Sonda panel: terminado');
