<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

# Plan: overlay-config-mode — implementación en streams paralelos

Spec: `overlay-config-mode.md` (firmado 2026-09-08 con D1–D4 y A1, enmendado
2026-09-09 con A2; issue #13).
**Aprobar el plan = mergear su PR.** Hecho el 2026-09-09 en #35, que dejó el
`Status:` del spec —única fuente del estado vivo— en `in work`: el estado cambia
con el hecho que lo provoca, no en una tarea posterior.

Punto de partida comprobado (`main` tras el merge de #38): suite en verde con
**174 tests** vía `bash run-tests.sh` (Node v22.22.2, cero dependencias);
`src/core/` con `scaling`, `humanize`, `target-resolver`, `task-machine`,
`config-validate`; `src/autojs/` con `env`, `screen`, `tapper`; `src/runner.js`;
un target (`close-loot-bag`) sin calibrar y su task; `test/mocks/autojs-globals.js`
cubre `images.{requestScreenCapture,captureScreen,read,matchTemplate,clip}`,
`press`, `auto`, `device`, `toast`, `sleep` y `java`.

## Cómo se divide (y por qué)

La misma regla de requires de `CLAUDE.md` §Convenciones que partió
close-loot-bag: `src/core/*` requiere solo hermanos, `src/autojs/*` solo toca
globals, y todo lo demás llega inyectado. El reparto sigue las operaciones O.1–O.7
del spec, con los ficheros disjuntos por job.

```
                     Job 1 · Stream A  store por capas + validación        ─┐
                     Job 2 · Stream B  recorder-machine (grabación pura)    │
                     Job 3 · Stream C  watcher + tap grabado                ├─► Job 6 integración ──► Job 7 dispositivo
Job 0 cimientos ──►  Job 4 · Stream D  overlay + picker (floaty)            │   main + e2e + docs      (owner + móvil)
(DATA.md, settings,  Job 5 · Stream E  panel + store-fs + prompts          ─┘
 data/, mocks,
 fixtures)
```

**El Job 0 sale en dos PRs, y casi nadie espera al segundo.** Los Jobs 1–3 son
`src/core/` puro: no tocan un global y sus tests inyectan settings falsos. Lo
único que necesitan de los cimientos son las **fixtures** (0.5), que son ~40
líneas. Los mocks de `floaty`/`files`/`dialogs` (0.4) solo los consumen los dos
streams de adaptadores.

- **PR 0-a** = 0.3 + 0.5 (settings, `data/`, fixtures). Minutos.
  Desbloquea los Jobs 1, 2 y 3.
- **PR 0-b** = 0.2 + 0.4a + 0.4b (DATA.md y los mocks). Desbloquea los Jobs 4 y 5.

Hacer esperar a los cinco al Job 0 entero paraba tres sesiones un ciclo, y el
Job 0 del ciclo anterior —la mitad de grande que este— necesitó cuatro PRs antes
de abrir el abanico.

Regla de oro por sesión: tocar solo los ficheros de la columna «Ficheros» de su
job; un contrato que no encaja **no se cambia**, se anota en el PR y se resuelve
en el Job 6. Lo demás —commit atómico por tarea con su check en verde, push tras
cada uno, suite verde antes de cada push, PR con `Closes #N` y comentarios de
estado en el issue— lo fija `CLAUDE.md` §Prompts de job y no se repite aquí: la
copia anterior ya se dejaba dos de los cinco. Los Jobs 1–3 parten de
`main` con el **PR 0-a** mergeado; los Jobs 4 y 5, con el **0-b**; el Job 6, con
los cinco streams mergeados.

**Dos ficheros de test no son de nadie y están aguas abajo de dos streams**:
`test/runner.test.js` usa desde su línea 329 los módulos reales (`effective`,
`scaleRect`, `toTap`, `task-machine`, la config y la task reales) y
`test/config.test.js` llama a `effective` sobre la config del repo. El Job 1
cambia `effective` y `validate`; el Job 3, `task-machine` y `toTap`. Si uno de
los dos los pone en rojo, la adaptación **mínima** para volver al verde está
permitida —el gate de cada job es la suite entera— y es **nota de contrato
obligatoria en el PR**; cambiar su intención, no.

Los streams B, D y E no esperan a que exista el código de los otros: reciben sus
colaboradores **inyectados** y los doblan en sus tests contra los contratos de
abajo. Esa es la razón de que los contratos sean fijos.

## Contratos entre streams (fijos — cambiarlos exige editar este plan)

### Store: dos capas de la misma forma

```
data/targets.json  = { "<id>": <registro> }        # capa device (el móvil)
src/config/targets.js = { "<id>": <registro> }     # capa repo (git)
effective[id] = Object.assign({}, repo[id], device[id])   # para TODO id de la unión
```

Los **campos** que este spec añade al registro viven en `DATA.md` §Schema, que
es el canónico del schema persistido: la tarea 0.2 movió el bloque allí y dejó
aquí este puntero. Lo que sigue en esta sección no es el schema sino las tres
**reglas** que este plan fija sobre él —política, no forma—, y que hoy no se
cumplen:

- **`fallback` es un campo de la capa repo.** Obligatorio en
  `src/config/targets.js`, como hoy, y **prohibido** en `data/targets.json`
  —lo descarta `merge` por construcción, y el composition root avisa de quien lo
  declare: `validate` decide la capa por el ID, así que un registro device con
  el id de un target del repo contaba como repo y su `fallback` pasaba entero
  (revisión de seguridad del Job 6)—;
  ausente = deshabilitado, y `effective` deja
  `cfg.fallback.enabled = (target.fallback && target.fallback.enabled) === true`
  — un booleano de verdad, nunca `undefined`.

  Esto es más fuerte que «hacerlo opcional», y hace falta. La salvaguarda de
  close-loot-bag dice que `enabled` solo puede venir del target
  (`config-validate.js:170-189`), y su propio comentario nombra este spec:
  *«…o grabada en el movil (`overlay-config-mode`) podria encender el fallback
  sin tocar `targets.js` ni pasar por la calibracion»*. Pero `merge` funde
  `data/targets.json` **dentro** de la capa target antes de que `effective`
  exista: para el bucle de comprobación, un registro device ya *es* el target, y
  la salvaguarda quedaría sostenida por convención. Prohibirlo en la capa device
  la devuelve a «por construcción», y de paso evita el aflojamiento contrario —
  que un `falback:` mal escrito en `targets.js` pase en silencio como
  «deshabilitado» y deje sin fallback a una automatización ya calibrada.

  Lo comprueba `validate` con el registro repo como tercer argumento (abajo), y
  le da por fin un consumidor a `sourceOf`.
- **`region` se valida contra la `baseResolution` efectiva del target**
  (`baseResolutionDe(settings, target)`, abajo), no contra la de `settings` a
  secas. Con D4 cada automatización trae la suya; validar todas contra 1080x2400
  rechazaría una grabación legítima en un móvil de otra altura.
- **`threshold`** sigue siendo obligatorio por target; el grabador escribe
  `settings.defaultThreshold`.

### `src/core/target-store.js` (puro, requiere solo hermanos)

```js
merge(repoTargets, deviceTargets) → targets     // Object.assign por id sobre la unión
sourceOf(id, repoTargets) → 'repo' | 'device'   // derivado, nunca persistido
slugify(texto) → id      // la forma del id la fija `add-tap-task.md` §Rules regla 1
                         // (kebab-case, 3–32, ^[a-z0-9]([a-z0-9-]*[a-z0-9])?$):
                         // mismo espacio de ids y misma vía de promoción device→repo
uniqueId(base, tomados) → id                    // base, base-2, base-3…
resolveId(texto, repoTargets, deviceTargets)
  → {id, status: 'free' | 'device-exists' | 'repo-conflict'}
  // 'repo-conflict' ⇒ el flujo lo RECHAZA (§S del spec); 'device-exists' ⇒ pide confirmar
  //  y, si no se confirma, el flujo reintenta con uniqueId sobre la unión
toggleMode(actual, fila) → modo                 // fila: 'detector' | 'action'
  // detector: off→detect ; detect|act→off        (apagar el detector apaga la acción)
  // action:   act→detect ; off|detect→act        (encender la acción enciende el detector)
```

`toggleMode` es la única dueña de la transición de modos, y **la aplica quien
tiene el store** (`overlay.js`), no el panel: `src/autojs/` no puede requerir
`src/core/` (`CLAUDE.md` §Convenciones: solo `main.js` requiere entre
directorios). Los estados inválidos (acción encendida con detector apagado) no
existen por construcción, no por validación posterior.

Aquí no hay `parse` ni `serialize`: el texto JSON lo toca solo `store-fs.js`,
que es quien lee y escribe el fichero. Partirlo entre los dos módulos obligaría
al Job 5 a reimplementarlo, porque no puede requerir este.

### `src/core/config-validate.js` (extensiones)

```js
validate(settings, targets, repoTargets?) → {ok, errors, byId}   // añade, por target:
  //   mode ∈ {'off','detect','act'} si está presente
  //   tapAt: null, o {x, y} numéricos dentro de la baseResolution efectiva del target
  //   baseResolution: {width, height} > 0 si está presente
  //   region: contra la baseResolution EFECTIVA del target — baseResolutionDe(settings, target)
  //   fallback: si el id está en repoTargets → obligatorio, validado como hoy;
  //             si no → PROHIBIDO (error). `repoTargets` ausente ⇒ todo es repo (comportamiento de hoy).
  //   `byId` agrupa los errores por id: `errors` sigue siendo la lista plana que main.js ya imprime,
  //   y `byId` es lo que permite poner en cuarentena una entrada en vez de no arrancar (F3).
effective(settings, target, task) → cfg   // añade a cfg:
  //   cfg.mode = target.mode === undefined ? 'act' : target.mode
  //   cfg.actionName = … ⊕ settings.defaultActionName
  //   cfg.fallback.enabled = (target.fallback && target.fallback.enabled) === true
  //   cfg.baseResolution ya se mezcla hoy (clave anidada): la del target gana
baseResolutionDe(settings, target) → {width, height}   // helper compartido, no exportado fuera del módulo
  //   `validate` y `effective` tienen que resolverla IGUAL. Dos copias de «cómo se combinan las capas»
  //   es la misma clase de defecto que la review de integración de close-loot-bag ya pagó una vez.
```

No se validan `name` ni `actionName`: un nombre vacío se ve feo, no rompe
ninguna invariante de ejecución, y el resto de `validate` solo comprueba lo que
hace fallar el run (rango del threshold, sufijo de la plantilla, límites de la
region).

### `src/core/recorder-machine.js` (puro; el mismo patrón que `task-machine`)

```js
init(settings) → state                 // los settings viajan en el state (Job 6, nota B1)
  // {settings, phase:'IDLE', rect:null, origin:null, actionPoint:null, verify:null, frame:null, entry:null}
  //   `name` no vive en el state: se fija y se consume en el mismo step (regla 5), nunca cruza un evento.
  // phase: IDLE → PICK_TRIGGER → CAPTURING → PICK_ACTION → ASK_VERIFY → ASK_NAME → SAVING → DONE | CANCELLED
step(state, event) → {state, effects}    // NO muta state (los tests lo congelan)
// events:
//   {type:'START'}                          IDLE → PICK_TRIGGER
//   {type:'DOWN'|'MOVE'|'UP', x, y}         PICK_TRIGGER: DOWN fija origen, MOVE arrastra,
//                                           UP normaliza (arrastre hacia arriba/izquierda incluido)
//   {type:'CAPTURED', frame:{width,height}} CAPTURING → PICK_ACTION
//   {type:'ACTION', point:{x,y}|null}       PICK_ACTION → ASK_VERIFY  (null = pulsar el propio disparador)
//   {type:'VERIFY', gone:boolean}           ASK_VERIFY → ASK_NAME     (D3: true→'target-gone', false→'none')
//   {type:'NAME', text, id}                 ASK_NAME → SAVING         (el `id` lo resuelve el adaptador
//                                           con target-store.resolveId: la máquina no conoce el store)
//   {type:'NAME_REJECTED', reason}          ASK_NAME → ASK_NAME con TOAST (id del repo, o device sin confirmar)
//   {type:'SELFTEST', ok, similarity}       SAVING → DONE | PICK_TRIGGER con TOAST (reintento)
//   {type:'CANCEL'}                         cualquier fase → CANCELLED
// effects (los ejecuta overlay.js, nunca la máquina):
//   {type:'HIDE_OVERLAY'} {type:'CAPTURE'} {type:'SHOW_OVERLAY'}   // mostrar/ocultar son IDEMPOTENTES
//   {type:'ASK_VERIFY'} {type:'ASK_NAME'} {type:'TOAST', text}
//   {type:'SELFTEST', entry, rect}    // rect = el rectángulo EXACTO: la entry solo lleva la region con margen
//   {type:'SAVE', entry, rect}        // solo tras un self-test en verde
```

Reglas de la máquina, en orden de evaluación dentro de `step`:

1. `CANCEL` en cualquier fase → `CANCELLED` con `[{type:'SHOW_OVERLAY'}]`. `DONE`
   y `CANCELLED` absorben eventos sin efectos.
2. `UP` normaliza el rectángulo a `[x, y, w, h]` con `w, h > 0` sea cual sea el
   sentido del arrastre. Si `w < minRectPx` o `h < minRectPx` (settings, 24):
   se queda en `PICK_TRIGGER` con `TOAST` y sin capturar — un toque suelto no
   arranca una grabación.
3. Rectángulo válido → `CAPTURING` con efectos **en este orden**:
   `[{HIDE_OVERLAY}, {CAPTURE}]`. El orden es la salvaguarda «el recorte nunca
   incluye el overlay» y es lo que comprueba el test de `overlay.js`.
4. `CAPTURED` guarda `frame` (de ahí sale `baseResolution` = `{frame.width, frame.height}`),
   recorta el rectángulo a los límites del frame y emite `[{SHOW_OVERLAY}]` —
   `PICK_ACTION` necesita el picker visible para consumir el toque, y así cada
   `HIDE_OVERLAY` tiene su `SHOW_OVERLAY`.
5. `NAME` construye la entrada y emite `[{SELFTEST, entry, rect}]` — **nada se
   persiste todavía**:

   ```js
   entry = { template: 'assets/templates/<id>@<W>x<H>.png',   // W×H = baseResolution
             region: clip(expand(rect, regionMarginPx), frame),  // rect + margen, recortado a pantalla
             threshold: settings.defaultThreshold,
             mode: 'detect',                                   // A1-D2: nace en detect, SIEMPRE
             name: text,
             tapAt: state.actionPoint,                         // null = el punto del match
             baseResolution: {width, height},
             task: { targetId: id, verify: state.verify } }
   ```
   La **plantilla** es el rectángulo exacto; la **region** es el rectángulo con
   margen. No se confunden: la primera es lo que se busca, la segunda dónde —
   por eso el efecto lleva las dos cosas (`entry` y `rect`).

   Dos campos que **no** se persisten: `actionName`, porque ningún flujo de este
   corte permite editarlo y `effective` ya le pone `settings.defaultActionName`
   (sigue siendo un override válido si algún día se edita); y `stops: {}`, que
   `effective` trata igual si falta. En cambio `task.targetId` **sí** va, porque
   `effective` lanza si no coincide con el id del target
   (`config-validate.js:190-194`) y sin él la task embebida no sería la misma
   forma que un `src/tasks/<id>.js`.
6. `SELFTEST {ok:true}` → emite `[{SAVE, entry, rect}]` y pasa a `DONE`.
   `{ok:false}` → vuelve a `PICK_TRIGGER` con `TOAST`, y ahora la frase «no
   conserva nada del intento» **es cierta**: no se ha escrito nada. Guardar
   antes del self-test dejaba en disco una grabación que la puerta acababa de
   rechazar, con un PNG y una entrada que «nada se borra sin confirmación»
   convertía en basura permanente — y el reintento con el mismo nombre chocaba
   consigo mismo. Si el self-test necesita el PNG en disco para `images.read`,
   `SELFTEST` lo escribe en ruta temporal y `SAVE` lo mueve, la misma disciplina
   de temporal + move que E2 exige para el JSON.

### `src/core/watcher.js` (puro, todo inyectado; sustituye al runner en modo overlay)

```js
createWatcher({machine, toTap, automations, deviceRes, settings, screen, tapper,
               clock:{now}, sleep, log, rng, isCancelled, publish})
  → { run() → {byId: {<id>: {taps, misses, detections, stop}}, stop:{reason}, elapsedMs} }
// automations: [{id, cfg, regionDev}] — main.js resuelve effective + scaleRect UNA vez por id.
// `deviceRes` es único para todo el run: va en la raíz, no repetido en cada elemento.
```

Reglas del bucle, en este orden:

1. `isCancelled()` → STOP global `'user'` (■ de la burbuja).
2. `now - startedAt >= settings.stops.maxRuntimeMs` → STOP global `'maxRuntimeMs'`.
3. Dos reglas independientes y **totales**, para que el caso mixto (unas en
   `off`, el resto ya `DONE`) no se quede sin definir:
   - **3a** — si hay al menos una con `cfg.mode !== 'off'` y **todas ellas**
     están en `DONE` → STOP global `'all-done'`. (Esto es también lo que
     significa que el `STOP` de una máquina apague esa automatización y no el
     bucle: no hace falta una regla aparte.)
   - **3b** — si `habilitadas` (las de `cfg.mode !== 'off'` cuya máquina no esté
     en `DONE`) está vacía → `sleep(settings.idleIntervalMs)` y siguiente
     vuelta, **sin llamar a `screen.capture()`** (optimización A1 del spec).
   - **3c** — `vencidas` = las `habilitadas` con `now >= nextDueAt[id]`. Si
     `vencidas` está vacía pero `habilitadas` no, se duerme hasta el vencimiento
     **más próximo** —`min(nextDueAt) - now`, acotado a `[0, idleIntervalMs]`— y
     siguiente vuelta, **también sin capturar** (A2-D4). Es el caso que hoy no
     existe y que paga la captura entera mientras todas están en `cooldownMs`.
4. UNA `screen.capture()` por vuelta para las `vencidas`. Sin frame → `TICK` a
   cada vencida, en los dos modos (A2-D1: `detect` corre la misma máquina).
5. Por cada **vencida**, en el orden del array y **sin ramificar por modo**
   (A2-D1): `screen.match(frame, descriptor, regionDev)` y luego
   `step(state, {type:'FRAME', match, diff}, now)`, como el runner. `diff` solo
   se calcula (y `prev[id]` solo se retiene) si `cfg.fallback.enabled`. Si el
   match alcanza el umbral: `detections++` y `publish`, en los dos modos. El
   predicado de hit lo exporta `task-machine` y se llama desde aquí: duplicar
   `similarity >= cfg.threshold` en el bucle pondría una segunda copia de una
   política que `task-machine.js:28-30` declara suya.
6. **Un TAP por frame.** El slot lo consumen **solo las de `act`**, y lo consumen
   esté o no puesto el `dryRun` global: así el `dryRun` sigue siendo una
   simulación fiel de lo que pasaría sin él. Una en `detect` emite su TAP, lo
   registra, **avanza su state** y **no consume el slot** (A2-D2): observar no
   puede dejar sin pulsar a otra que sí está trabajando. Para la segunda de
   `act` que emita `TAP` en el mismo frame, la salida de `step` se **descarta
   entera** (no se aplica el `state`): `step` es puro, así que descartar es
   exacto y no deja contadores a medias ni dobles taps.
7. **La puerta del gesto tiene dos llaves**: `tapper.tap` se llama solo si
   `cfg.mode === 'act'` **y** `settings.dryRun` está apagado. Cualquiera de las
   dos suprime el gesto y registra igualmente el tap resuelto, con el motivo de
   la supresión: la primera llave es el `dryRun` por automatización (A2-D1), la
   segunda el interruptor maestro, igual que en `runner.js:107-113`. Es una
   salvaguarda del spec y el watcher es ahora el único sitio que la aplica en
   producción — tenerla escrita aquí es lo que impide que se pierda al pasar de
   un bucle a N.
8. **`SLEEP` es un vencimiento, no una espera** (A2-D4). Un `SLEEP {ms}` de la
   máquina `i` no duerme el bucle: fija `nextDueAt[i] = now + ms`. Al final de
   la vuelta el bucle duerme **una sola vez**, hasta el vencimiento más próximo
   (`min(nextDueAt) - now`, acotado a `[0, idleIntervalMs]`).

   La alternativa —dormir el **máximo** de los ms emitidos— deja que la que
   acaba de pulsar (`cooldownMs` 800) frene a las que solo escanean
   (`scanIntervalMs` 400), que pierden una vuelta cada vez. Con A2-D1 eso
   incluye a una en `detect`, que solo observa: es la misma fuga que A2-D2
   cierra para el slot de tap, escapándose por el canal del ritmo. La cota por
   `idleIntervalMs` es lo que mantiene ■ (`isCancelled`) y `maxRuntimeMs`
   respondiendo aunque un `cooldownMs` sea largo: se despierta, no hay nada
   vencido y vuelve a dormir por 3c.
9. `publish(estado)`: las transiciones (TAP, verify, STOP, cambio de fase o de
   modo) publican **siempre**; `settings.statusRefreshMs` solo limita el refresco
   que no es transición (la similarity, que cambia cada frame). Al revés se
   tragaría un TAP que cayera dentro de la ventana. La marca de tiempo sale de
   `clock.now()`: el throttle es puro y testeable.

El descriptor `{template: cfg.template}` se construye **una vez por id**, no por
frame, y con error inmediato si falta la plantilla: es la nota 4 de
`close-loot-bag.plan.md` §Notas de contrato resueltas, que se pagó con «el único
acoplamiento que solo habría fallado en el móvil». La regla 5 lo escribe en línea
por brevedad; el bucle no debe hacerlo ahí.

Las entradas de log del watcher son los mismos objetos con `kind`
(`'match'|'tap'|'verify'|'stop'|'heartbeat'`) que despacha `formatear()` en
`main.js:32-52` — contrato fijado en la nota 5 de `close-loot-bag.plan.md`.
Inventar entradas nuevas dejaría el log del Job 7, que es con lo que el owner
calibra, cayendo al `JSON.stringify` del default.

### Tap grabado: separar los dos ejes que hoy codifica `source`

Un `tapAt` **no** puede ser un tercer valor de `source`, y esto es el hallazgo
que más código habría costado descubrir tarde. Hoy `source` decide dos cosas a
la vez, y con dos valores correlacionan perfectamente:

| `source` | espacio del ancla | evidencia para el verify |
| --- | --- | --- |
| `'template'` | px nativos del match | vimos el objetivo → «¿desapareció?» |
| `'fallback'` | `baseResolution` | tap a ciegas → diff contra el suelo de ruido |

`tapAt` rompe la correlación: su ancla está en `baseResolution` **como el
fallback**, pero es un tap con evidencia **como el template**. Con un tercer
literal, `verificar()` (`task-machine.js:65-67`) cae a la rama de fallback,
que pide `state.noise`; el watcher solo alimenta `diff` cuando
`cfg.fallback.enabled`, y una automatización grabada no tiene `fallback`. El
resultado, comprobado leyendo el código: `baseline === null` en **todos** los
verify, `{ok:false, reason:'no-baseline'}`, `misses++` por cada tap y parada
por `maxConsecutiveMisses`. Toda automatización grabada con verify
`target-gone` habría muerto así, y ningún test existente lo vería porque
ninguno tiene `tapAt`.

El arreglo no añade un caso especial: separa los dos ejes.

```js
// task-machine.js, regla 3 — el ancla lleva SU espacio y el tap lleva SU criterio de verify:
//   hit  → {type:'TAP', source:'template', anchor: cfg.tapAt
//             ? {x: cfg.tapAt.x, y: cfg.tapAt.y, space: 'base'}      // punto grabado
//             : {x: match.point.x, y: match.point.y, space: 'device'}}  // punto del match
//          …y pendingVerify = 'gone'   (hubo hit: el criterio es que el objetivo desaparezca)
//   fallbackNow → {type:'TAP', source:'fallback', anchor: {x: cfg.fallback.x, y: cfg.fallback.y, space:'base'}}
//          …y pendingVerify = 'diff'   (tap a ciegas: el criterio es el diff contra el ruido)
// verificar(): conmuta sobre state.pendingVerify ('gone' | 'diff'), no sobre pendingSource.
//   Un pendingVerify desconocido LANZA, igual que hoy hace anclaEnPantalla con un source desconocido:
//   el default en 'gone' sería fail-open para el tap a ciegas (comentario de task-machine.js:56-64).
// target-resolver.js, toTap: escala por anchor.space, no por source.
//   'device' → passthrough ; 'base' → scalePoint(anchor, baseRes, deviceRes)
// `source` sobrevive SOLO para el log (main.js:41 lo imprime): deja de decidir nada.
```

Con esto `tapAt` no es un caso especial de nada: es un ancla `space:'base'` en
un tap con `pendingVerify:'gone'`. Y un cuarto origen futuro no toca ni
`anclaEnPantalla` ni `verificar`.

`main.js` deja de pasar `settings.baseResolution` como `baseRes`: pasa
`cfg.baseResolution`. Para los targets del repo el valor es idéntico (lo hereda
del merge de claves anidadas), así que close-loot-bag no cambia de
comportamiento.

### Adaptadores AutoJS6 (`src/autojs/`, los únicos con globals)

```js
// store-fs.js  — ÚNICO dueño del texto JSON: parsea, serializa y persiste
createStoreFs({log}) → {
  loadDevice(ruta) → targets,        // no existe → {}; JSON inválido o no-objeto → {} + log (NUNCA lanza:
                                     //   un fichero que escribió el propio móvil no puede impedir arrancar)
  saveDevice(ruta, targets),         // COMPLETO, a fichero temporal + files.move: nunca un write a medias.
                                     //   Formato: JSON.stringify(…, null, 2) + '\n' — el diff en git es
                                     //   lo que hace legible el sync móvil → repo (D2)
  saveTemplate(frame, rect, ruta) }  // images.clip → images.save(…, 'png', 100) → recycle SOLO del recorte
// prompts.js  — objeto plano, sin factory (la norma que ya fija `tapper.js`: no hay nada que recordar).
//               Se llaman desde el worker, nunca desde el hilo UI
module.exports = { confirm(texto) → boolean, ask(texto, porDefecto) → string|null }
// panel.js  — toca `ui` directamente, como screen/env/tapper: inyectarlo no daría testabilidad
createPanel({onModeChange}) → { show(filas), hide() }
  // filas: [{id, name, actionName, mode}] → dos filas por automatización con su conmutador
  // conmutar emite onModeChange(id, fila) CRUDO — 'detector' | 'action'. El panel no calcula el modo
  // nuevo ni persiste: aplicar `toggleMode` y guardar es de `overlay.js`, que tiene el store
// overlay.js  — bubble (floaty.window) + picker (floaty.rawWindow a pantalla completa)
createOverlay({recorder, store, storeFs, prompts, screen, panel, settings, log, repoTargets})
  // `repoTargets` lo inyecta main.js: `resolveId`, `merge` y el rojo de la burbuja
  // necesitan la capa repo y `src/autojs/` no puede requerir `src/config/` (Job 6, nota D2)
  → { start() → boolean,     // permiso denegado → toast + false, sin reintento
      setStatus(texto),      // descarta el texto igual al último; muta vistas SIEMPRE dentro de ui.run
      onCommand(cb),         // 'record' | 'run' | 'stop' | 'dryRun' | 'panel'
      onModeChange(cb),      // cb(id, modo) tras aplicar `toggleMode`: el watcher relee `cfg.mode`
                             // en cada vuelta y este es el canal que se lo cuenta (Job 6, nota E)
      isRunning(), isCancelled(), release() }
```

Normas del overlay que son contrato, no estilo:

- El picker es `setSize(-1, -1)` + `setTouchable(true)`: mientras se graba
  **consume los toques** y el juego no recibe ninguno. Grabar nunca pulsa.
- MotionEvent → eventos puros `{type:'DOWN'|'MOVE'|'UP', x, y}` antes de entrar
  en la máquina. La máquina no ve nunca un objeto de Android.
- En `PICK_ACTION` ese toque no delimita nada: **el `UP` se traduce a
  `{type:'ACTION', point}`**, que es el evento que la máquina espera ahí, y
  traducirlo es del adaptador porque es el único que sabe en qué fase está. Un
  toque DENTRO del rectángulo del disparador vale `point: null` —«pulsar el
  propio disparador»—: un `tapAt` fijo se queda donde estaba el objetivo al
  grabar, así que para el disparador mismo el punto del match es la única
  respuesta que lo sigue. Sin esta traducción la grabación se cuelga tras
  capturar (Job 6, nota D0).
- Todo lo bloqueante (`sleep`, `captureScreen`, `images.save`, `files.write`,
  `dialogs.*`) va a un worker (`threads.start`) alimentado por una cola; toda
  mutación de vistas va en `ui.run`.
- Entre ocultar el overlay y capturar, `sleep(≥ 50)`: la doc de AutoJS6 dice que
  `captureScreen()` puede devolver el mismo frame durante ~16 ms.

### Norma de sintaxis (Rhino)

Sin cambios respecto a close-loot-bag. La norma —lo prohibido y lo permitido— la
fija y la vigila `test/rhino-compat.test.js` §`REGLAS` sobre `src/` y `main.js`;
los tests corren en Node 22 y no están sujetos a ella. La lista no se copia aquí,
por lo mismo que `add-tap-task.md` §Guardrails dejó de copiarla (`ecc4f26`): una
copia se queda atrás cuando el guardián cambia, y omitir la mitad permitida
auto-limita al que la lee. Con ocho prompts de job citando esta sección, una
copia son nueve.

## Tareas

TF = test-first (`/flywheel-work`).

Los cinco streams cierran igual, y por eso se dice una vez y no en cada tabla:
suite verde (`bash run-tests.sh` exit 0) y PR a `main` con `Closes` el issue que
le da §Issues. No es una tarea: no tiene fichero propio ni commit que hacer.

**Route** = el tier de modelo/esfuerzo al que `/flywheel-work` ejecuta la tarea
(P27, flywheel 0.39.0); los tiers los define
`.claude/flywheel/bin/route-tiers.txt` y la rúbrica de a cuál va cada tarea vive
en el skill `flywheel-plan` §Routing — aquí no se repite.

| Tier | Route | Tareas |
| --- | --- | --- |
| T1 mecánica | `haiku/low+delegate` | 0.2, 0.3, 0.5, 0.6, E6, F5 |
| T2 por defecto | `sonnet/medium` | 0.4a, 0.4b, A1, A2, A3, B1, B2, B3, B4, B5, C2, C3, C4, D1, D2, E1, E4, E5, F2, F4, F6, F8 |
| T2, esfuerzo alto | `sonnet/high` | A4, A5, C5, C6, C7, C8, D5, D6, E2, E3, F5b, F7 |
| T3 juicio | `opus/high` | C1, D3, D4, F1, F3 |

El paso más arriesgado corre en el tier de arriba: **D3**, el picker, por el
motivo que da §Ficheros, dependencias y riesgo, que es también quien ordena los
riesgos siguientes.

Esfuerzo alto dentro del T2 = *check* sutil: p. ej. C5/C8 (invariante de reloj),
C6 (un slot que dos automatizaciones se disputan), E2 (una escritura que no puede
quedar a medias). El caso de manual es **C7**: lo que pasa si sale mal es lo peor
del spec (la app pulsa sola en el móvil), pero el trabajo es afirmar tres
combinaciones sobre una puerta booleana que C3–C6 ya construyeron. Se enruta por
lo que la tarea exige, no por lo que costaría el fallo; el esfuerzo alto es por
la tercera combinación, que es contraintuitiva.

Un job es una sesión, pero sus tareas no comparten tier: manda la columna
`Route`, fila a fila. La tabla es una previsión, no un techo — la pisa la regla
de escalado del skill `flywheel-work` §Honor the plan's route.

`plan-route.sh` no linta este fichero (exit 2, «no task blocks found»): las
tablas y los ids se mantienen porque son clave externa de las ocho issues, de los
prompts de job ya publicados y de §Salvaguardas. El porqué, y por qué la deuda no
se migra: `LEARNINGS.md` §*un plan ya repartido se enriquece por columna*.

Lo que el linter haría lo hace **`test/plan-routes.test.js`**, dentro de la
suite: una ruta legal y un check por tarea, ids sin repetir, un único paso más
arriesgado y en el tier de arriba, y el cruce que el formato de bloque no
necesita —la tabla de tiers de aquí arriba y las filas dicen lo mismo—. Es un
gate de verdad, no una nota: `bash run-tests.sh` se pone rojo. Cambiar el tier de
una tarea es cambiar **dos** sitios, su fila y esa tabla; el guardián es quien
avisa de que te dejaste uno.

### Job 0 — cimientos (1 sesión, secuencial; bloquea Jobs 1–5)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| 0.2 | `haiku/low+delegate` | DATA.md: **mover** ahí el bloque de campos de §Store (DATA.md es el canónico y lo dice en su cabecera; §Store queda como puntero + sus tres reglas nuevas) + regla de sync móvil → repo + promoción opcional con `add-tap-task` | `docs/flywheel-legacy/DATA.md` | `for k in tapAt baseResolution mode sync; do grep -q "$k" docs/flywheel-legacy/DATA.md || exit 1; done` | — |
| 0.3 | `haiku/low+delegate` | `data/targets.json` = `{}` trackeado + settings nuevos: `statusRefreshMs: 1000`, `regionMarginPx: 24`, `idleIntervalMs: 1000`, `minRectPx: 24`, `defaultThreshold: 0.85`, `defaultActionName: 'Pulsar automáticamente'`, `deviceStorePath: 'data/targets.json'` (sin `templatesDir`: la ruta la construye la regla 5 y la convención vive en `assets/templates/README.md` — un ajuste que nadie lee nace ya divergido) | `data/targets.json`, `src/config/settings.js` | `node -e 'JSON.parse(require("fs").readFileSync("data/targets.json","utf8"))'`; `bash run-tests.sh` exit 0 | — |
| 0.4a | `sonnet/medium` | Mocks I: `files.{read,write,exists,cwd,move,remove}` (FS en memoria), `dialogs.{confirm,rawInput}`, `ui.run` y `threads.start` inline, `images.save` | `test/mocks/autojs-globals.js`, `test/mocks.test.js` | `node --test test/mocks.test.js`: write → exists → read → move → read devuelve lo escrito | TF |
| 0.4b | `sonnet/medium` | Mocks II: `floaty.{window,rawWindow}` con `setSize/setTouchable/setPosition/exitOnClose/close`, disparo de handlers, y el permiso de overlay (denegable) | ídem | ídem: disparar un handler de `rawWindow` y comprobar que llegó | TF |
| 0.5 | `haiku/low+delegate` | Fixtures compartidas: `entradaGrabada(over)`, `settingsFalsos(over)` y `congelarProfundo` — hoy este último vive **dentro** de `test/task-machine.test.js:467` sin exportar, y la entrada de 8 campos la escribirían a mano cuatro sesiones en paralelo | `test/fixtures.js` (no casa con el glob `*.test.js`, igual que `mocks/`) | `node -e 'require("./test/fixtures")'`; `bash run-tests.sh` exit 0 | — |
| 0.6 | `haiku/low+delegate` | **PR 0-a** (0.3 + 0.5) en cuanto estén: desbloquea Jobs 1–3, y se comenta en el epic. **PR 0-b** (0.2 + 0.4a + 0.4b) con `Closes #27`: desbloquea Jobs 4 y 5 | — | los dos PRs mergeados | — |

`ui.run` y `threads.start` ejecutan **inline** en los mocks a propósito: el test
comprueba *qué* se manda al hilo correcto y en qué orden, no la concurrencia real
—que no se puede reproducir en Node y se valida en el Job 7.

### Job 1 — Stream A: store por capas + validación

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| A1 | `sonnet/medium` | `merge` / `sourceOf`: unión de ids; un registro device `{mode}` sobre un id del repo conserva `template`, `region`, `threshold` y `fallback`; un id solo-device entra entero; ninguna capa se muta | `src/core/target-store.js`, `test/target-store.test.js` | `node --test test/target-store.test.js` | TF |
| A2 | `sonnet/medium` | `slugify` (acentos, mayúsculas, espacios, símbolos, guiones al borde) + `uniqueId` (`base`, `base-2`, `base-3`) + `resolveId` con sus tres `status` | ídem | ídem | TF |
| A3 | `sonnet/medium` | `toggleMode`: las 6 transiciones de §Store; apagar el detector apaga la acción; encender la acción enciende el detector | ídem | ídem | TF |
| A4 | `sonnet/high` | `validate`: `mode` inválido, `tapAt` fuera de la `baseResolution` del target, `baseResolution` ≤ 0 → un error con su mensaje; **`fallback` en un id que no está en `repoTargets` → error**, y ausente en uno que sí está → error (como hoy); `repoTargets` ausente ⇒ comportamiento de hoy; `region` contra la `baseResolution` del target vía `baseResolutionDe` (caso: región legítima en 1080x2340 que hoy fallaría); `byId` agrupa por id | `src/core/config-validate.js`, `test/config-validate.test.js` | `node --test test/config-validate.test.js` | TF |
| A5 | `sonnet/high` | `effective`: `mode` ausente → `'act'`; `actionName` hereda de settings; `fallback` ausente → `cfg.fallback.enabled === false` (booleano, no `undefined`); la salvaguarda «`enabled` solo desde el target» sigue lanzando desde settings y desde task; `baseResolutionDe` da lo mismo aquí que en `validate` | ídem | ídem | TF |

### Job 2 — Stream B: `recorder-machine.js` (grabación pura)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| B1 | `sonnet/medium` | `init` + regla 1: `START` abre `PICK_TRIGGER`; `CANCEL` en **cada** fase → `CANCELLED` con `SHOW_OVERLAY`; `DONE`/`CANCELLED` absorben eventos sin efectos | `src/core/recorder-machine.js`, `test/recorder-machine.test.js` | `node --test test/recorder-machine.test.js` | TF |
| B2 | `sonnet/medium` | Reglas 2–3: `DOWN/MOVE/UP` normaliza el rectángulo en los 4 sentidos de arrastre; `w` o `h` < `minRectPx` → sigue en `PICK_TRIGGER` con `TOAST` y **sin** `CAPTURE`; rectángulo válido → efectos exactamente `[HIDE_OVERLAY, CAPTURE]` **en ese orden** | ídem | ídem | TF |
| B3 | `sonnet/medium` | Fases `CAPTURED` → `PICK_ACTION` → `ASK_VERIFY` → `ASK_NAME`: `CAPTURED` fija `baseResolution`, recorta el rect y emite `SHOW_OVERLAY`; `ACTION {point}` fija `tapAt` (y `null` lo deja nulo); `VERIFY {gone}` → `'target-gone'|'none'` (D3) | ídem | ídem | TF |
| B4 | `sonnet/medium` | Regla 5: `NAME` produce la `entry` del contrato — `template` con `@<W>x<H>`, `region` = rect + `regionMarginPx` recortada, `mode:'detect'`, `task:{targetId, verify}`, `threshold` — y emite **solo** `[{SELFTEST, entry, rect}]`. `NAME_REJECTED` se queda en `ASK_NAME` con `TOAST` | ídem | ídem | TF |
| B5 | `sonnet/medium` | Regla 6: `SELFTEST {ok:true}` → `[{SAVE, entry, rect}]` + `DONE`; `{ok:false}` → `PICK_TRIGGER` + `TOAST` y **cero** efectos `SAVE` en todo el guion del intento fallido. Pureza: `congelarProfundo` (fixture 0.5) sobre el state en un guion completo | ídem | ídem | TF |

### Job 3 — Stream C: watcher + tap grabado

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| C1 | `opus/high` | `task-machine`: el ancla lleva `space` y el state lleva `pendingVerify`; `verificar` conmuta sobre `pendingVerify` y **lanza** con uno desconocido. Caso que hoy fallaría: automatización con `tapAt`, `verify:'target-gone'` y **sin** `fallback` → el verify da `{ok:true, reason:'gone'}`, no `'no-baseline'`. Sin `tapAt`, comportamiento intacto | `src/core/task-machine.js`, `test/task-machine.test.js` | `node --test test/task-machine.test.js` | TF |
| C2 | `sonnet/medium` | `toTap` escala por `anchor.space`: `'device'` passthrough, `'base'` con `scalePoint`; jitter acotado y determinista con `makeRng`; `space` desconocido lanza. Los casos de hoy siguen verdes con el `space` que les corresponde | `src/core/target-resolver.js`, `test/target-resolver.test.js` | `node --test test/target-resolver.test.js` | TF |
| C3 | `sonnet/medium` | Watcher, esqueleto y stops: máquina falsa; `isCancelled` → stop `'user'`; `maxRuntimeMs` con reloj falso → stop `'maxRuntimeMs'`; regla 3a (todas las no-`off` en DONE) → `'all-done'`, **incluido el caso mixto** unas `off` y el resto DONE | `src/core/watcher.js`, `test/watcher.test.js` | `node --test test/watcher.test.js` | TF |
| C4 | `sonnet/medium` | **O.4**: tres automatizaciones (`off`, `detect`, `act`) → `screen.match` se llama solo dos veces por frame, `tapper.tap` **solo por la de `act`**, y la de `detect` **sí da `step`** y suma `detections` (A2-D1); contadores independientes por id; `diff`/`prev` solo se calculan con `fallback.enabled` | ídem | ídem | TF |
| C5 | `sonnet/high` | Regla 3b: sin detectores encendidos → `screen.capture` **nunca** se llama y se duerme `idleIntervalMs`. Regla 3c (**A2-D4**): con detectores encendidos pero **ninguno vencido** → tampoco se captura, y se duerme hasta el vencimiento más próximo, acotado a `idleIntervalMs` | ídem | ídem | TF |
| C6 | `sonnet/high` | Regla 6: dos en `act` que emiten TAP el mismo frame → **un solo** `tapper.tap`, y la segunda **no avanza su state** (mismos `taps`/`misses` que antes). **A2-D2**: una en `detect` que emite TAP el mismo frame que una en `act` → la de `act` pulsa igual (el slot no se lo comió la de `detect`) y la de `detect` **sí** avanza su state. Y con el `dryRun` global puesto, dos en `act`: el slot lo consume la primera igual, así que el log enseña **un** tap resuelto, no dos | ídem | ídem | TF |
| C7 | `sonnet/high` | Regla 7, **las dos llaves de la puerta del gesto**: `act` + `dryRun` apagado → `tapper.tap` se llama; `act` + `dryRun` puesto → no se llama y el tap resuelto se registra; **`detect` + `dryRun` apagado → tampoco se llama** y el tap resuelto se registra (A2-D1, es el caso que da sentido a la calibración por automatización). Es la salvaguarda que el watcher hereda del runner, ahora con dos llaves | ídem | ídem | TF |
| C8 | `sonnet/high` | Regla 8 (**A2-D4**): dos automatizaciones, una emite `SLEEP 800` (acaba de pulsar) y otra `SLEEP 400` → **una** llamada a `sleep(400)`, y en la vuelta siguiente se atiende **solo** a la de 400, con `screen.match` llamado **una vez**, no dos: el `cooldownMs` de una no retrasa a la otra. Caso que da la regresión si se implementa con el máximo: la de 400 pierde una vuelta. Y con reloj falso, un `cooldownMs` de 5000 → el bucle despierta cada `idleIntervalMs` y `isCancelled` se atiende sin esperar los 5 s. Regla 9: una transición publica aunque caiga dentro de `statusRefreshMs`; el refresco no-transición sí se limita | ídem | ídem | TF |

### Job 4 — Stream D: overlay + picker (el paso automatizable más arriesgado)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| D1 | `sonnet/medium` | Permiso de overlay: concedido → `start()` true y burbuja creada; denegado → toast + `false` **sin reintento** y sin crear ventanas | `src/autojs/overlay.js`, `test/autojs-overlay.test.js` | `node --test test/autojs-overlay.test.js` | TF |
| D2 | `sonnet/medium` | Burbuja: los 5 controles emiten sus comandos por `onCommand`; `setStatus` muta la vista **dentro de `ui.run`** y descarta el texto igual al último; con `dryRun` apagado y alguna en `act`, la burbuja pasa a rojo (§S) | ídem | ídem | TF |
| D3 | `opus/high` | Picker: `rawWindow` a pantalla completa, `setTouchable(true)`; MotionEvent → `{DOWN,MOVE,UP,x,y}` puros hacia la máquina (inyectada, doble); cancelar cierra el picker y devuelve la burbuja | ídem | ídem | TF |
| D4 | `opus/high` | Efectos: `HIDE_OVERLAY` **antes** de `CAPTURE` (assert sobre el orden de llamadas registrado en los spies), `sleep(≥50)` entre medias, y todo lo bloqueante encolado al worker, nunca en el handler | ídem | ídem | TF |
| D5 | `sonnet/high` | **Flujo del id** (hoy no es tarea de nadie): `resolveId` → `'repo-conflict'` rechaza con `NAME_REJECTED`; `'device-exists'` pide `prompts.confirm` y, si no se confirma, reintenta con `uniqueId`; `'free'` sigue. En el rechazo: **cero** `files.write` y **cero** `images.save` | ídem | ídem | TF |
| D6 | `sonnet/high` | **Ejecución del efecto `SELFTEST`** (hoy tampoco): recortar y guardar el PNG a ruta temporal, `screen.match` de esa plantilla contra el frame capturado y devolver `{SELFTEST, ok, similarity}` a la máquina; el efecto `SAVE` mueve el PNG a `assets/templates/` y escribe el JSON | ídem | ídem | TF |

Este job dobla `recorder`, `store`, `storeFs`, `prompts` y `panel`: son
parámetros inyectados y su contrato está arriba. El e2e con los módulos reales
es del Job 6.

### Job 5 — Stream E: panel + store-fs + prompts

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| E1 | `sonnet/medium` | `store-fs.loadDevice`: fichero ausente → `{}`; JSON inválido **o texto que no es objeto** → `{}` + log, **sin lanzar**; válido → los targets | `src/autojs/store-fs.js`, `test/autojs-store-fs.test.js` | `node --test test/autojs-store-fs.test.js` | TF |
| E2 | `sonnet/high` | `store-fs.saveDevice`: escribe **completo** a un temporal y luego `files.move`; el destino nunca queda a medias; una entrada nueva no borra las anteriores; formato `JSON.stringify(…, null, 2)` terminado en `\n`, y round-trip `saveDevice` → `loadDevice` | ídem | ídem | TF |
| E3 | `sonnet/high` | `store-fs.saveTemplate`: `images.clip` con el rectángulo exacto → `images.save(ruta, 'png', 100)` → `recycle` **del recorte y solo del recorte** (el frame jamás) | ídem | ídem | TF |
| E4 | `sonnet/medium` | `panel.show`: dos filas por automatización con su nombre y su conmutador; conmutar emite `onModeChange(id, fila)` con la fila **cruda** (`'detector'`/`'action'`); el panel no calcula el modo nuevo ni persiste | `src/autojs/panel.js`, `test/autojs-panel.test.js` | `node --test test/autojs-panel.test.js` | TF |
| E5 | `sonnet/medium` | **Métrica**: aplicar `toggleMode` (doble) sobre el `onModeChange` de E4 y comprobar que `files.write` deja el `mode` nuevo **sin tocar los demás campos** de esa entrada ni las otras entradas | ídem (+ `store-fs`) | ídem | TF |
| E6 | `haiku/low+delegate` | `prompts` como objeto plano, sin factory: `confirm` → `dialogs.confirm`; `ask` → `dialogs.rawInput`; cancelar devuelve `null` y no una cadena vacía | `src/autojs/prompts.js`, `test/autojs-prompts.test.js` | `node --test test/autojs-prompts.test.js` | TF |

### Job 6 — integración (1 sesión; requiere los PRs de Jobs 1–5 mergeados)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| F1 | `opus/high` | **La métrica del spec** (`overlay-config-mode.md` §Success metric — no se copia aquí: F6 evalúa contra el spec, y una copia que se ajustara al integrar dejaría a `/flywheel-verify` midiendo otra cosa). Deltas de este plan: los módulos reales sustituyen a los dobles de D1–D6, así que **F1 reescribe el guion de grabación de D3/D4, no lo amplía**; y dos asserts que vuelven comprobables dos salvaguardas que hoy son prosa — `press`/`tapper.tap` con **0 llamadas** en todo el recorrido («grabar nunca pulsa»), y las claves de la entrada serializada ⊆ el schema de DATA.md («solo geometría y nombres») | `test/autojs-overlay.test.js`, `src/autojs/overlay.js` | `node --test test/autojs-overlay.test.js` | TF |
| F2 | `sonnet/medium` | Caso compuesto de watcher: `task-machine`, `toTap` y `effective` reales sobre un target del repo y uno grabado con `tapAt` → el tap del grabado sale escalado desde **su** `baseResolution` | `test/watcher.test.js` | `node --test test/watcher.test.js` | TF |
| F3 | `opus/high` | `main.js`: burbuja por defecto; `merge(targets, storeFs.loadDevice())`; `validate(settings, merged, targets)` y **cuarentena por id** (una entrada inválida se pone en `off` con toast y log y el resto arranca: impedir el arranque dejaría al owner sin la interfaz desde la que desactivarla); task de `entry.task` para las grabadas y de `src/tasks/` para las del repo; `effective` + `scaleRect(cfg.region, cfg.baseResolution, deviceRes)` una vez por id; `run` = watcher; `■` → `isCancelled`; `screen.release()` y `overlay.release()` **solo si el bucle lanza** — soltarlos en un `finally` cerraría la burbuja al primer ■, y con ella la única interfaz desde la que se vuelve a pulsar ▶ o se graba | `main.js`, `test/main.test.js` | `node --test test/main.test.js`: con una entrada inválida y dos válidas, la inválida queda en `off` con su toast y **las otras dos arrancan**; `screen.release()` y `overlay.release()` una vez cada uno cuando el watcher lanza **y ninguna de las dos cuando termina normal**; `scaleRect` una vez por id, no una por frame | TF |
| F4 | `sonnet/medium` | Guardas sobre la config real: `data/targets.json` parsea, `validate(settings, merge(repo, device)).ok`, `dryRun === true`, los nuevos settings presentes y > 0 | `test/config.test.js` | `bash run-tests.sh` exit 0 | TF |
| F5 | `haiku/low+delegate` | `docs/DEVICE-SETUP.md`: permiso de overlay, flujo de grabación paso a paso, panel y sus dos conmutadores, sync `data/` → repo | `docs/DEVICE-SETUP.md` | los cuatro epígrafes: `for k in overlay grabaci panel sync; do grep -qi "$k" docs/DEVICE-SETUP.md || exit 1; done` | — |
| F5b | `sonnet/high` | `src/runner.js` deja de ser código muerto: `createRunner` pasa a envolver `createWatcher` con una automatización en `act`, `publish` no-op e `idleIntervalMs` inalcanzable. Tras F3 nada en producción lo requiere, y dejarlo con sus 20 tests vigilando un módulo que nadie llama es peor que borrarlo: parece mantenido. Así esos tests pasan a ser lo que este plan dice que son — la red del camino N=1 **sobre el bucle real** | `src/runner.js` | `node --test test/runner.test.js` sin tocar el fichero de test | — |
| F6 | `sonnet/medium` | `/flywheel-verify overlay-config-mode` | — | métrica del spec PASS con evidencia | — |
| F7 | `sonnet/high` | `/flywheel-review` | — | sin Critical/High abiertos | — |
| F8 | `sonnet/medium` | `/flywheel-compound` + `docs/BACKLOG.md` + spec `Status:` → Job 7; PR con `Closes #33`; comentar en el epic | `LEARNINGS.md`, `docs/BACKLOG.md`, spec | push OK | — |

F3 estrena `test/main.test.js` porque `node --check` solo probaba que el
composition root parsea: la cuarentena, el `finally` y el «una vez por id» son
justo lo que un cableado mal hecho rompe sin dejar de ser sintaxis válida. El
fichero se ejecuta al requerirlo (`main();` al final), y eso **no se arregla
poniéndole un guard de autorun**: `require.main === module` es un nodismo que
Rhino no garantiza, así que en el móvil evaluaría a falso y la app no arrancaría
—un fallo mudo, en producción, para ganar comodidad en un test—. Ya no hace
falta fiarse de esta nota: `require.main` está en `test/rhino-compat.test.js`
§`REGLAS` y el guard pone la suite roja. El test lo requiere y deja que corra: instala los globals (mocks 0.4a/0.4b), muta el
`settings` ya cacheado para que el bucle pare en la primera vuelta, y hace
`delete require.cache` entre escenarios.

### Job 7 — dispositivo (owner + móvil; tras Job 6; no automatizable)

O.7 del spec, y no cuenta para la métrica:

1. Conceder el permiso de overlay; burbuja visible sobre el juego.
2. **Grabar una automatización en menos de 60 s** sin salir del juego.
3. En la siguiente aparición del disparador, el log de `dryRun` muestra el tap
   resuelto; activar la acción desde el panel; tap real.
4. Copiar `data/targets.json` + PNGs al repo y commitear (DATA.md).
5. `/flywheel-compound` con el log real (`evidence=`).

El paso 3 se cumple tal y como está escrito gracias a la **enmienda A2** (owner,
2026-09-09): `detect` corre la máquina completa y solo suprime el gesto, así que
el log sí enseña el tap resuelto **antes** de armar la acción. Antes de A2 el
criterio era irrealizable —§A implementaba `detect` sin `step`, luego no había
tap resuelto que enseñar— y este plan lo dejaba anotado como decisión del owner.
Ya está firmada: A2-D1 a A2-D3 en el spec, y reglas 4–7 del watcher arriba.

Se solapa con el **Job 7 de close-loot-bag (#11)**: son la misma sesión de móvil
y conviene hacerlos seguidos, pero no dependen uno del otro. Su estado vivo lo
dice el `Status:` de `close-loot-bag.md`.

## Notas de contrato resueltas (Job 6, integración)

Los cinco streams dejaron **33 notas** de «este contrato no encaja del todo»
—#45 siete, #44 cuatro, #49 siete, #48 nueve, #46 seis—. El job de integración
es el sitio previsto para cerrarlas: aquí están todas, ratificadas o corregidas.
Las que cambiaron código llevan su commit; las que se ratifican también se dicen,
porque una nota sin cerrar es deuda invisible.

Antes de las 33, **cuatro contratos que ninguna nota vio**: los encontró el e2e
con los módulos reales (F1) y el cableado (F3), que es exactamente para lo que
existen. Cada lado los había implementado bien por su cuenta.

- **D0 · `recorder.init()` sin settings** — corregido en F1. La máquina lee
  `minRectPx`, `regionMarginPx` y `defaultThreshold` de su propio state (nota
  B1), y el adaptador la iniciaba sin nada: la regla 2 moría en `minRectPx` y la
  grabación no pasaba del arrastre.
- **D0 · nadie traducía el toque de `PICK_ACTION`** — corregido en F1. La
  máquina espera ahí un evento `ACTION` con su punto y el adaptador solo emitía
  `DOWN/MOVE/UP`, que esa fase ignora: la grabación se colgaba tras capturar, sin
  llegar nunca a preguntar el verify. La regla está arriba, en §Adaptadores.
- **D0 · vocabulario de `NAME_REJECTED`** — corregido en F1. El overlay pasaba
  el `status` del store (`'repo-conflict'`) donde la máquina espera su `reason`
  (`'repo'`), así que el rechazo caía en el aviso genérico en vez de decir que el
  nombre es del repositorio.
- **E · el panel no llegaba al bucle** — corregido en F3 con
  `overlay.onModeChange`. El watcher relee `cfg.mode` en cada vuelta *porque el
  panel puede encender una en mitad del run*, pero nadie se lo contaba: armar la
  acción desde el panel no habría hecho nada hasta el ▶ siguiente, que es justo
  el paso 3 del Job 7.

### Stream A (#45)

1. **`validate` devuelve `{ok:true}` a secas en verde** — ratificado. `main.js`
   lee `validacion.byId || {}`: en verde no hay nada que poner en cuarentena, y
   la forma uniforme habría puesto en rojo `test/config.test.js` sin ganar nada.
2. **El ejemplo numérico de A4 no falla hoy** — ratificado. 1080x2340 cabe dentro
   del default; la regla muerde con un móvil más **alto**, y así está el test de
   regresión. La fila A4 se queda como está: es historia del reparto.
3. **`baseResolution` de target, si está, entera** — ratificado. Media resolución
   validaría la grabación contra una resolución que no es la del móvil que la
   hizo. F2 y F4 se apoyan en ello.
4. **`slugify` no fuerza el mínimo de 3** — **corregido**, y era un defecto de
   verdad: «!!!» deja el id vacío y «ok» uno de dos letras, los dos con
   `status: 'free'`. La nota decía que volver a preguntar es del flujo, y el
   flujo no lo hacía. Ahora `overlay.pedirNombre` rechaza lo que se sale de 3–32
   y reabre la pregunta.
5. **`MODOS` y `MODO_POR_DEFECTO` exportados desde `target-store`** — ratificado,
   y con un consumidor más: `overlay.modoDe` los usa por el store inyectado en
   vez de su copia (nota D3).
6. **`uniqueId` acepta el mapa o la lista** — ratificado.
7. **`validate` acepta una entrada sin `id`; lo inyecta el llamante** —
   ratificado: `main.js` lo inyecta en `effective`, dentro del bucle con
   cuarentena.

### Stream B (#44)

1. **Tres campos del state fuera de la lista** (`settings`, `origin`, `entry`) —
   ratificado; el contrato de §recorder-machine ya lo recoge arriba. Ninguno era
   evitable y `settings` es el mismo caso que `cfg` en `task-machine`.
2. **`NAME_REJECTED` emite `[TOAST, ASK_NAME]`** — ratificado. Sin reabrir la
   pregunta la grabación queda en un callejón sin salida, y el e2e del rechazo
   (F1) depende de ello.
3. **`START` sin efectos y `SELFTEST {ok:false}` solo con `TOAST`** — ratificado.
4. **El texto de los avisos no es contrato** — ratificado. F1 afirma una palabra
   del aviso de rechazo («repositorio»), que es lo que distingue el aviso
   correcto del genérico; el resto del texto sigue libre.

### Stream C (#49)

1. **Dos literales de `test/runner.test.js` adaptados** — ratificado: es la
   adaptación mínima que §Cómo se divide prevé.
2. **`pendingSource` desaparece del state** — ratificado. Con `pendingVerify`
   explícito se quedaba sin un solo lector.
3. **El latido del watcher, que ninguna tarea pide** — ratificado y se queda. Es
   con lo que el owner calibra en el Job 7, y F5b se apoya en esa paridad de log
   para que los 20 tests del runner sigan valiendo.
4. **Forma de `publish(estado)`** — **resuelta**: `main.resumir(estado)` lo
   traduce al texto de la burbuja, igual que `formatear` traduce el log. El
   throttle sigue siendo global, una burbuja y un texto.
5. **Las entradas de log llevan `id`** — **resuelta**: `formatear` lo imprime
   delante en todo lo que es de una automatización, y el runner (N=1) lo retira.
6. **`suppressedBy` en la entrada de tap** — **resuelta**: `formatear` imprime el
   motivo de la supresión; el runner también lo retira.
7. **La que pierde el slot reintenta sin dormir** — ratificado, y queda anotado
   para el Job 7: si en el móvil dos gestos reales caen demasiado seguidos, la
   cura es de allí, con datos.

### Stream D (#48)

1. **El doble de `floaty` no modela vistas hijas** — ratificado **a verificar en
   el Job 7**, junto con la nota 1 de #46, que es la misma. No se resuelve aquí
   a propósito: es una pregunta sobre el API real de AutoJS6 y desde desktop no
   se puede contestar (la doc se renderiza en cliente). Quitar la rama plana hoy
   sería fiarse de una suposición y dejar sin cubrir el camino que sí corre en
   Node.
2. **`createOverlay` no tenía hueco para la capa repo** — **resuelta**:
   `repoTargets` entra en la lista de `deps` de §Adaptadores y lo inyecta
   `main.js`, que es el único que puede.
3. **`modoDe` duplicaba el default de `effective`** — **corregido**: sale de
   `store.MODO_POR_DEFECTO` por el store inyectado.
4. **`NAME_REJECTED`: dos lecturas** — ratificado. Device sin confirmar reintenta
   con `uniqueId`, que es lo que dicen D5 y el comentario de `resolveId`.
5. **Nadie es dueño del `files.move` del PNG** — ratificado. `SAVE` es el momento
   en que la grabación pasa a ser definitiva y ese momento es del ejecutor de
   efectos; `storeFs` escribe el recorte y el overlay lo publica. Junto con la
   nota 4 de #46, la disciplina temporal+move queda entera de punta a punta.
6. **`screen.match` cachea las plantillas por ruta** — ratificado, con su test.
7. **`CAPTURE` sin frame no tiene evento** — ratificado: `CANCEL` más toast, que
   es lo único que no deja el móvil sin burbuja y sin picker.
8. **`floaty` no tiene show/hide** — ratificado: el tamaño es la visibilidad.
9. **La entrada no pasaba `validate`** — **resuelta** en F1/F3, y no era A4 sin
   aterrizar: A4 sí estaba, lo que faltaba era pasarle la capa repo como tercer
   argumento. Sin él todo se mide con la vara del repo y una grabada sin
   `fallback` es un error.

### Stream E (#46)

1. **El doble de `floaty` no modela vistas hijas** — la misma que #48.1: se
   verifica en el Job 7.
2. **`files.move` vs `files.rename`** — ratificado, a verificar en dispositivo.
   La alternativa que mantiene la semántica está escrita en aquella nota.
3. **`saveDevice` devuelve un booleano** — ratificado. `main.js` lo ignora y
   `store-fs` deja el log; quitarlo solo perdería señal.
4. **`saveTemplate` no hace temporal + move** — ratificado, y resulta que la
   disciplina sí existe: la aplica el overlay alrededor (nota 5 de #48).
5. **`toggleMode` reproducido en el test de E5** — **corregido**: el test usa el
   de verdad. Con la copia, la métrica habría seguido en verde contra una tabla
   que ya no fuera la del módulo que corre en el móvil.
6. **Dos respaldos de presentación del panel** — ratificado.

### Lo que encontró `/flywheel-review` (Job 6)

Tres reviewers en paralelo sobre el diff de integración. Un hallazgo **High**,
corregido antes de cerrar:

- **El tap a ciegas SÍ se podía encender desde el móvil** — corregido.
  `validate` decide la capa por el ID (`sourceOf`), no por de dónde vino el
  campo, así que un registro de `data/targets.json` con el id de un target del
  **repo** contaba como repo y su `fallback: {enabled: true}` pasaba en verde.
  No era alcanzable desde el picker —que nunca escribe `fallback` y rechaza los
  ids del repo— pero sí editando a mano el fichero, que es precisamente un
  fichero del dispositivo. Ahora `merge` lo descarta por construcción y
  `main.js` pone en cuarentena, con aviso, a quien lo declare.
- **Un settings inválido se quedaba en `console.log`** (Medium) — corregido. El
  cableado nuevo ya no para el arranque por un error que no es de ningún id, que
  es lo correcto; lo que no vale es que además deje de verse, porque en el móvil
  nadie está mirando la consola.
- **`__proto__` como id en el JSON de la capa device** (Low) — corregido en
  `merge`: no crea una entrada, cambia el prototipo y el registro desaparece del
  fundido en silencio.
- Dos Low de rendimiento quedan anotados y sin tocar, los dos latentes: la copia
  de objeto por entrada de log del envoltorio del runner (hoy no corre en
  producción) y los N `prev[id]` que retendría el watcher si varias
  automatizaciones tuvieran `fallback` encendido a la vez — hoy imposible, con
  un solo target de repo y la capa device sin fallback.

### Un contrato del repo que este job roza

`src/runner.js` requiere `./core/watcher` (F5b), y `CLAUDE.md` §Convenciones dice
que solo `main.js` requiere entre directorios. La excepción tiene su motivo
escrito en el fichero: tras F3 nada en producción requiere el runner, así que esa
línea no la evalúa nunca Rhino —solo la suite, en Node— y la convención sigue en
pie donde importa. Si el camino N=1 vuelve a producción, lo que hay que hacer es
inyectar el watcher desde el composition root.

## Ficheros, dependencias y riesgo

Nuevos: `src/core/{target-store,recorder-machine,watcher}.js`,
`src/autojs/{overlay,panel,store-fs,prompts}.js`, `data/targets.json`, sus
`test/*.test.js`, y `test/main.test.js` (F3). Modificados:
`src/config/settings.js`, `src/core/{config-validate,task-machine,target-resolver}.js`,
`main.js`, `test/{mocks/autojs-globals,config,config-validate,task-machine,target-resolver}.js`,
`DATA.md`, `docs/DEVICE-SETUP.md`, `docs/BACKLOG.md`, spec.
Dependencias externas: **ninguna** (Node ≥ 22; AutoJS6 en el móvil).

`src/runner.js` no lo toca ningún stream: el watcher es su hermano
multi-automatización, no su sustituto, y sus **20 tests** (451 son las *líneas*
del fichero) siguen siendo la red del camino de una sola tarea. Quien sí lo toca
es F5b, en integración, para que esa red vigile el bucle real en vez de un módulo
que ya no llama nadie.

Paso más arriesgado automatizable: **Job 4** — el picker de `floaty`, el modelo
de hilos y capturar con el overlay oculto. Nada en Node prueba que la `rawWindow`
consuma de verdad los toques del juego. Mitigación: la política vive entera en
una máquina pura (Job 2), el adaptador es fino, y el orden `HIDE_OVERLAY` →
`CAPTURE` sí es comprobable (D4 y F1). Lo que no se des-riesga en desktop se
valida en el Job 7.2, y por eso `dryRun: true` y `mode: 'detect'` siguen siendo
los defaults.

Segundo riesgo: **C1** — tocar `verificar()`. La rama de fallback es
fail-closed a propósito (cuatro `reason` distintos y ningún `ok` por defecto);
conmutar sobre `pendingVerify` no puede relajar eso. Tercero: **A4/A5** —
hacer `fallback` opcional toca la salvaguarda mayor de close-loot-bag. El test que exige que declarar `fallback.enabled` desde
settings o desde task siga siendo un **error** es innegociable.

## Salvaguardas del spec → dónde las cubre el plan

| Salvaguarda | Cobertura |
| --- | --- |
| Grabar nunca pulsa; toda automatización nace en `detect` | D3 (picker `setTouchable(true)` consume los toques), B4 (`mode:'detect'` en la entry), F1 sobre la entrada real |
| `dryRun` por defecto también en overlay; burbuja roja con taps posibles; `dryRun` por automatización en `detect` (A2-D1) | 0.3 (default intacto), **C7 (las dos llaves de la puerta del gesto)**, C6 (una en `detect` no le come el slot a una en `act`, A2-D2), D2 (rojo), F4 (guarda sobre la config real) |
| ■ para todo (`'user'`) + stops por automatización + `maxRuntimeMs` global | C3 (los tres stops globales), C4 (contadores por id), D2 (■ → `isCancelled`) |
| Permiso de overlay denegado → toast + salida limpia, sin reintento | D1 |
| Id del repo no se graba; id del device pide confirmar | A2 (`resolveId` con sus 3 `status`) + **D5** (el flujo: rechaza, confirma o reintenta, con cero `files.write` y cero `images.save` en el rechazo) |
| Self-test tras capturar, con reintento si falla | B5 (y que un fallo no escriba nada), y F1 lo recorre con la plantilla real recortada |
| Rectángulo mínimo 24×24; región dentro de pantalla; el recorte nunca incluye el overlay | B2 (mínimo), B3/B4 (recorte a los límites), B2+D4+F1 (orden `HIDE_OVERLAY` → `CAPTURE`) |
| `data/targets.json` completo vía temporal + renombrado; solo geometría y nombres | E2, E5 (conmutar no toca otros campos) |
| El fallback a ciegas no se puede encender desde el móvil | A4 (`fallback` prohibido en la capa device) + A5 (`enabled` solo desde el target) |
| Heredadas: stops siempre activos, memoria, sin red ni secretos, idempotencia por id | C3; E3 (recicla el recorte, jamás el frame); cero dependencias, F7 lo confirma; A1 (merge por id, nunca duplica) |

## Issues

Epic propio del spec: **#13**. PR del plan: **#35**, mergeado el 2026-09-09 —
mergearlo fue la aprobación; el estado vivo lo lleva el `Status:` del spec.

| Job | Issue | Rama | Requiere |
| --- | --- | --- | --- |
| 0 · cimientos (dos PRs: 0-a y 0-b) | #27 | `claude/job-0-cimientos` | — |
| 1 · A store + validación | #28 | `claude/job-1-store` | PR 0-a |
| 2 · B recorder-machine | #29 | `claude/job-2-recorder` | PR 0-a |
| 3 · C watcher + tapAt | #30 | `claude/job-3-watcher` | PR 0-a |
| 4 · D overlay + picker | #31 | `claude/job-4-overlay` | PR 0-b |
| 5 · E panel + store-fs + prompts | #32 | `claude/job-5-panel` | PR 0-b |
| 6 · integración | #33 | `claude/job-6-integracion` | Jobs 1–5 |
| 7 · dispositivo (owner) | #34 | — | Job 6 |

Cada issue lleva sus ficheros propios, su DoD y el **prompt de arranque de su
sesión** con los siete bloques de `CLAUDE.md` §Prompts de job (no se enumeran
aquí: enumerar cuatro de siete se lee como si fueran los siete). Las tareas
viven solo aquí: el issue apunta a la sección de este plan, nunca la
copia. La §2 del prompt del Job 6 está deliberadamente vacía: la escribe la
coordinadora cuando los cinco streams estén mergeados, que es cuando el estado
real de `main` se puede escribir con honestidad.

La sesión coordinadora registra cada hija en
`.claude/flywheel/runs/overlay-config-mode/sessions.jsonl` y se suscribe a los PRs
(`CLAUDE.md` §Sesiones en paralelo).
