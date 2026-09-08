# Plan: close-loot-bag — implementación en streams paralelos

Spec: `close-loot-bag.md` (signed 2026-09-07). **Estado del plan:** borrador
2026-09-08 — pendiente de aprobación del owner. Aprobar = mergear la rama del
plan a `main` y arrancar el Job 0; el Job 0 cambia esta línea a
`aprobado <fecha>` en su primer commit. Sin aprobación no se escribe código.

## Cómo se divide (y por qué)

La regla del spec «solo `main.js` hace `require()` entre directorios» hace de
cada directorio una unidad aislable: `src/core/*` solo requiere hermanos,
`src/autojs/*` solo toca globals AutoJS6 y `src/runner.js` recibe **todo**
inyectado (máquina, resolver, adaptadores). Resultado: 4 streams con ficheros
disjuntos que se desarrollan en sesiones distintas sin conflictos de merge, un
job de cimientos antes y uno de integración después.

```
Job 0 cimientos ──► Job 1 · Stream A  core geometría (scaling, humanize, resolver) ─┐
                    Job 2 · Stream B  core task-machine                             ├──► Job 5 integración ──► Job 6 pilar 2 (add-tap-task)
                    Job 3 · Stream C  config + config-validate                      │    runner + main + verify   Job 7 dispositivo (owner)
                    Job 4 · Stream D  adaptadores AutoJS6 + mocks + DEVICE-SETUP  ──┘
```

Regla de oro por sesión: **tocar solo los ficheros de la columna «Ficheros» de
su job**. Si un contrato de abajo no encaja, no lo cambies: anótalo en el PR y
se resuelve en el Job 5. Cada job parte de `main` con el Job 0 mergeado, PR
pequeño a `main`; el Job 5 arranca con los 4 PRs de los streams mergeados.

## Contratos entre streams (fijos — cambiarlos exige editar este plan)

Schema canónico en `.claude/flywheel/DATA.md`; aquí los defaults y lo que los
demás módulos leen. Todas las coords de `targets.js` (`region`, `fallback`)
están en `baseResolution`; los puntos de match llegan en px nativos del
dispositivo y **nunca** se escalan.

```js
// src/config/settings.js
{ baseResolution: {width: 1080, height: 2400},
  scanIntervalMs: 400, cooldownMs: 800, matchFloor: 0.5,
  tapDurationMs: {min: 60, max: 140}, jitterPx: 3, dryRun: true,
  stops: {maxRuntimeMs: 600000, maxTaps: 50, maxConsecutiveMisses: 30},
  fallbackAfterMisses: 8,
  fallbackVerify: {noiseFactor: 3, minSamples: 3, window: 8} }
// src/config/targets.js
{ 'close-loot-bag': { template: 'assets/templates/close-loot-bag@1080x2400.png',
    region: [x, y, w, h], threshold: 0.85, cooldownMs: 800,
    fallback: {x, y, enabled: false} /* , fallbackAfterMisses: n (override) */ } }
```

Módulos puros (`src/core/`, requieren solo hermanos, cero globals):

```js
// scaling.js
scalePoint({x,y}, baseRes, deviceRes) → {x,y}          // redondeo a entero; lanza si alguna dimensión ≤ 0
scaleRect([x,y,w,h], baseRes, deviceRes) → [x,y,w,h]
// humanize.js  (rng: () → [0,1); producción Math.random, tests makeRng(seed))
makeRng(seed) → rng                                      // determinista (mulberry32)
randInt(min, max, rng) → entero en [min, max]
jitter({x,y}, maxPx, rng) → {x,y}                        // |dx|,|dy| ≤ maxPx
// target-resolver.js  (requiere ./scaling y ./humanize)
resolve({match, target, misses, fallbackAfterMisses, baseRes, deviceRes, tapDurationMs, jitterPx, rng})
  → null | {point:{x,y}, source:'template'|'fallback', durationMs, similarity}
  // match: {point, similarity}|null — candidato del adaptador por encima de matchFloor
  // template-hit: match && match.similarity >= target.threshold → point = jitter(match.point) SIN escalar
  // fallback: sin template-hit && target.fallback.enabled && misses >= fallbackAfterMisses
  //           → point = jitter(scalePoint(target.fallback, baseRes, deviceRes))
  // si no → null. durationMs = randInt(tapDurationMs.min, tapDurationMs.max, rng)
// config-validate.js
validate(settings, targets) → {ok: true} | {ok: false, errors: string[]}
  // invariantes: 3 stops presentes y > 0; baseResolution > 0; dryRun boolean; por target:
  // (target.fallbackAfterMisses o settings.fallbackAfterMisses) < stops.maxConsecutiveMisses,
  // 0 < threshold ≤ 1, matchFloor ≤ threshold, region = 4 números ≥ 0 dentro de baseResolution,
  // template termina en '@<W>x<H>.png', fallback {x,y números, enabled boolean}, cooldownMs > 0
// task-machine.js  (reducer puro; el runner ejecuta las acciones)
init(cfg, now) → state
  // cfg: {stops, cooldownMs, scanIntervalMs, fallbackVerify:{noiseFactor, minSamples, window}}
  // state: {phase:'SCAN'|'COOLDOWN'|'DONE', taps, misses, startedAt, noise:number[],
  //         pending:null|{source}, lastVerify:null|'ok'|'fail'|'unverifiable', stop:null|{reason}}
step(state, event, now) → {state, actions}               // no muta `state` (los tests lo congelan)
  // event: {type:'FRAME', resolved: null|{point,source,durationMs}, matched: boolean, diff: number|null}
  //   matched = resolved && resolved.source === 'template'
  //   diff = fracción [0,1] de píxeles de region distintos vs el frame anterior; null sin anterior
  // actions: {type:'TAP', point, durationMs, source} | {type:'SLEEP', ms} | {type:'STOP', reason}
```

Reglas de la máquina (sección A del spec), en orden de evaluación dentro de `step`:

1. Stops al inicio de cada FRAME: `now - startedAt ≥ maxRuntimeMs` → STOP
   `'maxRuntimeMs'`; `misses ≥ maxConsecutiveMisses` → STOP
   `'maxConsecutiveMisses'`; `taps ≥ maxTaps` → STOP `'maxTaps'`. `phase` pasa
   a DONE; DONE absorbe eventos sin acciones.
2. SCAN + `matched` → `misses = 0` (un hit resetea, se tapee o no).
3. SCAN + `resolved` → `taps++`, `pending = {source}`, `phase = COOLDOWN`,
   actions `[TAP, SLEEP cooldownMs]`. Un tap de fallback **no** toca `misses`.
4. SCAN sin `resolved` → `misses++`; si `diff != null` → push a `noise`
   (ventana `window`); action `SLEEP scanIntervalMs`.
5. COOLDOWN + FRAME = verify del tap pendiente. Template: ok ⇔ `!matched`.
   Fallback: `baseline = noise.length ≥ minSamples ? max(noise) : null`;
   `unverifiable` si `baseline == null || diff == null || noiseFactor*baseline ≥ 1`;
   ok ⇔ `diff > noiseFactor * baseline`. ok → `misses = 0`; fail/unverifiable →
   `misses++`. `lastVerify` refleja el resultado, `phase = SCAN`, action
   `SLEEP scanIntervalMs`. El frame de verify no alimenta `noise`.

Refinamiento respecto al spec: FOUND/TAP/VERIFY son transiciones de duración
cero dentro de un solo `step`, no fases persistidas; TIMEOUT es `DONE` con
`stop.reason = 'maxRuntimeMs'`. Mismo comportamiento, menos estados que testear.

Adaptadores (`src/autojs/`, los únicos con globals; en Node solo ejecutables
con `test/mocks/autojs-globals.js`):

```js
// env.js
ensureReady({toast, log}) → {deviceRes:{width,height}} | null
  // auto.waitFor(); !images.requestScreenCapture() → toast + null, sin reintento; deviceRes de device.width/height
// screen.js
createScreen({matchFloor, log}) → {
  capture() → Image|null,                      // images.captureScreen(); null = frame perdido
  match(img, target, region) → {point:{x,y}, similarity}|null,
    // images.matchTemplate(img, tpl, {threshold: matchFloor, region, max: 1}) → mejor match (la doc lo lista como best(); comprobar propiedad vs método); sin match → null
    // images.read devuelve null si falta el PNG → error claro «plantilla ausente», nunca seguir sin plantilla
    // plantillas: images.read(target.template) cacheadas por ruta; `region` llega ya escalada a deviceRes
  regionDiff(prev, img, region) → number|null, // fracción de píxeles muestreados (stride) distintos vía img.pixel(x, y); null si prev == null. La doc no tiene API de similitud de imágenes
  release() }                                  // recycle() de cada plantilla cacheada UNA vez; jamás de un frame de captureScreen()
// tapper.js
createTapper() → { tap({point, durationMs}) }  // press(Math.round(x), Math.round(y), durationMs)
```

Runner (`src/runner.js`, todo inyectado, no requiere nada) y task:

```js
createRunner({machine, resolve, settings, target, task, deviceRes, screen, tapper, clock:{now}, sleep, log, rng})
  → { run() → {taps, misses, stop:{reason}, elapsedMs} }
// regionDev = scaleRect(target.region) una vez; fallbackAfterMisses = override del target o settings
// bucle: frame = screen.capture(); match = frame && screen.match(frame, target, regionDev);
//        diff = screen.regionDiff(prev, frame, regionDev); resolved = resolve({...});
//        {state, actions} = machine.step(state, {type:'FRAME', resolved, matched, diff}, clock.now())
//        frame null → FRAME sin match (cuenta como miss: el bucle nunca queda sin cota)
//        TAP → settings.dryRun ? log('dry-run tap …') : tapper.tap(…); SLEEP → sleep(ms); STOP → salir
//        log por frame: similarity, misses, taps, phase — es el log de tuning del threshold
// src/tasks/close-loot-bag.js — objeto plano {targetId: 'close-loot-bag', verify: 'target-gone', stops: {}}
//        (stops = overrides opcionales que el runner mezcla con settings.stops)
```

Norma de sintaxis en `src/` (Rhino): ES5 + `let/const`, arrow functions y
template strings; **prohibido** `??`, `?.`, spread/rest `...`, `async/await`,
`class`, `import/export`. `test/rhino-compat.test.js` (Job 0) lo comprueba por
grep. Los tests corren en Node 22 y pueden usar cualquier sintaxis.

## Tareas

TF = test-first: el inner loop de `/flywheel-work` aplica (test rojo → mínimo →
verde). Cada tarea = 1 commit atómico con su check en verde.

### Job 0 — cimientos (1 sesión, secuencial; bloquea Jobs 1–4)

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| 0.1 | Marcar este plan `aprobado <fecha>`; spec `Status:` → `in work` | `close-loot-bag.plan.md`, `close-loot-bag.md` | `grep -q 'Estado del plan:\*\* aprobado' .claude/flywheel/specs/close-loot-bag.plan.md` | — |
| 0.2 | `run-tests.sh` = `cd` al repo + `exec node --test test/*.test.js` (en Node 22 `node --test test/` falla y trataría `test/mocks/*` como tests — comprobado 2026-09-08) + `test/rhino-compat.test.js` (grep de la sintaxis prohibida sobre `src/**/*.js`; pasa con `src/` vacío) | `run-tests.sh`, `test/rhino-compat.test.js` | `bash run-tests.sh` exit 0 y su salida TAP solo lista `*.test.js` | TF |
| 0.3 | `project.json` (name, `main: "main.js"`, versionName/versionCode, packageName, exclusión de `test .claude .git docs` solo si la doc documenta un campo para ello — la consultada el 2026-09-08 solo muestra name/main/versionName/versionCode/packageName/launchConfig; si no existe, omitirlo: `test/` en el móvil es inocuo) + `main.js` stub que solo hace `toast('not wired')` | `project.json`, `main.js` | `node --check main.js` exit 0 y `node -e 'JSON.parse(require("fs").readFileSync("project.json","utf8"))'` exit 0 | — |
| 0.4 | `assets/templates/README.md`: convención `<id>@<WxH>.png`, recorte desde captura nativa ajustado al botón, sin reescalar, qué resolución anotar | `assets/templates/README.md` | `test -f assets/templates/README.md` | — |
| 0.5 | Gate: `.claude/flywheel/gate.sh` ya ejecuta `run-tests.sh` cuando existe — nada que cambiar, solo comprobar | — | `bash .claude/flywheel/gate.sh` exit 0 | — |
| 0.6 | PR a `main`; al mergear, comentar en el epic que los Jobs 1–4 quedan desbloqueados | — | PR mergeado | — |

### Job 1 — Stream A: geometría y resolución (`src/core/scaling.js`, `humanize.js`, `target-resolver.js`)

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| A1 | `scalePoint`/`scaleRect`: identidad a misma res; 1080x2400→720x1600 escala por eje y redondea; lanza con dimensión ≤ 0 | `src/core/scaling.js`, `test/scaling.test.js` | `node --test test/scaling.test.js` | TF |
| A2 | `makeRng(seed)` determinista; `randInt` inclusivo (rng=0 → min, rng→1⁻ → max); `jitter` acotado por `maxPx` | `src/core/humanize.js`, `test/humanize.test.js` | `node --test test/humanize.test.js` | TF |
| A3 | `resolve`: hit ≥ threshold → template con jitter y **sin** escalar; similarity < threshold → miss; fallback solo si `enabled && misses ≥ fallbackAfterMisses`; disabled → null aunque misses ≥ N; `durationMs ∈ [min,max]` | `src/core/target-resolver.js`, `test/target-resolver.test.js` | `node --test test/target-resolver.test.js` | TF |
| A4 | Suite completa verde + `node --check` de los 3 ficheros; PR | — | `bash run-tests.sh` exit 0 | — |

### Job 2 — Stream B: máquina de estados (`src/core/task-machine.js`) — el paso automatizable más arriesgado

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| B1 | `init` + regla 1: los 3 STOP con su `reason`; DONE absorbe eventos sin acciones | `src/core/task-machine.js`, `test/task-machine.test.js` | `node --test test/task-machine.test.js` | TF |
| B2 | Reglas 2–4: miss → `misses++` + muestra de ruido (ventana acotada) + SLEEP; hit → `misses = 0`; resolved → `[TAP, SLEEP cooldown]` + COOLDOWN; el tap de fallback no toca `misses` | ídem | ídem | TF |
| B3 | Regla 5 template: ok ⇔ `!matched`; fail → `misses++` | ídem | ídem | TF |
| B4 | Regla 5 fallback: baseline = max(noise) con ≥ minSamples; ok ⇔ `diff > factor*baseline`; `unverifiable` con baseline null / diff null / `factor*baseline ≥ 1` cuenta como miss; el frame de verify no alimenta noise | ídem | ídem | TF |
| B5 | Pureza (`Object.freeze` recursivo del estado en el test) + guion `[miss, miss, hit, gone]` → exactamente 1 TAP; PR | ídem | `bash run-tests.sh` exit 0 | TF |

### Job 3 — Stream C: configuración (`src/config/*`, `src/core/config-validate.js`)

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| C1 | `validate`: config válida → ok; un test por invariante violada con su mensaje | `src/core/config-validate.js`, `test/config-validate.test.js` | `node --test test/config-validate.test.js` | TF |
| C2 | `settings.js` con los defaults del contrato; `targets.js` con `close-loot-bag` (region y coords placeholder marcadas como tal, `fallback.enabled: false`) | `src/config/settings.js`, `src/config/targets.js` | `node -e 'require("./src/config/settings");require("./src/config/targets")'` exit 0 | — |
| C3 | Test de salvaguardas sobre la config real: `validate(settings, targets).ok`, `dryRun === true`, cada `fallback.enabled === false`, 3 stops > 0; PR | `test/config.test.js` | `bash run-tests.sh` exit 0 | TF |

### Job 4 — Stream D: adaptadores AutoJS6 + docs de dispositivo (`src/autojs/*`, `test/mocks/`, `docs/DEVICE-SETUP.md`)

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| D1 | `test/mocks/autojs-globals.js`: `install(overrides) → spies` / `uninstall()` sobre `globalThis` (`images.{requestScreenCapture,captureScreen,read,matchTemplate,clip,pixels}`, `press`, `auto.waitFor`, `device.{width,height}`, `toast`, `sleep`); imágenes falsas `{width,height,pixels,recycle(),recycled}` | `test/mocks/autojs-globals.js` | requerible desde un test; no es `*.test.js` | — |
| D2 | `env.js`: `waitFor` invocado; captura denegada → toast + `null` sin reintento; concedida → deviceRes | `src/autojs/env.js`, `test/autojs-env.test.js` | `node --test test/autojs-env.test.js` | TF |
| D3 | `screen.js`: `match` llama `matchTemplate(img, tpl, {threshold: matchFloor, region, max: 1})` y mapea el mejor match (la doc lo lista como `best()`: comprobar propiedad vs método; sin match → null); `images.read` una vez por plantilla (caché) y null → error «plantilla ausente»; `release` recicla cada plantilla una vez y nunca un frame; `capture` propaga null | `src/autojs/screen.js`, `test/autojs-screen.test.js` | `node --test test/autojs-screen.test.js` | TF |
| D4 | `regionDiff`: fracción de píxeles distintos muestreando con stride vía `img.pixel(x, y)` (la doc de AutoJS6 no tiene API de similitud de imágenes; comprobado 2026-09-08); null sin frame previo; idénticas → 0; opuestas → 1 | `src/autojs/screen.js`, `test/autojs-screen.test.js` | ídem | TF |
| D5 | `tapper.js`: `press(round(x), round(y), durationMs)` | `src/autojs/tapper.js`, `test/autojs-tapper.test.js` | `node --test test/autojs-tapper.test.js` | TF |
| D6 | `docs/DEVICE-SETUP.md`: instalar AutoJS6, accesibilidad, permiso de captura, copiar el proyecto, primer arranque en `dryRun`, primer tap real fuera del juego, leer el log de similarity para fijar el threshold | `docs/DEVICE-SETUP.md` | `test -f docs/DEVICE-SETUP.md` | — |
| D7 | `node --check` en bucle sobre `src/autojs/*.js` + suite verde; PR | — | ambos exit 0 | — |

### Job 5 — integración (1 sesión; requiere los PRs de Jobs 1–4 mergeados)

| # | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- |
| E1 | `runner.js` con pantalla falsa guionizada `[null, null, hit, null, null…]` componiendo máquina y resolver **reales** (el test sí requiere entre directorios; `src/runner.js` no) → exactamente 1 `tapper.tap`, `summary.taps === 1`, stop `'maxConsecutiveMisses'` con stops de test | `src/runner.js`, `test/runner.test.js` | `node --test test/runner.test.js` | TF |
| E2 | `dryRun` → `tapper.tap` nunca llamado y el log contiene el tap resuelto; frame null → FRAME sin match; `region` escalada una vez; overrides de `task.stops` | ídem | ídem | TF |
| E3 | `src/tasks/close-loot-bag.js` + `main.js` final: requires cruzados solo aquí; `validate` ko → toast + salida; `ensureReady` null → salida; `try/finally` con `screen.release()`; resumen final por toast/log | `src/tasks/close-loot-bag.js`, `main.js` | `node --check` de ambos (uno por invocación) exit 0 | — |
| E4 | `/flywheel-verify` — métrica literal del spec: `bash run-tests.sh` exit 0 **y** el bucle `node --check` sobre `main.js src/autojs/*.js src/tasks/*.js` | — | PASS con evidencia | — |
| E5 | `/flywheel-review` del diff acumulado (correctness siempre; performance por el bucle de captura/diff) | — | sin Critical/High abiertos | — |
| E6 | `/flywheel-compound` + README «Estado» + `docs/BACKLOG.md` + spec `Status:` → siguiente `/flywheel-process add-tap-task`; PR | `LEARNINGS.md`, `README.md`, `docs/BACKLOG.md`, spec | push OK | — |

### Job 6 — pilar 2: contrato `add-tap-task` (tras Job 5)

`/flywheel-process add-tap-task`: contrato para «añadir una automatización de
tap» = 1 entrada en `targets.js` + 1 PNG + 1 fichero en `src/tasks/` + registro
en `main.js` (schema y persistencia según DATA.md; idempotencia por target-id;
nunca tocar `src/core/`). Check: `.claude/flywheel/processes/add-tap-task.md`
existe, un `/flywheel-run add-tap-task` sobre un target de prueba produce los 4
artefactos y `bash run-tests.sh` sigue verde.

### Job 7 — dispositivo (owner + móvil; tras Job 5; no automatizable)

1. Smoke test en `dryRun`: requires bajo Rhino, permiso de captura, gestos
   aceptados por el juego — el paso más arriesgado de todo el spec.
2. Recortar `assets/templates/close-loot-bag@<WxH>.png` real; `region` y coords
   de fallback reales en `targets.js` (commit = write aterrizado, DATA.md).
3. Tuning de `threshold` con el log de similarity; e2e cerrando la bolsa; solo
   entonces valorar `fallback.enabled: true`.
4. `/flywheel-compound` con lo aprendido en dispositivo (`evidence=` el log real).

## Ficheros, dependencias y riesgo

Nuevos: los de la sección S del spec + `test/<módulo>.test.js` por módulo,
`test/mocks/autojs-globals.js`, `test/rhino-compat.test.js`, `test/config.test.js`.
Modificados: spec `Status:`, `docs/BACKLOG.md`, `README.md` (Job 5).
Dependencias externas: **ninguna** (Node ≥ 22 con `node:test`; AutoJS6 en el móvil).

Paso más arriesgado automatizable: **B4** (verify de fallback contra ruido) —
una desigualdad al revés lo deja fail-open. Mitigación: tabla de casos con
baseline alto/bajo/null y `fallback.enabled: false` por defecto, fijado como
test en C3. Más arriesgado global: Job 7.1 — no se des-riesga en desktop; por
eso `dryRun: true` por defecto.

## Salvaguardas del spec → dónde las cubre el plan

| Salvaguarda | Cobertura |
| --- | --- |
| `dryRun: true` por defecto; primer tap real fuera del juego | C2 default + C3 test; D6 y Job 7.1 |
| Stops siempre activos; `fallbackAfterMisses < maxConsecutiveMisses` | B1 (3 STOP), C1 invariante, C3 sobre la config real |
| Fallback deshabilitado por defecto | C2 + C3 test; A3 (disabled → null aunque misses ≥ N) |
| Plantillas `@WxH` no cubren cambios de escala | convención en 0.4 + nombre validado en C1; Job 7.1 lo valida en dispositivo |
| Denegación de captura → toast + salida limpia, sin reintento | D2 test; E3 salida en `main.js` |
| Memoria: reciclar plantillas, jamás el frame | D3 test (`release` una vez por plantilla; cero `recycle` sobre frames) |
| Sin secretos ni red | cero dependencias y cero fetch; E5 lo confirma |
| Idempotencia por target-id (DATA.md) | Job 6 contrato; C3 (un objeto por id) |

## Cómo arrancar cada job en una sesión nueva

Cada job tiene un issue en GitHub con el prompt exacto — epic #3; Job 0 #4 ·
Job 1 #6 · Job 2 #7 · Job 3 #8 · Job 4 #9 · Job 5 #5 · Job 6 #10 · Job 7 #11.
Patrón del prompt: «Lee este plan (sección Job N) y el spec;
ejecuta con `/flywheel-work close-loot-bag` SOLO las tareas del Job N, TF donde
el plan lo marca; toca únicamente los ficheros propios del job; commit atómico
por tarea; `bash run-tests.sh` verde; `/flywheel-verify` sobre el check del job;
PR a `main` con `Closes #N` en la descripción». Así cada issue se cierra al
mergear y la barra de sub-issues del epic #3 refleja el progreso sola.
