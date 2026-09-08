# CLAUDE.md — dead-impact

Automatización de interacción Android con **AutoJS6** (JS sobre el servicio de
accesibilidad, sin root) para eliminar taps manuales repetitivos en el juego
(p. ej. cerrar la bolsa de loot tras lootear un animal). El repo está pensado
para escalar: cada nueva automatización es un target + una tarea, sin tocar el
núcleo. Dirección firmada (spec `overlay-config-mode`, 2026-09-08): las
automatizaciones también se grabarán desde el móvil con un modo de
configuración en overlay, persistidas en `data/targets.json` y fusionadas en
runtime con `src/config/targets.js`.

## Disciplina de desarrollo: flywheel (obligatoria)

Este repo usa el plugin **flywheel**, vendored desde `arazvan-ec/xmarks` en
`.claude/skills/flywheel-*` — la copia vendored es la ÚNICA instalación (no
habilitar además el marketplace: duplicaría hooks y comandos con skew de
versiones; se actualiza con `/flywheel-update`). Todo cambio de comportamiento
sigue el ciclo:

`/flywheel-spec` → `/flywheel-plan` → `/flywheel-work` → `/flywheel-verify` → `/flywheel-compound`

- Specs y planes viven en `.claude/flywheel/specs/`.
- La estrategia de datos está en `.claude/flywheel/DATA.md` (store git-nativo).
- Lecciones acumuladas en `.claude/flywheel/LEARNINGS.md`.
- Las nuevas ideas de automatización se registran en `docs/BACKLOG.md` y, cuando
  exista el contrato de proceso `add-tap-task`, se ejecutan con
  `/flywheel-run add-tap-task "<idea>"` (pilar 2, agent-native).

## Trabajo pendiente / cómo continuar

Al empezar una sesión para desarrollar una idea con flywheel:

1. Mira `docs/BACKLOG.md` — estado de cada idea.
2. Mira `.claude/flywheel/specs/*.md` — la línea `**Status:**` de cada spec dice
   el siguiente comando `/flywheel-*` exacto a ejecutar.
3. Ejecuta ese comando y avanza el ciclo; al cerrar, actualiza el `Status:`
   del spec — es la **única fuente del estado vivo**; este fichero y el backlog
   solo apuntan ahí, no repiten el paso concreto.
4. Gate local (`.claude/flywheel/gate.sh`): la primera vez en cada máquina, el
   Stop hook imprime un comando de *trust* (registra el hash del gate en
   `~/.local/state/flywheel/trusted-gates`) — ejecútalo una vez; cada edición
   del gate revoca el trust y hay que repetirlo. En sesiones web (contenedor
   efímero) ese registro no persiste y el gate es no-op: allí el gate efectivo
   es `/flywheel-verify`.

## Convenciones del proyecto (cuando exista código)

- Solo `src/autojs/` puede tocar globals de AutoJS6 (`images`, `press`, `auto`,
  `device`, `sleep`, `toast`); `src/core/` es JS puro testeable en Node.
- `main.js` es el composition root: único sitio con `require()` entre
  directorios (la doc de AutoJS6 solo garantiza requires al mismo directorio).
- Tests con `node --test` vía `bash run-tests.sh` (cero dependencias); es el
  success metric de los specs y el gate (`.claude/flywheel/gate.sh`).
- Añadir automatización = 1 entrada en `src/config/targets.js` + 1 PNG en
  `assets/templates/<id>@<WxH>.png` (o coords fallback) + 1 fichero en
  `src/tasks/` + registro en `main.js`. Nunca modificar `src/core/` para ello.
- En dispositivo: siempre `dryRun` primero; nunca reciclar el `Image` de
  `captureScreen()`, sí las plantillas de `images.read()`.
