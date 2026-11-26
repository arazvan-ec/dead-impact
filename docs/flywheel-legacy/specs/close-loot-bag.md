<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

# Spec: close-loot-bag — cerrar la bolsa de loot automáticamente

**Slug:** close-loot-bag · **Created:** 2026-09-07 · **Status:** código completo y pilar 2 cerrado — Jobs 0–6 cerrados (0–5 el 2026-09-08 en #23; Job 6 el 2026-09-09: contrato `add-tap-task` ensayado con `/flywheel-run` — el ensayo es el que produjo su revisión siguiente, y la versión viva la dice el frontmatter del contrato). **No queda nada automatizable en desktop**: el siguiente paso es el Job 7 en el dispositivo (#11, owner) — plantilla PNG real, calibrar `region` y `fallback`, fijar `threshold` — y solo después `/flywheel-compound` con el log real · **Backlog:** docs/BACKLOG.md

Al lootear un animal en el juego, la bolsa de loot queda abierta y exige un tap
manual innecesario. Script AutoJS6 que detecta el botón de cierre y lo pulsa
solo, sobre una base que escale a más automatizaciones de tap.

## R — Requirements

In scope:
- Proyecto AutoJS6 ejecutable en el móvil (Android 7+, sin root) que, en bucle,
  captura pantalla, detecta el botón de cerrar la bolsa de loot por template
  matching y lo pulsa vía gesto de accesibilidad.
- Fallback a coordenadas fijas (definidas a una resolución base y escaladas a la
  del dispositivo) tras `fallbackAfterMisses` fallos consecutivos de matching.
  **Deshabilitado por defecto** en cada target (`fallback.enabled: false`) hasta
  calibrarlo en dispositivo.
- Núcleo puro testeable en desktop con Node (sin dispositivo).
- Modo `dryRun` (loguea el tap resuelto sin pulsar) para la puesta a punto.
- Condiciones de parada: `maxRuntimeMs`, `maxTaps`, `maxConsecutiveMisses`.

Out of scope (futuros, ver docs/BACKLOG.md): root/`RootAutomator`,
`images.matchFeatures` (matching invariante a escala), OCR, kill-switch por
tecla física (`events.observeKey`), empaquetado APK.

## E — Entities

| Entidad | Campos clave | Relación |
| --- | --- | --- |
| target | ver Schema en `docs/flywheel-legacy/DATA.md` (canónico del schema persistido) | registrado en `src/config/targets.js`; su PNG en `assets/templates/` |
| task | targetId, regla verify ("el target desaparece tras el tap"), overrides de stops | `src/tasks/<id>.js`; consume un target |
| match | point {x,y} nativo, similarity | producido por el adaptador screen; consumido por target-resolver |
| tap resuelto | point, source: 'template'\|'fallback', durationMs | salida de target-resolver; ejecutado por tapper |
| run | estados SCAN→FOUND→TAP→VERIFY→COOLDOWN→DONE/TIMEOUT, contadores | máquina pura `task-machine.js`, conducida por `runner.js` |

## A — Approach

Template matching con `images.matchTemplate(captureScreen(), tpl, {threshold, region, max:1})`
leyendo `.best` (da similarity para logging/tuning), con fallback a coordenadas
escaladas tras `fallbackAfterMisses` fallos — umbral distinto y **menor** que el
stop `maxConsecutiveMisses`, para que ambos puedan actuar. Un tap de fallback NO
resetea el contador de misses; solo lo resetean un match de template o un verify
de fallback exitoso. Verify de un tap de fallback (el template no está
disponible por definición, señal independiente): diff de píxeles de la `region`
antes/después del tap, comparado contra el **ruido base** — el diff entre frames
consecutivos SIN tap, que la máquina mide gratis durante SCAN (animaciones y
partículas cambian píxeles constantemente, un diff crudo sería fail-open).
Verify-éxito solo si el diff post-tap, medido tras el cooldown, supera
claramente ese ruido (factor configurable); en caso contrario el tap cuenta
como miss y no resetea el contador. Si en dispositivo el ruido no permite
separar la señal, el fallback se degrada a «no verificable»: nunca resetea el
contador y queda acotado solo por `maxTaps` + `cooldownMs`, documentado así.
Tap con `press(x, y, duración)` — gesto
de accesibilidad bloqueante, Android 7+, y la duración aleatoria humaniza gratis.
Arranque: `auto.waitFor()` + `images.requestScreenCapture()` (denegación → toast
y salida limpia).

Decisiones verificadas contra la doc oficial de AutoJS6:
- NO usar `setScreenMetrics`: escalaría también los puntos de match (ya en
  píxeles nativos) → doble escalado. Módulo propio `scaling.js` solo para
  coords de fallback.
- El matching no es invariante a escala → plantillas nombradas `<id>@<WxH>.png`.
- No reciclar el `Image` de `captureScreen()` (lo dice la doc); sí reciclar las
  plantillas de `images.read()` al cerrar. `images.read` acepta rutas relativas.
- CommonJS `require()` confirmado, pero la doc solo demuestra requires al mismo
  directorio → composition root en `main.js` (único fichero con requires
  cruzados; módulos core solo requieren hermanos).

Alternativa rechazada: solo coordenadas fijas — más simple pero frágil ante
cualquier cambio de layout/resolución; queda relegada a fallback.

## S — Structure

```
project.json                  # manifest AutoJS6 (excludedDirs: test, .claude, .git, docs)
main.js                       # entrypoint + composition root (requires + inyección)
src/autojs/env.js             # ensureReady(): auto.waitFor(), requestScreenCapture(), métricas
src/autojs/screen.js          # captura + caché templates + matchTemplate → {point,similarity}|null
src/autojs/tapper.js          # tap({x,y,durationMs}) → press(...)
src/core/scaling.js           # escala fallback baseRes→deviceRes            (puro)
src/core/humanize.js          # jitter, delays/duraciones aleatorias, rng iny. (puro)
src/core/config-validate.js   # validación temprana settings/targets          (puro)
src/core/target-resolver.js   # match|null + target → {point, source}         (puro)
src/core/task-machine.js      # máquina de estados step(state, event, now)    (puro)
src/runner.js                 # bucle con {screen,tapper,clock,sleep,log,rng} inyectados
src/config/settings.js        # baseResolution, intervalos, defaults, stops, dryRun
src/config/targets.js         # registro de targets (close-loot-bag el primero)
src/tasks/close-loot-bag.js   # primera tarea
assets/templates/             # PNGs (el real lo recorta el usuario del juego)
test/                         # node --test + mocks/autojs-globals.js
run-tests.sh                  # exec node --test test/
```

Dependencias: core no importa nada de autojs/; runner recibe adaptadores
inyectados; solo `src/autojs/` toca globals AutoJS6.

## O — Operations

1. Esqueleto: `project.json`, `main.js` stub, `run-tests.sh`, test placeholder,
   `docs/DEVICE-SETUP.md`, `assets/templates/README.md`.
2. Core puro test-first: `scaling.js` + `humanize.js` (rng sembrado).
3. Config: `settings.js`, `targets.js` (close-loot-bag con coords placeholder),
   `config-validate.js`.
4. `target-resolver.js` + `task-machine.js` (hit, miss→fallback, cooldown,
   verify, los 3 stops).
5. `runner.js` + mocks (guion miss,miss,hit,gone → exactamente 1 tap).
6. Adaptadores `src/autojs/*` (check: `node --check`, los globals impiden ejecutar).
7. `src/tasks/close-loot-bag.js` + `main.js` final con `dryRun`.
8. Docs + learnings. Después, en dispositivo (usuario): smoke test de requires/
   permisos/tap, recorte de plantilla real, tuning de threshold con log de
   similarity, e2e cerrando la bolsa.

## N — Norms

- Cada tarea de O = un commit atómico con su check local en verde.
- Escalar = 1 entrada en `targets.js` + 1 PNG + 1 fichero en `src/tasks/` +
  registro en `main.js`; nunca tocar `src/core/` para añadir una tarea.
- Tests con `node --test`, cero dependencias externas.
- Código terso; comentarios solo para constraints que el código no muestra.

## S — Safeguards

- `dryRun: true` por defecto hasta validar en dispositivo; el primer tap real se
  hace fuera del juego (pantalla inocua).
- Stops obligatorios activos siempre (`maxRuntimeMs`, `maxTaps`,
  `maxConsecutiveMisses`) — un bucle de taps desbocado es el mayor riesgo.
  `fallbackAfterMisses < maxConsecutiveMisses` (validado por config-validate).
- Fallback deshabilitado por defecto: un tap a coordenadas sin confirmación de
  que la bolsa está abierta solo se habilita tras calibrar en dispositivo.
- Las plantillas `@<WxH>` no cubren cambios de escala por config gráfica del
  juego a igual resolución; el smoke test en dispositivo lo valida antes de
  fijar el threshold.
- Denegación de captura de pantalla → toast + salida limpia, nunca reintento
  infinito.
- Memoria: reciclar plantillas al cerrar; jamás el Image de `captureScreen()`.
- Sin secretos ni red: el proyecto no hace peticiones.
- Idempotencia de datos según `docs/flywheel-legacy/DATA.md` (clave target-id).

## Success metric

`bash run-tests.sh` sale con código 0 (suite `node --test` cubriendo scaling,
humanize, config-validate, target-resolver, task-machine y runner con mocks),
y `for f in main.js src/autojs/*.js src/tasks/*.js; do node --check "$f" || exit 1; done`
sale 0 — en bucle porque `node --check` solo valida su primer argumento y trata
el resto como argv del script.
