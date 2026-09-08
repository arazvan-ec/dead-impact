# DATA.md — estrategia de persistencia de dead-impact

## Store

Git-nativo: no hay base de datos. Los datos que los procesos flywheel leen y
escriben son ficheros versionados de este repo.

## Access

Edición directa de ficheros + `git add` + `git commit`. Un write ha
"aterrizado" cuando está **commiteado** (commit atómico por cambio lógico);
los procesos `/flywheel-run` commitean su resultado como parte de la ejecución.

## Schema

Este fichero es el **canónico** del schema persistido; specs y contratos lo
referencian en vez de duplicar los campos.

- `src/config/targets.js` — registro de targets de automatización: un objeto por
  target-id con `{ template, fallback {x, y, enabled}, region, threshold,
  cooldownMs, fallbackAfterMisses? }`. `fallback.enabled` es `false` por defecto
  hasta calibrar en dispositivo. `fallbackAfterMisses` tiene su default en
  `src/config/settings.js` con override opcional por target; siempre menor que
  el stop `maxConsecutiveMisses` (invariante validada por config-validate).
- `assets/templates/<target-id>@<WxH>.png` — recorte PNG del elemento a detectar,
  nombrado por resolución de captura.
- `src/tasks/<target-id>.js` — registro de la tarea que consume el target:
  `{ targetId, verify, stops? }`. `targetId` es el id de la entrada de
  `targets.js` que la tarea automatiza (y debe coincidir con ella: invariante
  validada por `effective`). `verify` es `'target-gone'` o `'none'`. `stops` es
  un objeto de overrides opcionales sobre `settings.stops`; los que no aparezcan
  se heredan, y `maxConsecutiveMisses` sigue teniendo que quedar por encima del
  `fallbackAfterMisses` efectivo.
- `.claude/flywheel/runs/<slug>/<fecha>.jsonl` — telemetría de ejecuciones.

## Conventions

- Clave de idempotencia: el `target-id` (re-ejecutar un proceso sobre el mismo
  target actualiza su entrada, nunca duplica).
- Prohibido borrar plantillas PNG o entradas de `targets.js` sin confirmación
  humana explícita.
- Timestamps en ISO 8601 UTC en telemetría.
