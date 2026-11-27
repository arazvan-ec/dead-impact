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
// Globals cubiertos: `images.{requestScreenCapture,captureScreen,read,matchTemplate,findImage,clip,save}`,
// `press`, `gesture`, `swipe`, `back`, `auto.waitFor`, `device.{width,height}`, `toast`,
// `sleep`, `java`, `files.{read,write,exists,cwd,move,remove,listDir,ensureDir}`,
// `dialogs.{confirm,rawInput,select}`, `events.{observeKey,onKeyDown,setKeyInterceptionEnabled}`,
// `ocr.detect`, `ui.run`, `threads.start` y `floaty.{window,rawWindow,hasPermission,requestPermission}`.
//
// `ui.run` y `threads.start` ejecutan **inline**, a proposito. La concurrencia
// real no se puede reproducir en Node y se valida en el movil (Job 7); lo que
// si es contrato es QUE se manda a cada hilo y EN QUE ORDEN, y eso lo deja
// afirmable `spies.eventos` (log ordenado de todas las llamadas) junto con el
// `eventos` propio de cada hilo. Hacerlos asincronos volveria no deterministas
// los tests de los adaptadores.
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

const GLOBALES = ['images', 'press', 'gesture', 'swipe', 'back', 'auto', 'device', 'toast', 'sleep', 'java',
  'files', 'dialogs', 'events', 'ocr', 'ui', 'threads', 'floaty',
  // Node ya los tiene: entran aqui para que `uninstall` restaure los suyos y
  // ningun test deje al runner con el doble puesto.
  'setInterval', 'clearInterval'];

let previos = null;

// `console` no se sustituye entero —Node lo necesita para informar de la suite—:
// solo se le cuelga el miembro de AutoJS6 que usa `env.guardarLogEn`.
let previoLogConfig = null;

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

// Normaliza una ruta como haria el movil: lo relativo cuelga de `cwd`, y `.`,
// `..` y las barras repetidas se colapsan. Es lo que hace que
// `settings.deviceStorePath` (relativa) y la misma ruta bajo `files.cwd()`
// sean EL MISMO fichero del FS en memoria, y no dos.
function normalizarRuta(ruta, cwd) {
  let completa = String(ruta);
  if (completa.charAt(0) !== '/') completa = `${cwd}/${completa}`;
  const partes = [];
  completa.split('/').forEach((parte) => {
    if (parte === '' || parte === '.') return;
    if (parte === '..') { partes.pop(); return; }
    partes.push(parte);
  });
  return `/${partes.join('/')}`;
}

// Ventana `floaty` falsa. `llamadas` guarda los metodos en orden —la unica
// forma de afirmar «el picker se oculto ANTES de capturar»— y `on`/`emitir`
// son el registro de handlers: el adaptador registra, el test dispara.
// Vista hija de una ventana `floaty`. La ventana NO tiene handlers planos: el
// unico camino real es `ventana[id].on('click', cb)`, con las vistas expuestas
// como propiedades por su id. Comprobado en dispositivo el 2026-09-14: el panel
// llamaba `ventana.on(clave, cb)` y AutoJS6 contesto «on no es una funcion, es
// undefined» — y la suite lo daba por bueno porque este doble ofrecia ese
// metodo inventado.
function crearVistaHija(id) {
  const vista = { id: id, textos: [], attrs: [], handlers: {} };
  vista.setText = function (texto) { vista.textos.push(texto); return vista; };
  vista.attr = function (nombre, valor) { vista.attrs.push({ nombre: nombre, valor: valor }); return vista; };
  vista.setOnTouchListener = function (cb) { return vista.on('touch', cb); };
  vista.on = function (nombre, cb) {
    if (!vista.handlers[nombre]) vista.handlers[nombre] = [];
    vista.handlers[nombre].push(cb);
    return vista;
  };
  vista.emitir = function (nombre) {
    const args = Array.prototype.slice.call(arguments, 1);
    (vista.handlers[nombre] || []).forEach((cb) => { cb.apply(null, args); });
    return vista;
  };
  return vista;
}

// Los ids que declara el layout. Es lo que decide que vistas existen: una que
// el layout no declara no existe en el dispositivo tampoco.
function idsDelLayout(layout) {
  const encontrados = [];
  const re = /id="([^"]+)"/g;
  let m;
  while ((m = re.exec(String(layout))) !== null) encontrados.push(m[1]);
  return encontrados;
}

function crearVentana(tipo, layout) {
  const handlers = {};

  function anotar(metodo, args) {
    ventana.llamadas.push({ metodo: metodo, args: Array.prototype.slice.call(args) });
  }

  const ventana = {
    tipo: tipo,
    layout: layout,
    llamadas: [],
    handlers: handlers,
    cerrada: false,
    tamano: null,
    posicion: null,
    touchable: null,
    exitOnCloseLlamado: false,
  };

  ventana.setSize = function (width, height) {
    anotar('setSize', arguments);
    ventana.tamano = { width: width, height: height };
    return ventana;
  };
  ventana.setTouchable = function (valor) {
    anotar('setTouchable', arguments);
    ventana.touchable = valor;
    return ventana;
  };
  ventana.setPosition = function (x, y) {
    anotar('setPosition', arguments);
    ventana.posicion = { x: x, y: y };
    return ventana;
  };
  // `getX`/`getY` y `setAdjustEnabled` son API real de `JsResizableWindow`
  // (declaraciones oficiales): leer donde quedo la ventana y permitir moverla
  // y redimensionarla con el modo de ajuste de AutoJS6.
  ventana.getX = function () { return ventana.posicion ? ventana.posicion.x : 0; };
  ventana.getY = function () { return ventana.posicion ? ventana.posicion.y : 0; };
  ventana.ajustable = null;
  ventana.setAdjustEnabled = function (valor) {
    anotar('setAdjustEnabled', arguments);
    ventana.ajustable = valor;
    return ventana;
  };
  ventana.exitOnClose = function () {
    anotar('exitOnClose', arguments);
    ventana.exitOnCloseLlamado = true;
    return ventana;
  };
  ventana.close = function () {
    anotar('close', arguments);
    ventana.cerrada = true;
    return ventana;
  };

  // `JsResizableWindow` y `JsRawWindow` NO tienen `on` ni `setOnTouchListener`
  // (declaraciones oficiales de AutoJS6): lo que exponen es `findView` y las
  // vistas como propiedades por id. Este doble ofrece solo eso, para que el
  // codigo no pueda escribirse contra un metodo que el dispositivo no tiene.
  ventana.vistas = {};
  idsDelLayout(layout).forEach((id) => {
    ventana.vistas[id] = crearVistaHija(id);
    ventana[id] = ventana.vistas[id];
  });
  ventana.findView = function (id) {
    anotar('findView', arguments);
    return ventana.vistas[id] || null;
  };

  return ventana;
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

  previoLogConfig = { presente: 'setGlobalLogConfig' in console, valor: console.setGlobalLogConfig };

  const spies = {
    console: { setGlobalLogConfig: [] },
    auto: { waitFor: 0 },
    images: {
      requestScreenCapture: 0,
      requestScreenCaptureArgs: [],
      captureScreen: 0,
      copy: [],
      read: [],
      matchTemplate: [],
      findImage: [],
      clip: [],
      save: [],
    },
    ocr: { detect: [] },
    press: [],
    gestures: [],
    swipes: [],
    backs: 0,
    toasts: [],
    sleeps: [],
    logs: [],
    buffers: [],
    files: { reads: [], writes: [], moves: [], removes: [], exists: [], ensureDirs: [] },
    dialogs: { confirm: [], rawInput: [], select: [] },
    // `events`: lo que el codigo del movil pide a la API de teclas. Los
    // listeners quedan en `teclas` para que un test pueda PULSAR la tecla.
    events: { observeKey: 0, interceptions: [], listeners: [] },
    uiRun: 0,
    threads: [],
    floaty: { windows: [], rawWindows: [], hasPermission: 0, requestPermission: 0 },
    timers: { intervalos: [], limpiados: [] },
    // Log ordenado de TODAS las llamadas mockeadas. Es lo que convierte «que
    // se manda a cada hilo y en que orden» en un deepEqual de una linea.
    eventos: [],
  };

  // El hilo en curso, para atribuirle lo que corra dentro. `threads.start`
  // ejecuta inline, asi que basta una variable: no hay solapamiento real.
  let hiloActual = null;

  function registrar(tipo, datos) {
    const evento = Object.assign({ tipo: tipo }, datos || {});
    spies.eventos.push(evento);
    if (hiloActual) hiloActual.eventos.push(evento);
    return evento;
  }

  const resolucion = opciones.device || { width: 1080, height: 2400 };
  const permiso = comoFuncion(opciones.requestScreenCapture, function () { return true; });
  const leer = comoFuncion(opciones.read, function (ruta) {
    return crearImagen({ width: 40, height: 40, nombre: ruta });
  });
  const capturar = comoFuncion(opciones.captureScreen, function () {
    return crearImagen({ width: resolucion.width, height: resolucion.height, nombre: 'frame' });
  });
  const emparejar = comoFuncion(opciones.matchTemplate, function () { return crearResultado([]); });
  // `images.findImage(img, plantilla, opciones)` devuelve un Point `{x, y}` o
  // null. El override recibe los tres argumentos, plantilla incluida, que es lo
  // que deja decidir según QUÉ trozo se busca. Sin override no encuentra nada.
  const encontrar = comoFuncion(opciones.findImage, function () { return null; });
  const recortar = comoFuncion(opciones.clip, function (img) { return img; });
  // `ocr.detect(img)` devuelve cajas `{label, confidence, bounds: {left, top, right, bottom}}`,
  // la forma de `OcrResult`. Sin override no lee nada.
  const leerTexto = comoFuncion(opciones.ocrDetect, function () { return []; });
  const guardar = comoFuncion(opciones.save, function () { return true; });
  // Sin override no se confirma y no se escribe nada: el camino feliz hay que
  // pedirlo, igual que `dryRun: true` en las fixtures.
  const confirmar = comoFuncion(opciones.confirm, function () { return false; });
  const preguntar = comoFuncion(opciones.rawInput, function () { return null; });
  const permisoFloaty = comoFuncion(opciones.floatyPermission, function () { return true; });
  // `dialogs.select` devuelve el INDICE elegido; -1 es cancelar (lo hace el
  // dispositivo). Sin override se cancela, como `confirm` sin confirmar.
  const elegir = comoFuncion(opciones.select, function () { return -1; });

  // FS en memoria, por ruta normalizada. Se puede sembrar con `opciones.files`.
  const cwd = opciones.cwd || '/sdcard/dead-impact';
  const sistemaFicheros = {};
  Object.keys(opciones.files || {}).forEach((ruta) => {
    sistemaFicheros[normalizarRuta(ruta, cwd)] = opciones.files[ruta];
  });

  globalThis.images = {
    requestScreenCapture: function (opciones) {
      spies.images.requestScreenCapture += 1;
      // El ARGUMENTO, no solo la cuenta: en Android 16 la proyeccion pedida sin
      // opciones solo sirve para una captura, y pedirla con `{oneShot: false}`
      // aguanta las que hagan falta. La diferencia entre que el bucle vea la
      // pantalla o no cabe en este parametro, asi que hay que poder afirmarlo.
      spies.images.requestScreenCaptureArgs.push(opciones);
      registrar('images.requestScreenCapture');
      return permiso(opciones);
    },
    captureScreen: function () {
      spies.images.captureScreen += 1;
      registrar('images.captureScreen');
      return capturar();
    },
    read: function (ruta) {
      spies.images.read.push(ruta);
      registrar('images.read', { ruta: ruta });
      return leer(ruta);
    },
    matchTemplate: function (img, plantilla, opcionesMatch) {
      spies.images.matchTemplate.push({ img: img, template: plantilla, options: opcionesMatch });
      registrar('images.matchTemplate');
      return emparejar(img, plantilla, opcionesMatch);
    },
    findImage: function (img, plantilla, opcionesFind) {
      spies.images.findImage.push({ img: img, template: plantilla, options: opcionesFind });
      registrar('images.findImage');
      return encontrar(img, plantilla, opcionesFind);
    },
    // Copia INDEPENDIENTE: reciclar el original no la toca. Es la propiedad que
    // el grabador necesita, porque el bucle recicla los frames que captura.
    copy: function (img) {
      spies.images.copy.push(img);
      registrar('images.copy');
      return crearImagen({ width: img.width, height: img.height, nombre: 'copia' });
    },
    clip: function (img, x, y, w, h) {
      spies.images.clip.push({ img: img, x: x, y: y, w: w, h: h });
      registrar('images.clip', { x: x, y: y, w: w, h: h });
      return recortar(img, x, y, w, h);
    },
    // Alimenta el MISMO FS en memoria: tras `save`, `files.exists(ruta)` es
    // cierto. Es lo que permite al grabador escribir la plantilla en temporal
    // y moverla luego con `files.move`, la misma disciplina que el JSON.
    save: function (img, ruta, formato, calidad) {
      spies.images.save.push({ img: img, ruta: ruta, formato: formato, calidad: calidad });
      registrar('images.save', { ruta: ruta, formato: formato, calidad: calidad });
      sistemaFicheros[normalizarRuta(ruta, cwd)] = `<png ${img.width}x${img.height}>`;
      return guardar(img, ruta, formato, calidad);
    },
  };

  globalThis.ocr = {
    detect: function (img, opcionesOcr) {
      spies.ocr.detect.push({ img: img, options: opcionesOcr });
      registrar('ocr.detect');
      return leerTexto(img, opcionesOcr);
    },
  };

  globalThis.press = function (x, y, durationMs) {
    spies.press.push({ x: x, y: y, durationMs: durationMs });
    registrar('press', { x: x, y: y });
    return true;
  };

  // Gestos globales de AutoJS6 (`aj6-int-automator.d.ts`). No sustituyen a
  // `press`: el corredor de flujos los usa para swipe, walk y back.
  // `observeKey` puede LANZAR en el movil (el servicio de accesibilidad tiene
  // que tener activada la observacion de teclas): `opciones.observeKeyLanza`.
  globalThis.gesture = function (durationMs) {
    const puntos = Array.prototype.slice.call(arguments, 1);
    spies.gestures.push({ durationMs: durationMs, points: puntos });
    registrar('gesture', { durationMs: durationMs });
    return true;
  };
  globalThis.swipe = function (x1, y1, x2, y2, durationMs) {
    spies.swipes.push({ x1: x1, y1: y1, x2: x2, y2: y2, durationMs: durationMs });
    registrar('swipe');
    return true;
  };
  globalThis.back = function () {
    spies.backs += 1;
    registrar('back');
    return true;
  };

  console.setGlobalLogConfig = function (config) {
    spies.console.setGlobalLogConfig.push(config);
  };

  globalThis.events = {
    observeKey: function () {
      if (opciones.observeKeyLanza) throw new Error('events.observeKey: observacion de teclas desactivada');
      spies.events.observeKey += 1;
      registrar('events.observeKey');
    },
    onKeyDown: function (tecla, listener) {
      spies.events.listeners.push({ tecla: tecla, listener: listener });
      registrar('events.onKeyDown', { tecla: tecla });
    },
    setKeyInterceptionEnabled: function (tecla, activa) {
      spies.events.interceptions.push({ tecla: tecla, activa: activa });
      registrar('events.setKeyInterceptionEnabled', { tecla: tecla, activa: activa });
    },
  };
  // Pulsar una tecla observada: llama a los listeners registrados para ella.
  spies.events.pulsar = function (tecla) {
    spies.events.listeners.forEach((l) => { if (l.tecla === tecla) l.listener({}); });
  };

  globalThis.auto = {
    waitFor: function () { spies.auto.waitFor += 1; registrar('auto.waitFor'); },
  };

  // `density` va con `width`/`height` porque el codigo del movil la necesita
  // para convertir lo que se escribe en dp (los layouts) a lo que manejan
  // `setPosition` y `setSize` (pixeles). Esta declarada en `test/autojs-api.txt`
  // como `device.density`, asi que el doble no se inventa nada. Por defecto, la
  // de un movil normal de hoy.
  globalThis.device = {
    width: resolucion.width,
    height: resolucion.height,
    density: resolucion.density === undefined ? 3 : resolucion.density,
  };

  globalThis.toast = function (mensaje) {
    spies.toasts.push(mensaje);
    registrar('toast', { mensaje: mensaje });
  };

  globalThis.sleep = function (ms) {
    spies.sleeps.push(ms);
    registrar('sleep', { ms: ms });
  };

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

  // --- FS en memoria -----------------------------------------------------
  //
  // `read` de un fichero inexistente LANZA, como en el movil: es lo que obliga
  // a `store-fs.loadDevice` a preguntar por `exists` (o a capturar) en vez de
  // confiar en un `undefined` silencioso.
  globalThis.files = {
    cwd: function () {
      registrar('files.cwd');
      return cwd;
    },
    exists: function (ruta) {
      spies.files.exists.push(ruta);
      registrar('files.exists', { ruta: ruta });
      return Object.prototype.hasOwnProperty.call(sistemaFicheros, normalizarRuta(ruta, cwd));
    },
    read: function (ruta) {
      spies.files.reads.push(ruta);
      registrar('files.read', { ruta: ruta });
      const clave = normalizarRuta(ruta, cwd);
      if (!Object.prototype.hasOwnProperty.call(sistemaFicheros, clave)) {
        throw new Error(`files.read: no existe '${ruta}'`);
      }
      return sistemaFicheros[clave];
    },
    write: function (ruta, contenido) {
      spies.files.writes.push({ ruta: ruta, contenido: contenido });
      registrar('files.write', { ruta: ruta });
      sistemaFicheros[normalizarRuta(ruta, cwd)] = contenido;
      return true;
    },
    // `files.path(relativa)` resuelve contra el directorio del script. Existe
    // porque `move` NO lo hace con su destino: ver abajo.
    path: function (ruta) {
      registrar('files.path', { ruta: ruta });
      return normalizarRuta(ruta, cwd);
    },
    // ASIMETRIA REAL, no una simplificacion del doble. La doc oficial de
    // AutoJS6 declara `move` asi:
    //
    //     public boolean move(String path, String newPath) {
    //         return PFiles.move(path(path), newPath);
    //     }
    //
    // El ORIGEN pasa por `path()` y el DESTINO no, asi que un destino relativo
    // acaba en `new File("data/targets.json")`, que la JVM resuelve contra la
    // raiz del sistema — donde no se puede escribir, y `renameTo` devuelve
    // false. Comprobado en dispositivo el 2026-09-14: cada conmutacion del
    // panel fallaba al persistir y el modo no sobrevivia a un reinicio.
    move: function (origen, destino) {
      spies.files.moves.push({ origen: origen, destino: destino });
      registrar('files.move', { origen: origen, destino: destino });
      const claveOrigen = normalizarRuta(origen, cwd);
      if (!Object.prototype.hasOwnProperty.call(sistemaFicheros, claveOrigen)) return false;
      if (String(destino).charAt(0) !== '/') return false;
      sistemaFicheros[normalizarRuta(destino, cwd)] = sistemaFicheros[claveOrigen];
      delete sistemaFicheros[claveOrigen];
      return true;
    },
    // `files.ensureDir(ruta)` crea la CARPETA que contiene al fichero `ruta`
    // (declaraciones oficiales: `PFiles.ensureDir(path(path))`). El doble no
    // modela directorios, asi que solo anota que se pidio.
    ensureDir: function (ruta) {
      spies.files.ensureDirs.push(ruta);
      registrar('files.ensureDir', { ruta: ruta });
      return true;
    },
    // `files.listDir(ruta, filtro)` -> nombres de los hijos DIRECTOS (ficheros;
    // el doble no modela subdirectorios). `ruta` se resuelve contra el
    // directorio del script, como `read`. Un directorio ausente da [].
    listDir: function (ruta, filtro) {
      registrar('files.listDir', { ruta: ruta });
      const base = normalizarRuta(ruta, cwd).replace(/\/+$/, '') + '/';
      const nombres = [];
      Object.keys(sistemaFicheros).forEach((clave) => {
        if (clave.indexOf(base) !== 0) return;
        const resto = clave.slice(base.length);
        if (resto === '' || resto.indexOf('/') !== -1) return;
        if (filtro && !filtro(resto)) return;
        nombres.push(resto);
      });
      return nombres.sort();
    },
    remove: function (ruta) {
      spies.files.removes.push(ruta);
      registrar('files.remove', { ruta: ruta });
      const clave = normalizarRuta(ruta, cwd);
      if (!Object.prototype.hasOwnProperty.call(sistemaFicheros, clave)) return false;
      delete sistemaFicheros[clave];
      return true;
    },
  };

  // El contenido crudo del FS, para afirmar sobre el resultado y no solo sobre
  // las llamadas. No es un global de AutoJS6: cuelga de los espias.
  spies.files.contenido = function (ruta) {
    const clave = normalizarRuta(ruta, cwd);
    return Object.prototype.hasOwnProperty.call(sistemaFicheros, clave)
      ? sistemaFicheros[clave]
      : undefined;
  };
  spies.files.rutas = function () { return Object.keys(sistemaFicheros).sort(); };

  // --- dialogos ----------------------------------------------------------
  // Se llaman desde el worker, nunca desde el hilo UI. `rawInput` devuelve
  // `null` cuando el usuario cancela.
  globalThis.dialogs = {
    confirm: function (texto) {
      spies.dialogs.confirm.push(texto);
      registrar('dialogs.confirm', { texto: texto });
      return confirmar(texto);
    },
    rawInput: function (texto, pordefecto) {
      spies.dialogs.rawInput.push({ texto: texto, pordefecto: pordefecto });
      registrar('dialogs.rawInput', { texto: texto });
      return preguntar(texto, pordefecto);
    },
    // Solo la forma bloqueante desde un hilo no-UI: `select(titulo, items)`.
    select: function (titulo, items) {
      spies.dialogs.select.push({ titulo: titulo, items: items });
      registrar('dialogs.select', { titulo: titulo });
      return elegir(titulo, items);
    },
  };

  // --- hilos: INLINE a proposito ------------------------------------------
  globalThis.ui = {
    run: function (fn) {
      spies.uiRun += 1;
      registrar('ui.run');
      return fn();
    },
  };

  globalThis.threads = {
    start: function (fn) {
      const hilo = {
        fn: fn,
        eventos: [],
        terminado: false,
        interrumpido: false,
        isAlive: function () { return !hilo.terminado; },
        join: function () { return hilo; },
        interrupt: function () { hilo.interrumpido = true; return hilo; },
      };
      spies.threads.push(hilo);
      registrar('threads.start');

      // Se ejecuta ya, con el hilo marcado como actual para atribuirle lo que
      // corra dentro. `anterior` deja anidar un `threads.start` sin perder al padre.
      const anterior = hiloActual;
      hiloActual = hilo;
      try {
        fn();
      } finally {
        hiloActual = anterior;
        hilo.terminado = true;
      }
      return hilo;
    },
  };

  // --- floaty: ventanas y permiso de superposicion ------------------------
  // Sin permiso no hay ventana: `floaty.window` lanza, como en el movil. Es lo
  // que obliga a `overlay.start()` a comprobarlo y salir con false, sin reintento.
  function exigirPermiso() {
    if (!permisoFloaty()) {
      throw new Error('floaty: sin permiso de superposicion (overlay)');
    }
  }

  // Temporizadores. No corren: lo que el codigo necesita del entorno es que
  // exista un intervalo PENDIENTE, porque eso es lo que mantiene vivo el script
  // en AutoJS6 (overlay.js, `latido`). El doble registra el alta y la baja para
  // que la suite pueda comprobar el par, que es lo unico comprobable en Node:
  // que el script sobreviva de verdad solo lo dice el dispositivo.
  let siguienteIntervalo = 1;
  globalThis.setInterval = function (fn, ms) {
    const id = siguienteIntervalo;
    siguienteIntervalo += 1;
    // La funcion se guarda porque es el argumento: sin ella, lo unico
    // afirmable de un temporizador es que se creo, y lo que hace cada latido
    // —comprobar si la pantalla ha girado— se quedaria sin test.
    spies.timers.intervalos.push({ id: id, ms: ms, fn: fn });
    registrar('setInterval');
    return id;
  };
  globalThis.clearInterval = function (id) {
    spies.timers.limpiados.push(id);
    registrar('clearInterval');
  };

  globalThis.floaty = {
    hasPermission: function () {
      spies.floaty.hasPermission += 1;
      registrar('floaty.hasPermission');
      return permisoFloaty();
    },
    // Pedirlo no es obtenerlo: el doble lo registra y no cambia el permiso, que
    // es el caso que el contrato «toast + false, sin reintento» tiene que cubrir.
    requestPermission: function () {
      spies.floaty.requestPermission += 1;
      registrar('floaty.requestPermission');
      return undefined;
    },
    window: function (layout) {
      exigirPermiso();
      registrar('floaty.window');
      const ventana = crearVentana('window', layout);
      spies.floaty.windows.push(ventana);
      return ventana;
    },
    rawWindow: function (layout) {
      exigirPermiso();
      registrar('floaty.rawWindow');
      const ventana = crearVentana('rawWindow', layout);
      spies.floaty.rawWindows.push(ventana);
      return ventana;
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
  if (previoLogConfig.presente) console.setGlobalLogConfig = previoLogConfig.valor;
  else delete console.setGlobalLogConfig;
  previoLogConfig = null;
  previos = null;
}

module.exports = {
  install: install,
  uninstall: uninstall,
  crearImagen: crearImagen,
  crearResultado: crearResultado,
};
