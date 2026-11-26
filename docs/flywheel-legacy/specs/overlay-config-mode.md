<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

# Spec: overlay-config-mode — configurar automatizaciones desde el propio juego

**Slug:** overlay-config-mode · **Created:** 2026-09-08 · **Status:** **Job 7 en curso (#34, owner + móvil)** — Jobs 0–6 cerrados el 2026-09-13 (cinco streams #45 #44 #49 #48 #46 e integración #33). El 2026-09-15, primera sesión de dispositivo real: la interfaz arranca, la burbuja vive, el panel conmuta y **los modos persisten tras reiniciar**, y se ha **grabado una automatización desde el juego** con self-test 0.9977. Nueve fallos que solo el dispositivo podía enseñar, todos arreglados con su test de regresión comprobado por mutación (suite 526 → 552): ámbito compartido de módulos, `floaty.hasPermission`, el latido que mantiene vivo el script, los controles de la burbuja, enlazar por vista hija, `files.move` con destino absoluto, la proyección de captura POR HILO, la resolución medida al pulsar ▶, y la copia del frame del grabador. **Lo que falta del Job 7**: dos pasadas de 30 s con el bucle corriendo —elemento en pantalla y fuera— para leer `similarity` y fijar el `threshold` con datos (paso 10 de `docs/DEVICE-SETUP.md`), y solo después el primer tap real con `dryRun` apagado. Aviso operativo: lo grabado vive en `data/targets.json` y `assets/templates/` **dentro de la carpeta del móvil**, así que sustituirla por un ZIP nuevo lo borra — grabar después de actualizar, no antes. Al cerrar el Job 7, `/flywheel-compound` con el log real · **Backlog:** docs/BACKLOG.md

Hoy añadir una automatización exige un ordenador: recortar el PNG, escribir el
target y la task. Este spec añade un **modo de configuración in-game**: una
burbuja flotante desde la que el owner, sin salir del juego, graba una nueva
automatización de pulsación — señala el **disparador** (la imagen que aparece,
p. ej. el panel de un objeto abierto), la **acción** (dónde pulsar) y le pone
nombre — la activa o desactiva desde un panel, y la ejecuta el mismo runner
que `close-loot-bag`. Definición de producto revisada al firmar: `CLAUDE.md` §1.

## R — Requirements

In scope (primer corte):
- **Burbuja** (`floaty.window`) siempre visible sobre el juego: ● Grabar,
  ▶/■ Ejecutar/Parar, toggle `dryRun`, ☰ Panel, texto de estado (automatización
  detectada o pulsada, similarity, taps, misses, motivo de stop).
- **Grabación** con un *picker* a pantalla completa (`floaty.rawWindow` táctil):
  1. arrastrar un rectángulo sobre el disparador; 2. captura con el overlay
  oculto y recorte → PNG; 3. tocar el punto de la acción, o botón «pulsar el
  propio disparador»; 4. pregunta «¿el disparador desaparece tras pulsar?» →
  verify `target-gone` | `none`; 5. nombre → id slug; 6. guardar en modo
  `detect` + self-test (la plantilla hace match sobre el frame capturado) con
  reintento si falla. Cancelable en cualquier paso.
- **Panel «AUTOMATIZACIONES»**: dos filas por automatización (codificadas en el
  repo y grabadas en el móvil), cada una con su conmutador 🟢 ACTIVADO /
  🔴 DESACTIVADO, persistido al instante y superviviente a reinicios:

  ```
  🟢 Detectar bolsa
     [ ACTIVADO ]

  🔴 Abrir bolsa automáticamente
     [ DESACTIVADO ]
  ```

  Fila 1 = detector, fila 2 = acción. Detector apagado apaga todo. Detector
  encendido con acción apagada = **solo detecta**: registra similarity, cuenta
  detecciones y lo muestra en la burbuja, sin pulsar — un `dryRun` por
  automatización para calibrar antes de activar el tap. Encender la acción
  implica encender el detector.
- **Store** `data/targets.json` (grabadas y ajustes hechos en el móvil)
  fusionado en runtime con `src/config/targets.js` (codificadas en el repo);
  cada entrada grabada lleva la `baseResolution` del móvil al grabar.
- **Watcher**: el runner vigila a la vez todas las automatizaciones con
  detector encendido (una máquina por automatización, máximo un tap por
  frame), solo hace match de los detectores encendidos y sin ninguno no
  captura pantalla; acepta un stop externo desde la burbuja (`reason: 'user'`).
- Permiso de overlay: comprobar/pedir; denegado → toast + salida limpia.
- Sync móvil → repo documentado: copiar `data/targets.json` + PNGs y commitear
  (DATA.md); promoción opcional a `targets.js` con `/flywheel-run add-tap-task`.

Out of scope (specs futuros): editar la geometría de una automatización
(borrar y regrabar), secuencias de varios pasos, condiciones distintas de
«disparador visible» (temporizadores, OCR, color), matching invariante a
escala, sync remoto, empaquetado APK, cualquier función que requiera root.

## E — Entities

| Entidad | Campos clave | Relación |
| --- | --- | --- |
| automation | schema en DATA.md (lo completa O.1); campos que este spec añade al target: `mode: 'off'\|'detect'\|'act'`, `name` (fila «Detectar <name>»), `actionName` (default «Pulsar automáticamente»), `tapAt {x,y}\|null` (null = pulsar el punto del match), `baseResolution`, `task {verify, stops?}` embebida | `act` implica detectar: el estado inválido no existe; `fallback` ausente = deshabilitado |
| store | dos capas de la misma forma: repo (`src/config/targets.js` + `src/tasks/*`) ⊕ device (`data/targets.json`) | `effective[id] = Object.assign({}, repo[id], device[id])` para todo id; el origen se deriva (id en repo → 'repo'), no se persiste |
| recording | phase IDLE→PICK_TRIGGER→CAPTURING→PICK_ACTION→ASK_VERIFY→ASK_NAME→SAVING→DONE \| CANCELLED; rect, actionPoint, verify, name, frame | máquina pura `recorder-machine.js`; efectos ejecutados por `overlay.js` + `store-fs.js` + `prompts.js` |
| overlay | bubble (window) + picker (rawWindow pantalla completa) + panel (lista de dos filas por automatización) | único módulo con `floaty`; traduce MotionEvent → eventos puros {DOWN,MOVE,UP,x,y} |
| watcher | automations por `mode`, estado de task-machine por id, dryRun, cancelled, resumen por id | puro, todo inyectado; usa la task-machine existente |

## A — Approach

- **Picker = ventana táctil propia**, no observación de toques: la doc de
  AutoJS6 dice que `events.observeTouch` requiere root (sin root «no hace
  nada»). Mientras se graba, la `rawWindow` a pantalla completa
  (`setSize(-1, -1)`, `setTouchable(true)`) consume los toques; el juego no los
  recibe, así que grabar nunca pulsa nada.
- **Capturar con el overlay oculto**: `setTouchable(false)` + ocultar, esperar
  ≥ 50 ms (la doc: `captureScreen()` devuelve el mismo frame durante ~16 ms),
  `captureScreen()`, `images.clip(img, x, y, w, h)`,
  `images.save(clip, path, 'png', 100)`, reciclar el recorte (el frame no: la
  doc dice que las capturas no requieren recycle).
- **Hilos**: los handlers de vistas `floaty` corren en el hilo UI y toda
  mutación de vistas va en `ui.run`; todo lo bloqueante (`sleep`,
  `captureScreen`, `images.save`, `files.write`, `dialogs.*`) corre en un
  worker (`threads.start`) alimentado por una cola. La grabación es una
  máquina pura `step(state, event) → {state, effects}`; los adaptadores
  ejecutan los efectos — el mismo patrón task-machine + runner, testeable en
  Node con los mocks de globals. La burbuja no se refresca por frame: el
  watcher publica el estado solo en transiciones (TAP, verify, STOP, cambio de
  fase o de modo) y como máximo cada `statusRefreshMs` (settings, default
  1000); `overlay.setStatus(text)` descarta el texto igual al último.
- **Store por capas** (D2, A1): `data/targets.json` vive en el proyecto del
  móvil (`files.cwd()`), los PNGs en `assets/templates/`. Las dos capas tienen
  la misma forma y se fusionan por campo, así que un registro device con id
  del repo es por construcción una capa de ajustes (`{mode}` hoy, `threshold`
  mañana) — sin distinción completo/parcial ni whitelist; grabar un id que ya
  existe en el repo se rechaza en el flujo. El panel escribe
  `device[id] = Object.assign({}, device[id] || {}, {mode})`, con lo que «no
  toca ningún otro campo» sale gratis; el store en memoria es la fuente de
  verdad del run y `store-fs` persiste como efecto, el watcher nunca relee el
  JSON en el bucle. El repo trackea `data/targets.json` (inicialmente `{}`)
  para que tras copiar desde el móvil un `git diff` muestre exactamente lo
  grabado; según DATA.md el write aterriza al commitear — la copia del móvil
  está «staged» hasta entonces.
- **Coordenadas** (D4): se graban en px del dispositivo y la entrada lleva
  `baseResolution` = resolución del móvil al grabar, así el escalado es
  identidad en ese móvil y el estándar en otro. `region` = rectángulo + margen
  `regionMarginPx` (settings, default 24) recortado a pantalla; plantilla =
  rectángulo exacto. `tapAt` entra en `toTap` como un anchor más.
- **Modos** (A1, enmendado por A2): `off` → ni match ni máquina. `detect` y
  `act` corren **la misma máquina completa**; la única diferencia es si el
  gesto se ejecuta. En `detect` el tap se calcula con `toTap` y se **loguea sin
  ejecutarlo** — es el `dryRun` por automatización que promete §R (A2-D1)—; en
  `act` se ejecuta, salvo que el `dryRun` global esté encendido. Contadores,
  `cooldownMs` y stops son idénticos en los dos modos: no hay excepción para
  `detect` (A2-D3), así que una plantilla que no matchea se para sola por
  `maxConsecutiveMisses` y lo dice en la burbuja, que durante la calibración es
  justo lo que quieres ver. Default al grabar `detect` (A1-D2); default de las
  codificadas en el repo `act`. El `dryRun` global sigue siendo el interruptor
  maestro por encima de `act`. Optimización: el coste por frame lo domina
  `screen.match`, y se paga **solo por los detectores vencidos** (A2-D4), no
  por todos los encendidos; el `step` que `detect` añade es un reducer puro
  sobre un estado pequeño. Sin ningún detector encendido —o con todos en
  espera— no hay captura.
- **Watcher**: **el ritmo es por automatización, no global** (A2-D4): cada una
  tiene su propio vencimiento, y una vuelta solo atiende a las vencidas. Si no
  hay ninguna vencida no se captura: el `cooldownMs` de una nunca retrasa el
  `scanIntervalMs` de otra. Una captura por vuelta; por cada automatización
  vencida, en orden: match en su región → step de su máquina. Se ejecuta como
  máximo **un TAP por frame**: el slot lo consumen las de `act` —lo gaste o no
  el `dryRun` global, para que `dryRun` siga siendo una simulación fiel—, la
  primera que lo emite gana y las siguientes no se avanzan ese frame (sin doble
  tap ni deriva de contadores). Una automatización en `detect` **nunca consume
  el slot** (A2-D2): observar no puede cambiar lo que hacen las demás.
  Limitación conocida y aceptada: `detect` te dice **dónde** pulsaría, no si
  ganaría el frame frente a otra en `act`. Stop global cuando todas están DONE,
  por ■ (`'user'`) o por `maxRuntimeMs`.
- **Verify `none`** (D3): la máquina ya lo contempla (plan de close-loot-bag,
  regla 3): tras el tap duerme `cooldownMs` y sigue en SCAN sin frame de
  verify; `misses` intacto; acotado por `maxTaps` + `cooldownMs`.
- Alternativas rechazadas: configurar solo desde el ordenador (funciona, pero
  es justo la fricción que este spec elimina; queda como vía de *promoción*
  con `add-tap-task`); una app en modo `"ui"` (no puede superponerse al juego,
  `floaty` es la única superficie in-game); generar `targets.js` desde el
  móvil (código escrito en dispositivo, frágil); verify por diff de píxeles
  para taps `tapAt` (sensible al ruido, pospuesto); convertir coordenadas a la
  base global 1080x2400 (pierde exactitud); un solo conmutador por
  automatización (pierde el dryRun por automatización); nacer en `act`;
**`detect` como observación pura** (sin `step`, solo similarity y contador):
ahorra un reducer puro cuyo coste es despreciable frente al `match` que igual
se paga, y a cambio deja sin verificar el `tapAt` —el campo más fácil de
grabar mal— hasta que la acción ya está armada; con varias automatizaciones
en marcha, comprobarlo obligaría a poner el `dryRun` **global** y parar las
que funcionan (A2).

## S — Structure

```
main.js                        # composition root: arranca la burbuja; run = watcher sobre el store
src/core/recorder-machine.js   # máquina pura de grabación (fases E)              (puro)
src/core/target-store.js       # merge por capas repo⊕device, slugify, ids únicos, (de)serialización (puro)
src/core/watcher.js            # N máquinas, modos, arbitraje 1 TAP/frame, stop externo (puro, inyectado)
src/core/config-validate.js    # + mode, name, actionName, tapAt, baseResolution
src/autojs/overlay.js          # bubble + picker (floaty); MotionEvent → eventos puros; ui.run; permiso; setStatus
src/autojs/panel.js            # lista floaty con dos filas por automatización y botón conmutador
src/autojs/store-fs.js         # files.read/write de data/targets.json (temporal + renombrado); images.clip/save
src/autojs/prompts.js          # dialogs.confirm / rawInput desde el worker
data/targets.json              # {} en el repo; lo rellena el móvil
docs/DEVICE-SETUP.md           # + permiso overlay, flujo de grabación, panel, sync data/ → repo
test/*.test.js, test/mocks/autojs-globals.js   # + floaty, files, images.clip/save, dialogs, ui, threads
```

Dependencias entre directorios: `CLAUDE.md` §Convenciones.

## O — Operations

1. DATA.md: schema de `data/targets.json` (mismo registro que el repo + los
   campos de E) y regla de sync móvil → repo.
2. Core test-first: `target-store.js` (merge por capas, slugify, ids únicos,
   round-trip JSON), extensiones de `config-validate`.
3. `recorder-machine.js` test-first: camino feliz; cancelar en cada fase;
   normalizar el rectángulo al arrastrar hacia arriba/izquierda; tamaño mínimo;
   self-test fallido → reintento.
4. `watcher.js` test-first: tres automatizaciones (`off`, `detect`, `act`) →
   match solo de dos, tap solo por una, detección contada en la otra; sin
   detectores encendidos no llama a `capture`; contadores independientes;
   stop externo.
5. Mocks (`floaty`, `files`, `images.clip/save`, `dialogs`, `ui.run`,
   `threads.start`) + adaptadores test-first: `overlay.js` traduce eventos y
   oculta el picker **antes** de capturar; `panel.js` conmuta una fila y
   persiste el `mode` sin tocar otros campos; `store-fs.js` escribe JSON y PNG;
   `prompts.js`.
6. `main.js`: burbuja por defecto; run = watcher sobre el store; `dryRun`.
7. Docs + aceptación en dispositivo (owner): grabar una automatización en el
   juego en menos de 60 s; en la siguiente aparición del disparador el log de
   `dryRun` muestra el tap resuelto; activar la acción desde el panel; tap real.

## N — Norms

Las de `CLAUDE.md` §Convenciones y del spec `close-loot-bag` §N; la norma
Rhino del plan de close-loot-bag (`test/rhino-compat.test.js`). Además: toda
operación bloqueante fuera del hilo UI y toda mutación de vistas en `ui.run`;
capturar solo con el overlay oculto.

## S — Safeguards

Heredadas de `close-loot-bag` §S y DATA.md §Conventions (stops siempre
activos, memoria, sin red ni secretos, idempotencia por id, nada se borra sin
confirmación). Propias de este spec:

- **Grabar nunca pulsa**: el picker consume los toques y la grabación no
  ejecuta gestos; toda automatización nace en `detect`.
- `dryRun` por defecto también en modo overlay; la burbuja se muestra en rojo
  cuando hay taps reales posibles (`dryRun` apagado y alguna automatización en
  `act`); ■ para todo (`'user'`) además de los stops por automatización y
  `maxRuntimeMs` global.
- Permiso de overlay denegado → toast + salida limpia, sin reintento.
- Un id ya presente en el repo no se puede grabar; uno ya presente en
  `data/targets.json` pide confirmar.
- Self-test tras capturar: la plantilla debe hacer match ≥ threshold sobre el
  frame capturado; si no, avisar y repetir.
- Rectángulo mínimo 24×24 px y región dentro de pantalla; el recorte nunca
  incluye el overlay.
- `data/targets.json` se escribe completo en cada cambio vía fichero temporal
  + renombrado (`files.move`/`files.rename`, comprobar en la doc): nunca se
  pierde una entrada por un write a medias; solo contiene geometría y nombres.

## Success metric

`bash run-tests.sh` sale con código 0 con la suite incluyendo
`test/recorder-machine.test.js`, `test/target-store.test.js`,
`test/watcher.test.js`, `test/autojs-store-fs.test.js`,
`test/autojs-panel.test.js` y `test/autojs-overlay.test.js` — donde:
`test/autojs-overlay.test.js` conduce una grabación completa sobre los mocks
(DOWN/MOVE/UP del rectángulo, toque del punto de acción, verify sí, nombre) y
comprueba que `images.save` se llamó una vez con el recorte del rectángulo en
`assets/templates/<id>@<W>x<H>.png`, que `files.write` dejó en
`data/targets.json` una entrada `{id, region (rect + margen, recortada), tapAt,
baseResolution, task.verify: 'target-gone', mode: 'detect'}` que pasa
`validate`, y que el picker se ocultó **antes** de `captureScreen`;
`test/target-store.test.js` aplica un registro device `{mode}` sobre un id del
repo conservando el resto de campos; `test/watcher.test.js` cubre O.4;
`test/autojs-panel.test.js` conmuta una fila y comprueba que `files.write` deja
el `mode` nuevo sin tocar los demás campos — y
`for f in main.js src/autojs/*.js src/tasks/*.js; do node --check "$f" || exit 1; done`
sale 0. La aceptación en dispositivo (O.7) no forma parte de la métrica: la
cierra el owner con el móvil.

## Decisiones firmadas (owner, 2026-09-08)

- **D1 Alcance**: grabador + burbuja (run/stop/dryRun/estado) + watcher
  multi-automatización.
- **D2 Persistencia**: `data/targets.json` en el proyecto del móvil, trackeado
  en git, sync manual y promoción opcional a `targets.js` con `add-tap-task`.
- **D3 Verify de las grabadas**: pregunta sí/no al grabar → `target-gone` |
  `none`.
- **D4 Coordenadas**: `baseResolution` por automatización = la del móvil al
  grabar.
- **A1-D1 Granularidad**: dos conmutadores por automatización (detectar /
  actuar), `mode: off | detect | act`.
- **A1-D2 Modo al grabar**: `detect`; el tap se activa desde el panel al ver
  que detecta bien.

- **A2-D1 `detect` es un `dryRun` por automatización**: corre la máquina
  completa y solo suprime el gesto, igual que hace hoy el `dryRun` global en
  `runner.js`. Resuelve la contradicción entre §R («un `dryRun` por
  automatización para calibrar antes de activar el tap»), §A (que lo
  implementaba sin `step`, con lo que no había ningún tap resuelto que enseñar)
  y O.7.3 (que pide verlo antes de activar la acción).
- **A2-D2 Un tap suprimido no consume el slot de tap del frame**: el slot
  existe para que no colisionen dos gestos reales, y uno logueado no es un
  gesto. Si `detect` lo consumiera, observar una automatización podría dejar
  sin pulsar a otra que sí está trabajando.
- **A2-D4 El ritmo es por automatización, no global**: cada una lleva su
  vencimiento (`ahora + ms` del `SLEEP` que emita su máquina) y la vuelta solo
  atiende a las vencidas; el bucle duerme hasta el vencimiento **más próximo**,
  acotado por `idleIntervalMs` para que ■ y `maxRuntimeMs` sigan respondiendo.
  Dormir el **máximo** de lo emitido —la alternativa— deja que la que acaba de
  pulsar (`cooldownMs`) frene a las que solo escanean (`scanIntervalMs`), y con
  A2-D1 eso incluye a una en `detect`: la misma fuga que A2-D2 cierra para el
  slot, por otro canal. Además hace verdad la optimización de §A: el coste por
  frame es proporcional a los detectores **vencidos**, no a los encendidos.
- **A2-D3 Los stops no se exceptúan en `detect`**: mismos contadores, mismos
  `cooldownMs`, mismos stops. La única diferencia entre `detect` y `act` es si
  se ejecuta el gesto; cualquier otra excepción sería un caso especial sobre la
  máquina compartida.

Enmienda A1 (owner, 2026-09-08): panel de automatizaciones y modos —
incorporada al cuerpo; decisiones A1-D1 y A1-D2 arriba. Las alternativas
descartadas están en A.

Enmienda A2 (owner, 2026-09-09): `detect` corre la máquina completa —
incorporada al cuerpo (§A «Modos» y «Watcher»); decisiones A2-D1 a A2-D4
arriba. O.7.3 se cumple ya tal y como está escrito, sin reescribirlo. La
alternativa descartada («`detect` como observación pura») está en A.
