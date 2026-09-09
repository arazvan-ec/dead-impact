# Plan: close-loot-bag — implementación en streams paralelos

Spec: `close-loot-bag.md` (signed 2026-09-07). **Aprobar el plan = mergear el
PR #12**; el Job 0 lo registra en el `Status:` del spec (`in work — plan
aprobado <fecha>`), única fuente del estado vivo. Sin aprobación no se escribe
código.

## Cómo se divide (y por qué)

La regla de requires de `CLAUDE.md` §Convenciones hace de cada directorio una
unidad aislable: `src/core/*` solo requiere hermanos, `src/autojs/*` solo toca
globals y `src/runner.js` recibe todo inyectado. Resultado: 4 streams con
ficheros disjuntos para sesiones en paralelo, un job de cimientos antes y uno
de integración después.

```
Job 0 cimientos ──► Job 1 · Stream A  core geometría (scaling, humanize, toTap)   ─┐
                    Job 2 · Stream B  core task-machine + runner                   ├──► Job 5 integración ──► Job 6 pilar 2 (add-tap-task)
                    Job 3 · Stream C  config, validate, effective                  │    tasks + main + verify   Job 7 dispositivo (owner)
                    Job 4 · Stream D  adaptadores AutoJS6 + mocks + docs móvil   ──┘
```

Regla de oro por sesión: tocar solo los ficheros de la columna «Ficheros» de
su job; un contrato que no encaja se anota en el PR y se resuelve en el Job 5.
Commit atómico por tarea con su check en verde; `bash run-tests.sh` verde antes
de cada push; PR a `main` con `Closes #N` en la descripción (cierra el issue al
mergear y mueve la barra del epic #3). Cada job parte de `main` con el Job 0
mergeado; el Job 5, con los cuatro streams mergeados.

## Contratos entre streams (fijos — cambiarlos exige editar este plan)

**Config** — schema en `DATA.md`. Coordenadas de `targets.js` (`region`,
`fallback`) en `baseResolution`; los puntos de match llegan en px nativos y
nunca se escalan. La configuración efectiva de una automatización es un merge
plano por capas `settings ⊕ target ⊕ task` (`effective()`, Stream C); máquina
y runner solo ven ese `cfg`.

```js
// src/config/settings.js — defaults
{ baseResolution: {width: 1080, height: 2400},
  scanIntervalMs: 400, cooldownMs: 800, tapDurationMs: {min: 60, max: 140}, jitterPx: 3,
  dryRun: true, stops: {maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30},
  fallbackAfterMisses: 8, fallbackVerify: {noiseFactor: 3, minSamples: 3, window: 8}, logEveryFrames: 25 }
// src/config/targets.js — ejemplo (schema en DATA.md; cooldownMs/fallbackAfterMisses solo si difieren del default)
{ 'close-loot-bag': { template: 'assets/templates/close-loot-bag@1080x2400.png',
    region: [x, y, w, h], threshold: 0.85, fallback: {x, y, enabled: false} } }
// src/tasks/<target-id>.js — registro task (C3 lo añade a DATA.md)
{ targetId: 'close-loot-bag', verify: 'target-gone' /* | 'none' */, stops: {} /* overrides opcionales */ }
```

**Core puro** (`src/core/`, requieren solo hermanos, cero globals):

```js
// scaling.js
scalePoint({x,y}, baseRes, deviceRes) → {x,y}          // redondeo a entero; lanza si alguna dimensión ≤ 0
scaleRect([x,y,w,h], baseRes, deviceRes) → [x,y,w,h]
// humanize.js  (rng: () → [0,1); producción Math.random, tests makeRng(seed))
makeRng(seed) → rng                                      // determinista (mulberry32)
randInt(min, max, rng) → entero en [min, max]
jitter({x,y}, maxPx, rng) → {x,y}                        // |dx|,|dy| ≤ maxPx
// target-resolver.js — geometría pura, sin política (requiere ./scaling y ./humanize)
toTap({source, anchor, baseRes, deviceRes, jitterPx, tapDurationMs, rng}) → {point:{x,y}, durationMs}
  // 'template': anchor en px nativos → jitter(anchor), sin escalar
  // 'fallback': anchor en baseResolution → jitter(scalePoint(anchor, baseRes, deviceRes))
  // durationMs = randInt(tapDurationMs.min, tapDurationMs.max, rng)
// config-validate.js
validate(settings, targets) → {ok: true} | {ok: false, errors: string[]}
  // formas estáticas: 3 stops presentes y > 0; baseResolution > 0; dryRun boolean; por target: 0 < threshold ≤ 1,
  // region = 4 números ≥ 0 dentro de baseResolution, template termina en '@<W>x<H>.png', fallback {x,y números, enabled boolean},
  // cooldownMs > 0 si está presente
effective(settings, target, task) → cfg                  // merge por capas; lanza con la lista de errores
  // invariantes sobre valores reales: fallbackAfterMisses < stops.maxConsecutiveMisses; verify ∈ {'target-gone','none'}; task.targetId = id
  // cfg: {template, region, threshold, fallback:{enabled,x,y}, fallbackAfterMisses, verify, stops, cooldownMs, scanIntervalMs, fallbackVerify}
// task-machine.js — reducer puro dueño de la política; el runner ejecuta las acciones
init(cfg, now) → state
  // state: {phase:'SCAN'|'COOLDOWN'|'DONE', taps, misses, startedAt, noise:number[],
  //         pendingSource:null|'template'|'fallback', lastVerify:null|{ok, reason}, stop:null|{reason}}
step(state, event, now) → {state, actions}               // no muta `state` (los tests lo congelan)
  // event: {type:'FRAME', match:{point,similarity}|null, diff:number|null} | {type:'TICK'}   // TICK = frame perdido, sin observación
  //   diff = fracción [0,1] de píxeles de region distintos vs el frame anterior; null si no hay anterior o el fallback está deshabilitado
  // hit = match && match.similarity >= cfg.threshold
  // fallbackNow = !hit && cfg.fallback.enabled && misses >= cfg.fallbackAfterMisses
  // actions: {type:'TAP', source:'template'|'fallback', anchor:{x,y}} | {type:'SLEEP', ms} | {type:'STOP', reason}
  //   anchor: match.point (px nativos) para template; cfg.fallback {x,y} (baseResolution) para fallback
```

Reglas de la máquina (sección A del spec), en orden de evaluación dentro de `step`:

1. Stops en **todo** evento: `now - startedAt ≥ maxRuntimeMs` → STOP
   `'maxRuntimeMs'`; `misses ≥ maxConsecutiveMisses` → STOP
   `'maxConsecutiveMisses'`; `taps ≥ maxTaps` → STOP `'maxTaps'`. `phase` pasa
   a DONE; DONE absorbe eventos sin acciones.
2. TICK → solo `SLEEP scanIntervalMs`; `misses` y `noise` intactos (en
   COOLDOWN sigue esperando una observación).
3. SCAN + `hit` → `misses = 0`. SCAN + (`hit` || `fallbackNow`) → `taps++`,
   actions `[TAP{source, anchor}, SLEEP cooldownMs]`; con verify `'none'` sigue
   en SCAN sin pendiente; si no, `pendingSource = source` y `phase = COOLDOWN`.
   Un tap de fallback **no** toca `misses`.
4. SCAN sin tap → `misses++`; si `diff != null` → push a `noise` (ventana
   `window`); action `SLEEP scanIntervalMs`.
5. COOLDOWN + FRAME = verify de `pendingSource`. Template: ok ⇔ `!hit`
   (`reason` `'gone'` | `'visible'`). Fallback: `baseline = noise.length ≥
   minSamples ? max(noise) : null`; ok ⇔ `diff > noiseFactor * baseline`
   (`'diff'`); ok:false con `'no-baseline'`, `'no-diff'` (no hay medida que
   comparar), `'noise-saturated'` (`noiseFactor*baseline ≥ 1`) o
   `'below-noise'` (hay medida y no supera el listón) — **Job 5** separó estos
   dos últimos, que el contrato original juntaba bajo `'no-diff'`: el tuning
   del Job 7 arregla el primero con el ritmo de captura y el segundo con
   `noiseFactor`, y con un solo `reason` el log no permite saber cuál toca. ok → `misses = 0`; !ok →
   `misses++`. `lastVerify = {ok, reason}`, `phase = SCAN`, action
   `SLEEP scanIntervalMs`. El frame de verify no alimenta `noise`.

Refinamientos respecto al spec: FOUND/TAP/VERIFY son transiciones de duración
cero dentro de un solo `step`; TIMEOUT es `DONE` con `stop.reason =
'maxRuntimeMs'`; los tres casos «no verificable» son verify `ok:false` con su
`reason`; el ruido base solo se mide cuando el fallback está habilitado (la
premisa «lo mide gratis» del spec no cuenta con que AutoJS6 no tiene API de
similitud: el diff cuesta una llamada Java por frame).

**Adaptadores** (`src/autojs/`, los únicos con globals; en Node solo
ejecutables con `test/mocks/autojs-globals.js`):

```js
// env.js
ensureReady({toast, log}) → {deviceRes:{width,height}} | null
  // auto.waitFor(); !images.requestScreenCapture() → toast + null, sin reintento; deviceRes de device.width/height
// screen.js
createScreen({log}) → {
  capture() → Image|null,                      // images.captureScreen(); null = frame perdido
  match(img, target, region) → {point:{x,y}, similarity}|null,
    // siempre el mejor candidato del motor: matchTemplate(img, tpl, {threshold: FLOOR interno, region, max: 1});
    // la doc lo lista como best(): comprobar propiedad vs método; sin candidato → null; el umbral del target lo aplica la máquina
    // plantillas: images.read(target.template) cacheadas por ruta; null → error «plantilla ausente»; `region` llega escalada
  regionDiff(prev, img, region) → number|null, // una llamada Java por imagen (img.getBitmap().getPixels sobre images.clip, o images.pixels
                                               // si la doc la documenta) y comparar arrays con stride; nunca img.pixel(x, y) por muestra; null si prev == null
  release() }                                  // recycle() de cada plantilla UNA vez; jamás de un frame de captureScreen()
// tapper.js — objeto plano, sin factory
module.exports = { tap({point, durationMs}) }  // press(Math.round(x), Math.round(y), durationMs)
```

**Runner** (`src/runner.js`, todo inyectado, no requiere nada):

```js
createRunner({machine, toTap, cfg, regionDev, baseRes, deviceRes, settings, screen, tapper, clock:{now}, sleep, log, rng, isCancelled})
  → { run() → {taps, misses, stop:{reason}, elapsedMs} }
// main.js calcula cfg (effective) y regionDev (scaleRect) una vez
// bucle: frame = screen.capture(); sin frame → step(TICK)
//        con frame: match = screen.match(frame, target, regionDev);
//                   target = {template: cfg.template}, construido UNA vez al crear el runner (Job 5): pasarle `cfg`
//                   entero cuela hoy (el merge plano arrastra `template`) pero el acoplamiento solo fallaria en el movil
//                   diff = cfg.fallback.enabled ? screen.regionDiff(prev, frame, regionDev) : null; prev = cfg.fallback.enabled ? frame : null;
//                   step(FRAME{match, diff})
//        TAP → tap = toTap({source, anchor, baseRes, deviceRes, jitterPx, tapDurationMs, rng}); settings.dryRun ? log(tap) : tapper.tap(tap)
//        SLEEP → sleep(ms); STOP → salir; isCancelled() → STOP 'user'
// log solo en frames con match != null (similarity que tunear), TAP/STOP o cambio de lastVerify; latido cada settings.logEveryFrames
```

Norma de sintaxis en `src/` (Rhino): ES5 + `let/const`, arrow functions y
template strings; **prohibido** `??`, `?.`, spread/rest `...`, `async/await`,
`class`, `import/export`. `test/rhino-compat.test.js` (Job 0) lo comprueba por
grep. Los tests corren en Node 22.

## Notas de contrato resueltas (Job 5, integración)

Los cuatro streams dejaron abiertas siete notas de «este contrato no encaja del
todo». El job de integración es el sitio previsto para cerrarlas: aquí están
resueltas, con el commit que las toca cuando hubo cambio de código.

1. **El id del target entra por `target.id`** (#19) — ratificado. El
   composition root llama
   `effective(settings, Object.assign({id: id}, targets[id]), task)`. La
   alternativa `effective(settings, targets, taskId)` se descarta: obligaría a
   `effective` a conocer la forma del registro, y sus tres argumentos dejarían
   de ser las tres capas del merge que resuelve.
2. **`cfg` es un superconjunto del contrato** (#19) — ratificado, no se recorta.
   El merge plano arrastra `baseResolution`, `tapDurationMs`, `jitterPx`,
   `dryRun`, `logEveryFrames` y `targetId` además de las claves que el contrato
   lista (todas presentes y con su valor). Recortarlo exigiría una lista blanca
   que habría que editar con cada setting nuevo, y `targetId` se usa en el log.
   A cambio, nadie debe depender de los extras: ver la nota 4.
3. **`cfg` viaja dentro del state** (#20) — ratificado. `init(cfg, now)` lo
   guarda y `step(state, event, now)` solo lo lee, así que la firma del
   contrato se cumple y el state sigue siendo congelable. `createMachine(cfg)`
   cambiaría la forma del módulo a cambio de nada: el runner inyecta un único
   módulo-máquina, no una instancia por tarea.
4. **El runner pasaba `cfg` como `target` a `screen.match`** (#20) — corregido.
   Descriptor `{template: cfg.template}` construido una vez, y error inmediato
   si falta la plantilla. Era el único acoplamiento que solo habría fallado en
   el móvil.
5. **Las entradas de log son objetos con `kind`** (#20) — mandan los objetos
   (`'match'|'tap'|'verify'|'stop'|'heartbeat'`); el `log(tap)` del contrato del
   runner era taquigrafía. `main.js` es quien los formatea, y por eso cambiar el
   destino del log (consola, fichero, telemetría) no toca el bucle.
6. **`no-diff` cubría dos casos** (#20) — separado en `no-diff` (no hay medida)
   y `below-noise` (la hay y no supera el listón); ver la regla 5. El tuning del
   Job 7 los arregla con parámetros distintos.
7. **Riesgos de Stream D** (#21) — abiertos a propósito, no son de este job:
   `getBitmap()` sobre `ImageWrapper` está tomado del plan y no de la doc
   (página incompleta), `regionDiff` devuelve `null` también con región vacía o
   fuera de la imagen (la máquina ya lo trata como «sin observación»), y el
   global `java` está falseado en los mocks. Los tres se validan en el móvil
   (Job 7), no en Node.

Además, un hallazgo de la review de integración: `effective()` copiaba las
claves anidadas de una sola capa (`fallback` del target, el resto de settings),
así que un override declarado en otra capa se perdía en silencio. Corregido: las
cinco se mezclan `settings ⊕ target ⊕ task` como las llanas, **con una
excepción**: `fallback.enabled` solo puede venir del target, y declararlo en
otra capa es error, no un valor ignorado. Antes del merge uniforme esa
salvaguarda estaba garantizada por construcción (el `fallback` salía solo del
target) y generalizar sin más habría dejado que una task —generada por
`add-tap-task` o grabada con `overlay-config-mode`— encendiera el tap a ciegas
sin pasar por la calibración. Las coordenadas del fallback viven en el target,
así que el permiso para usarlas vive donde ellas.

## Tareas

TF = test-first (`/flywheel-work`). Cada tarea = 1 commit atómico con su check
en verde. **Route** = el tier de modelo/esfuerzo al que `/flywheel-work` ejecuta
la tarea (P27, flywheel 0.39.0); los tiers los define
`.claude/flywheel/bin/route-tiers.txt` y la rúbrica de a cuál va cada tarea vive
en el skill `flywheel-plan` §Routing — aquí no se repite.

| Tier | Route | Tareas |
| --- | --- | --- |
| T1 mecánica | `haiku/low+delegate` | 0.1, 0.3, A4, B7, C3, D0, D5, D6 |
| T2 por defecto | `sonnet/medium` | 0.2, A1, A2, A3, B1, B2, B3, B5, C1, C2, C4, D1, D2, D4, E1, E3, E5 |
| T2, esfuerzo alto | `sonnet/high` | B6, D3 |
| T3 juicio | `opus/high` | B4, E2, E4, Job 6 |

El paso más arriesgado corre en el tier de arriba: **B4**, por el motivo que da
§Ficheros, dependencias y riesgo. `sonnet/high` no es un tier: es subir el
esfuerzo dentro del T2 donde el *check* es sutil (B6 encadena la máquina real
con los dobles; D3 vigila que ningún frame se recicle), no donde el código es
largo.

Este plan mantiene sus tablas y sus ids (A1, B4, D3…) en vez del bloque
`### T<n>` que fija el skill: los ids los citan las ocho issues, los prompts de
job ya publicados y §Salvaguardas, y renumerarlos rompería contratos que las
sesiones hijas tienen prohibido tocar. Coste asumido: `plan-route.sh` no puede
lintar este fichero (sale con exit 2, «no task blocks found»). El siguiente plan
que se escriba de cero nace ya en formato bloque.

### Job 0 — cimientos (1 sesión, secuencial; bloquea Jobs 1–4)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| 0.1 | `haiku/low+delegate` | Spec `Status:` → `in work — plan aprobado <fecha>; siguiente: Jobs 1–4 (#6 #7 #8 #9)` | `close-loot-bag.md` | `grep -q 'plan aprobado' .claude/flywheel/specs/close-loot-bag.md` | — |
| 0.2 | `sonnet/medium` | `run-tests.sh` = `cd` al repo + `exec node --test test/*.test.js` (en Node 22 `node --test test/` falla y trataría `test/mocks/*` como tests — comprobado 2026-09-08) + `test/rhino-compat.test.js` (grep de la sintaxis prohibida sobre `src/**/*.js`; pasa con `src/` vacío) | `run-tests.sh`, `test/rhino-compat.test.js` | `bash run-tests.sh` exit 0 y su TAP solo lista `*.test.js` | TF |
| 0.3 | `haiku/low+delegate` | PR a `main` con `Closes #4`; al mergear, comentar en el epic que Jobs 1–4 quedan desbloqueados | — | PR mergeado | — |

### Job 1 — Stream A: geometría (`src/core/scaling.js`, `humanize.js`, `target-resolver.js`)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| A1 | `sonnet/medium` | `scalePoint`/`scaleRect`: identidad a misma res; 1080x2400→720x1600 escala por eje y redondea; lanza con dimensión ≤ 0 | `src/core/scaling.js`, `test/scaling.test.js` | `node --test test/scaling.test.js` | TF |
| A2 | `sonnet/medium` | `makeRng(seed)` determinista; `randInt` inclusivo (rng=0 → min, rng→1⁻ → max); `jitter` acotado por `maxPx` | `src/core/humanize.js`, `test/humanize.test.js` | `node --test test/humanize.test.js` | TF |
| A3 | `sonnet/medium` | `toTap` según contrato: template sin escalar + jitter acotado; fallback escalado + jitter; `durationMs ∈ [min,max]`; determinista con `makeRng` | `src/core/target-resolver.js`, `test/target-resolver.test.js` | `node --test test/target-resolver.test.js` | TF |
| A4 | `haiku/low+delegate` | Suite verde; PR con `Closes #6` | — | `bash run-tests.sh` exit 0 | — |

### Job 2 — Stream B: máquina de estados + runner — el paso automatizable más arriesgado

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| B1 | `sonnet/medium` | `init` + reglas 1–2: los 3 STOP con su `reason`, DONE absorbe eventos, TICK solo duerme | `src/core/task-machine.js`, `test/task-machine.test.js` | `node --test test/task-machine.test.js` | TF |
| B2 | `sonnet/medium` | Reglas 3–4: hit → `misses = 0` + TAP template; `fallbackNow` → TAP fallback sin tocar `misses`; fallback deshabilitado → nunca TAP fallback aunque `misses ≥ N`; verify `'none'` → sin COOLDOWN; miss → `misses++` + ruido en ventana acotada | ídem | ídem | TF |
| B3 | `sonnet/medium` | Regla 5 template: `gone` / `visible` | ídem | ídem | TF |
| B4 | `opus/high` | Regla 5 fallback: casos baseline alto / bajo / null, diff null, `factor·baseline ≥ 1` → cada `reason`; el frame de verify no alimenta `noise` | ídem | ídem | TF |
| B5 | `sonnet/medium` | Pureza (`Object.freeze` recursivo) + guion `[miss, miss, hit, gone]` → exactamente 1 TAP | ídem | ídem | TF |
| B6 | `sonnet/high` | `runner.js` con la máquina REAL y `toTap`/`screen`/`tapper` falsos: guion `[null, null, hit, gone, null…]` → 1 `tapper.tap`; `dryRun` → `tapper.tap` nunca llamado y el log lleva el tap; frame null → TICK (no cuenta miss; para por `maxRuntimeMs` con reloj falso); `isCancelled` → stop `'user'`; fallback deshabilitado → `regionDiff` nunca llamado; log solo con candidato/TAP/STOP + latido | `src/runner.js`, `test/runner.test.js` | `node --test test/runner.test.js` | TF |
| B7 | `haiku/low+delegate` | Suite verde; PR con `Closes #7` | — | `bash run-tests.sh` exit 0 | — |

### Job 3 — Stream C: configuración (`src/config/*`, `src/core/config-validate.js`)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| C1 | `sonnet/medium` | `validate`: config válida → ok; un test por invariante estática con su mensaje | `src/core/config-validate.js`, `test/config-validate.test.js` | `node --test test/config-validate.test.js` | TF |
| C2 | `sonnet/medium` | `effective`: merge por capas (`task.stops` y `target.cooldownMs` pisan defaults); `task.stops.maxConsecutiveMisses` por debajo del fallback → error; verify desconocido → error; `targetId` ≠ id → error | ídem | ídem | TF |
| C3 | `haiku/low+delegate` | `settings.js` (defaults del contrato) + `targets.js` (`close-loot-bag`, coords placeholder marcadas, `fallback.enabled: false`) + DATA.md: registro task `{targetId, verify, stops?}` en `src/tasks/<id>.js` | `src/config/settings.js`, `src/config/targets.js`, `.claude/flywheel/DATA.md` | `node -e 'require("./src/config/settings");require("./src/config/targets")'` exit 0 | — |
| C4 | `sonnet/medium` | Test de salvaguardas sobre la config real: `validate(settings, targets).ok`, `dryRun === true`, cada `fallback.enabled === false`, 3 stops > 0; suite verde; PR con `Closes #8` | `test/config.test.js` | `bash run-tests.sh` exit 0 | TF |

### Job 4 — Stream D: adaptadores AutoJS6 + ficheros de dispositivo (`src/autojs/*`, `test/mocks/`, `docs/DEVICE-SETUP.md`, `project.json`, `assets/templates/README.md`)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| D0 | `haiku/low+delegate` | `project.json` (name, `main: "main.js"`, versionName/versionCode, packageName; sin exclusión de directorios: la doc no documenta el campo y `test/` en el móvil es inocuo) + `assets/templates/README.md` (convención `<id>@<WxH>.png`, recorte desde captura nativa sin reescalar) | `project.json`, `assets/templates/README.md` | `node -e 'JSON.parse(require("fs").readFileSync("project.json","utf8"))'` exit 0; `test -f assets/templates/README.md` | — |
| D1 | `sonnet/medium` | `test/mocks/autojs-globals.js`: `install(overrides) → spies` / `uninstall()` sobre `globalThis` (`images.{requestScreenCapture,captureScreen,read,matchTemplate,clip}`, `press`, `auto.waitFor`, `device.{width,height}`, `toast`, `sleep`); imágenes falsas `{width,height,getBitmap().getPixels(…),recycle(),recycled}` | `test/mocks/autojs-globals.js` | requerible desde un test; no es `*.test.js` | — |
| D2 | `sonnet/medium` | `env.js`: `waitFor` invocado; captura denegada → toast + `null` sin reintento; concedida → deviceRes | `src/autojs/env.js`, `test/autojs-env.test.js` | `node --test test/autojs-env.test.js` | TF |
| D3 | `sonnet/high` | `screen.js` según contrato: `match` devuelve el mejor candidato o null; PNG ausente → error; `images.read` una vez por plantilla; `release` recicla cada plantilla una vez y jamás un frame; `capture` propaga null | `src/autojs/screen.js`, `test/autojs-screen.test.js` | `node --test test/autojs-screen.test.js` | TF |
| D4 | `sonnet/medium` | `regionDiff`: idénticas → 0; opuestas → 1; sin frame previo → null; una llamada Java por imagen | ídem | ídem | TF |
| D5 | `haiku/low+delegate` | `tapper.js`: objeto `{tap}` → `press(round(x), round(y), durationMs)` | `src/autojs/tapper.js` | `node --check src/autojs/tapper.js` exit 0 | — |
| D6 | `haiku/low+delegate` | `docs/DEVICE-SETUP.md`: instalar AutoJS6, accesibilidad, permiso de captura, copiar el proyecto, primer arranque en `dryRun`, primer tap real fuera del juego, leer el log de similarity para fijar el threshold; suite verde; PR con `Closes #9` | `docs/DEVICE-SETUP.md` | `test -f docs/DEVICE-SETUP.md`; `bash run-tests.sh` exit 0 | — |

### Job 5 — integración (1 sesión; requiere los PRs de Jobs 1–4 mergeados)

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| E1 | `sonnet/medium` | Caso compuesto en `test/runner.test.js`: máquina, `toTap` y `effective` REALES con pantalla falsa `[null, null, hit, null, null…]` → exactamente 1 `tapper.tap`, `summary.taps === 1`, stop `'maxConsecutiveMisses'` con stops de test | `test/runner.test.js` | `node --test test/runner.test.js` | TF |
| E2 | `opus/high` | `src/tasks/close-loot-bag.js` + `main.js` (composition root): `validate` ko → toast + salida; `ensureReady` null → salida; `effective` + `scaleRect` una vez; `try/finally` con `screen.release()`; resumen final por toast/log | `src/tasks/close-loot-bag.js`, `main.js` | `node --check` de ambos (uno por invocación) exit 0 | — |
| E3 | `sonnet/medium` | `/flywheel-verify close-loot-bag` | — | métrica del spec PASS con evidencia | — |
| E4 | `opus/high` | `/flywheel-review` | — | sin Critical/High abiertos | — |
| E5 | `sonnet/medium` | `/flywheel-compound` + README «Estado» + `docs/BACKLOG.md` + spec `Status:` → siguiente `/flywheel-process add-tap-task`; PR con `Closes #5`; comentar en el epic que Jobs 6, 7 y el plan de #13 quedan desbloqueados | `LEARNINGS.md`, `README.md`, `docs/BACKLOG.md`, spec | push OK | — |

### Job 6 — pilar 2: contrato `add-tap-task` (tras Job 5)

Route: `opus/high` — diseñar un contrato es el trabajo de juicio del pilar 2.

`/flywheel-process add-tap-task` — la regla «Añadir automatización» de
`CLAUDE.md` §Convenciones como contrato. Check: el contrato existe, un
`/flywheel-run add-tap-task` sobre un target de prueba produce los 4 artefactos
y `bash run-tests.sh` sigue verde. PR con `Closes #10`.

### Job 7 — dispositivo (owner + móvil; tras Job 5; no automatizable)

1. Smoke test en `dryRun`: requires bajo Rhino, permiso de captura, gestos
   aceptados por el juego — el paso más arriesgado de todo el spec.
2. Plantilla real `assets/templates/close-loot-bag@<WxH>.png`; `region` y
   coords de fallback reales en `targets.js` (commit = write aterrizado).
3. Tuning de `threshold` con el log de similarity; e2e cerrando la bolsa; solo
   entonces valorar `fallback.enabled: true`.
4. `/flywheel-compound` con lo aprendido (`evidence=` el log real).

## Ficheros, dependencias y riesgo

Nuevos: los de la sección S del spec + `test/<módulo>.test.js` por módulo,
`test/mocks/autojs-globals.js`, `test/rhino-compat.test.js`, `test/config.test.js`.
Modificados: spec `Status:`, `DATA.md` (registro task), `docs/BACKLOG.md`,
`README.md` (Job 5). Dependencias externas: **ninguna** (Node ≥ 22; AutoJS6 en
el móvil).

Paso más arriesgado automatizable: **B4** (verify de fallback contra ruido) —
una desigualdad al revés lo deja fail-open. Mitigación: tabla de casos con
baseline alto/bajo/null y `fallback.enabled: false` por defecto, fijado como
test en C4. Más arriesgado global: Job 7.1 — no se des-riesga en desktop; por
eso `dryRun: true` por defecto.

## Salvaguardas del spec → dónde las cubre el plan

| Salvaguarda | Cobertura |
| --- | --- |
| `dryRun: true` por defecto; primer tap real fuera del juego | C3 default + C4 test; B6 (dryRun no pulsa); D6 y Job 7.1 |
| Stops siempre activos; `fallbackAfterMisses < maxConsecutiveMisses` | B1 (3 STOP en todo evento), C2 con valores reales, C4 sobre la config real |
| Fallback deshabilitado por defecto | C3 + C4 test; B2 (deshabilitado → nunca TAP fallback) |
| Plantillas `@WxH` no cubren cambios de escala | convención en D0 + nombre validado en C1; Job 7.1 lo valida en dispositivo |
| Denegación de captura → toast + salida limpia, sin reintento | D2 test; E2 salida en `main.js` |
| Memoria: reciclar plantillas, jamás el frame | D3 test (`release` una vez por plantilla; cero `recycle` sobre frames); runner solo retiene `prev` con fallback habilitado |
| Sin secretos ni red | cero dependencias y cero fetch; E4 lo confirma |
| Idempotencia por target-id (DATA.md) | Job 6 contrato; C4 (un objeto por id) |

## Issues

Epic #3; Job 0 #4 · Job 1 #6 · Job 2 #7 · Job 3 #8 · Job 4 #9 · Job 5 #5 ·
Job 6 #10 · Job 7 #11. Cada issue lleva sus ficheros propios, el DoD y el
prompt de su sesión; las tareas viven solo aquí.
