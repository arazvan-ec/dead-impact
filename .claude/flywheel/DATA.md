# DATA.md — estrategia de persistencia de dead-impact

## Store

Git-nativo: no hay base de datos. Los datos que los procesos flywheel leen y
escriben son ficheros versionados de este repo.

## Access

Edición directa de ficheros + `git add`. Un write ha "aterrizado" cuando el
fichero está presente en el árbol **y staged**.

## Schema

- `src/config/targets.js` — registro de targets de automatización: un objeto por
  target-id con `{ template, fallback {x,y}, region, threshold, cooldownMs }`.
- `assets/templates/<target-id>@<WxH>.png` — recorte PNG del elemento a detectar,
  nombrado por resolución de captura.
- `src/tasks/<target-id>.js` — definición de la tarea que consume el target.
- `.claude/flywheel/runs/<slug>/<fecha>.jsonl` — telemetría de ejecuciones.

## Conventions

- Clave de idempotencia: el `target-id` (re-ejecutar un proceso sobre el mismo
  target actualiza su entrada, nunca duplica).
- Prohibido borrar plantillas PNG o entradas de `targets.js` sin confirmación
  humana explícita.
- Timestamps en ISO 8601 UTC en telemetría.
