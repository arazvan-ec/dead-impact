# Spec: overlay-config-mode — configurar automatizaciones desde el propio juego

**Slug:** overlay-config-mode · **Created:** 2026-09-08 · **Status:** signed 2026-09-08 (owner; D1–D4 según recomendación) — siguiente: `/flywheel-plan overlay-config-mode`; el work espera a que close-loot-bag Job 5 (#5) esté en `main` (el plan puede escribirse antes contra los contratos de `close-loot-bag.plan.md`) · **Backlog:** docs/BACKLOG.md

Hoy añadir una automatización exige un ordenador: recortar el PNG, escribir el
target y la task. Este spec añade un **modo de configuración in-game**: una
burbuja flotante desde la que el owner, sin salir del juego, graba una nueva
automatización de pulsación — señala el **disparador** (la imagen que aparece,
p. ej. el panel de un objeto abierto), la **acción** (dónde pulsar) y le pone
nombre — y la ejecuta con el mismo runner que `close-loot-bag`.

Revisión de la definición de producto (`CLAUDE.md`, aplicada al firmar el 2026-09-08): «Las
automatizaciones se añaden como target + tarea en el repo **o se graban desde
el móvil con el modo de configuración (overlay), que las persiste en
`data/targets.json`**».

## R — Requirements

In scope (primer corte):
- **Burbuja** (`floaty.window`) siempre visible sobre el juego: ● Grabar,
  ▶/■ Ejecutar/Parar, toggle `dryRun`, texto de estado (automatización activa,
  similarity, taps, misses, motivo de stop).
- **Grabación** con un *picker* a pantalla completa (`floaty.rawWindow` táctil):
  1. arrastrar un rectángulo sobre el disparador; 2. captura con el overlay
  oculto y recorte → PNG; 3. tocar el punto de la acción, o botón «pulsar el
  propio disparador»; 4. pregunta «¿el disparador desaparece tras pulsar?» →
  verify `target-gone` | `none`; 5. nombre → id slug; 6. guardar + self-test
  (la plantilla hace match sobre el frame capturado) con reintento si falla.
  Cancelable en cualquier paso.
- **Store** `data/targets.json` (grabadas en el móvil) fusionado en runtime con
  `src/config/targets.js` (codificadas en el repo); idempotente por id; cada
  entrada grabada lleva su `baseResolution` (la del móvil al grabar), `tapAt`,
  `task.verify`, `enabled`, `createdAt`.
- **Watcher**: el runner vigila a la vez todas las automatizaciones `enabled`
  (una máquina por automatización, máximo un tap por frame) y acepta un stop
  externo desde la burbuja (`reason: 'user'`).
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
| automation | id, name, template, region, threshold, baseResolution {width,height}, tapAt {x,y} \| null, fallback {enabled:false}, cooldownMs, task {verify: 'target-gone'\|'none', stops?}, enabled, createdAt, source: 'repo'\|'device' | schema canónico en DATA.md; `tapAt` null = pulsar el punto del match |
| store | repo (`src/config/targets.js`) ⊕ device (`data/targets.json`) → lista de automations | ids únicos entre ambos; grabar un id ya presente en el repo se rechaza, en device pide confirmar |
| recording | phase IDLE→PICK_TRIGGER→CAPTURING→PICK_ACTION→ASK_VERIFY→ASK_NAME→SAVING→DONE \| CANCELLED; rect, actionPoint, verify, name, frame | máquina pura `recorder-machine.js`; efectos ejecutados por `overlay.js` + `store-fs.js` + `prompts.js` |
| overlay | bubble (window) + picker (rawWindow pantalla completa); visible/oculto, táctil/no | único módulo con `floaty`; traduce MotionEvent → eventos puros {DOWN,MOVE,UP,x,y} |
| watcher | automations enabled, estado de task-machine por id, dryRun, cancelled, resumen por id | puro, todo inyectado; usa la task-machine existente |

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
  Node con los mocks de globals.
- **Store en el móvil**: `data/targets.json` dentro del proyecto
  (`files.cwd()`), PNGs en `assets/templates/`. El repo trackea
  `data/targets.json` (inicialmente `{}`) para que tras copiar desde el móvil
  un `git diff` muestre exactamente lo grabado; según DATA.md el write
  aterriza al commitear — la copia del móvil está «staged» hasta entonces.
- **Coordenadas**: se graban en px del dispositivo y la entrada lleva
  `baseResolution` = resolución del móvil al grabar, así el escalado es
  identidad en ese móvil y el estándar en otro. `region` = rectángulo + margen
  `regionMarginPx` (settings, default 24) recortado a pantalla; plantilla =
  rectángulo exacto.
- **Watcher**: una captura por frame; por cada automatización enabled, en
  orden: match en su región → resolve → step de su máquina; se ejecuta como
  máximo **un TAP por frame** (la primera máquina que lo emite gana; las
  siguientes no se avanzan ese frame: sin doble tap ni deriva de contadores).
  Stop global cuando todas están DONE, por ■ (`'user'`) o por `maxRuntimeMs`.
- **Verify `none`**: tras el tap → COOLDOWN → siguiente frame vuelve a SCAN sin
  tocar `misses`; queda acotado por `maxTaps` + `cooldownMs`.
- Alternativas rechazadas: configurar solo desde el ordenador (funciona, pero
  es justo la fricción que este spec elimina; queda como vía de *promoción*
  con `add-tap-task`); grabar toques reales con `events.observeTouch` (root);
  una app en modo `"ui"` (no puede superponerse al juego, `floaty` es la única
  superficie in-game); verify por diff de píxeles para taps `tapAt` (sensible
  al ruido, pospuesto).

## S — Structure

```
main.js                        # composition root: arranca la burbuja; run = watcher sobre el store
src/core/recorder-machine.js   # máquina pura de grabación (fases E)              (puro)
src/core/target-store.js       # merge repo⊕device, slugify, ids únicos, (de)serialización (puro)
src/core/watcher.js            # N máquinas, arbitraje 1 TAP/frame, stop externo   (puro, inyectado)
src/core/config-validate.js    # + tapAt, baseResolution, enabled, task.verify
src/core/task-machine.js       # + verify 'none'
src/autojs/overlay.js          # bubble + picker (floaty); MotionEvent → eventos puros; ui.run; permiso
src/autojs/store-fs.js         # files.read/write de data/targets.json; images.clip/save
src/autojs/prompts.js          # dialogs.confirm / rawInput desde el worker
data/targets.json              # {} en el repo; lo rellena el móvil
docs/DEVICE-SETUP.md           # + permiso overlay, flujo de grabación, sync data/ → repo
test/*.test.js, test/mocks/autojs-globals.js   # + floaty, files, images.clip/save, dialogs, ui, threads
```

Dependencias: core puro sin globals; `overlay.js`, `store-fs.js` y `prompts.js`
solo tocan globals; `main.js` sigue siendo el único con requires cruzados.

## O — Operations

1. DATA.md: schema de `data/targets.json` y regla de sync móvil → repo;
   CLAUDE.md: frase de producto de arriba.
2. Core test-first: `target-store.js` (merge, slugify, ids únicos, round-trip
   JSON), extensiones de `config-validate`, verify `none` en `task-machine`.
3. `recorder-machine.js` test-first: camino feliz; cancelar en cada fase;
   normalizar el rectángulo al arrastrar hacia arriba/izquierda; tamaño mínimo;
   self-test fallido → reintento.
4. `watcher.js` test-first: dos automatizaciones, un tap por frame, contadores
   independientes, stop externo, `enabled: false` ignorada.
5. Mocks (`floaty`, `files`, `images.clip/save`, `dialogs`, `ui.run`,
   `threads.start`) + adaptadores test-first: `overlay.js` traduce eventos y
   oculta el picker **antes** de capturar; `store-fs.js` escribe JSON y PNG;
   `prompts.js`.
6. `main.js`: burbuja por defecto; run = watcher sobre el store; `dryRun`.
7. Docs + aceptación en dispositivo (owner): grabar una automatización en el
   juego en menos de 60 s; en la siguiente aparición del disparador el log de
   `dryRun` muestra el tap resuelto; después, tap real.

## N — Norms

- Las del spec `close-loot-bag`: core puro, requires cruzados solo en
  `main.js`, sintaxis compatible con Rhino, código terso, DATA.md canónico.
- Toda operación bloqueante fuera del hilo UI; toda mutación de vistas dentro
  de `ui.run`.
- Capturar solo con el overlay oculto.
- Cada tarea del plan = un commit atómico con su check en verde.

## S — Safeguards

- **Grabar nunca pulsa**: el picker consume los toques y la grabación no
  ejecuta gestos.
- `dryRun` por defecto también en modo overlay; pasar a real es un toggle
  explícito y visible; ■ para todo (`'user'`); los stops de settings siguen
  activos por automatización más `maxRuntimeMs` global.
- Permiso de overlay denegado → toast + salida limpia, sin reintento.
- Nada se sobrescribe ni se borra sin confirmación: id ya en `targets.js` →
  rechazado; ya en `data/targets.json` → confirmar; PNGs nunca se borran
  (DATA.md).
- Self-test tras capturar: la plantilla debe hacer match ≥ threshold sobre el
  frame capturado; si no, avisar y repetir (no se guardan disparadores inútiles).
- Rectángulo mínimo 24×24 px y región dentro de pantalla; el recorte nunca
  incluye el overlay.
- Memoria: reciclar recortes y plantillas; jamás frames de `captureScreen()`.
- Sin red ni secretos: `data/targets.json` solo contiene geometría y nombres.
- Idempotencia por id (DATA.md); nombres → slug kebab-case ASCII único.

## Success metric

`bash run-tests.sh` sale con código 0 con la suite incluyendo
`test/recorder-machine.test.js`, `test/target-store.test.js`,
`test/watcher.test.js`, `test/autojs-store-fs.test.js` y
`test/autojs-overlay.test.js` — donde este último conduce una grabación
completa sobre los mocks (DOWN/MOVE/UP del rectángulo, toque del punto de
acción, verify sí, nombre) y comprueba que `images.save` se llamó una vez con
el recorte del rectángulo en `assets/templates/<id>@<W>x<H>.png`, que
`files.write` dejó en `data/targets.json` una entrada
`{id, region (rect + margen, recortada), tapAt, baseResolution, task.verify: 'target-gone', enabled: true}`
que pasa `validate`, y que el picker se ocultó **antes** de `captureScreen` —
y `for f in main.js src/autojs/*.js src/tasks/*.js; do node --check "$f" || exit 1; done`
sale 0. Reutiliza el comando ya permitido en `.claude/settings.json` (P21):
no hace falta regla nueva. La aceptación en dispositivo (O.7) no forma parte
de la métrica: la cierra el owner con el móvil.

## Decisiones firmadas (owner, 2026-09-08)

- **D1 Alcance**: grabador + burbuja (run/stop/dryRun/estado) + watcher
  multi-automatización. Descartada: solo grabador con una automatización
  elegida al arrancar.
- **D2 Persistencia**: `data/targets.json` en el proyecto del móvil, trackeado
  en git, sync manual y promoción opcional a `targets.js` con `add-tap-task`.
  Descartada: generar `targets.js` desde el móvil.
- **D3 Verify de las grabadas**: pregunta sí/no al grabar → `target-gone` |
  `none`. Pospuesta: diff de píxeles automático.
- **D4 Coordenadas**: `baseResolution` por automatización = la del móvil al
  grabar. Descartada: convertir a la base global 1080x2400.
- **Secuencia**: el plan puede escribirse ya contra los contratos de
  `close-loot-bag.plan.md`; el work arranca cuando close-loot-bag Job 5 (#5)
  esté en `main`, y su primera tarea reconcilia el plan con cualquier contrato
  que la integración haya cambiado.
