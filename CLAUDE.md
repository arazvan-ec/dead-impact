# CLAUDE.md — dead-impact

Automatización de interacción Android con **AutoJS6** (JS sobre el servicio de
accesibilidad, sin root) para eliminar taps manuales repetitivos en el juego
(p. ej. cerrar la bolsa de loot tras lootear un animal). El repo está pensado
para escalar: cada nueva automatización es un target + una tarea, sin tocar el
núcleo. Las automatizaciones también podrán grabarse desde el móvil con un
modo de configuración en overlay (spec `overlay-config-mode`), persistidas en
`data/targets.json` y fusionadas en runtime con `src/config/targets.js`.

## Proceso de desarrollo: pstack

El proceso por defecto es **pstack** (`/poteto-mode` y sus playbooks). Los
planes viven en `docs/plans/<slug>.md` y el estado vivo de cada uno está en sus
casillas. Las ideas nuevas se apuntan en `docs/BACKLOG.md`.

flywheel se retiró del repo el 2026-11-26. Todo lo que dejó está en
`docs/flywheel-legacy/`, marcado en su primera línea con
`<!-- origen: flywheel-legacy -->` (lo vigila `test/flywheel-legacy.test.js`).
Ahí está, por ejemplo, el schema de datos (`DATA.md`), que el código sigue
cumpliendo. Es solo lectura: lo nuevo no se escribe ahí, y si algo del legado
tiene que cambiar, el cambio va en un plan nuevo de `docs/plans/`. Las normas
de coordinación de sesiones en paralelo de la etapa flywheel están en
`docs/flywheel-legacy/coordinacion.md`.

## Trabajo pendiente / cómo continuar

1. Mira `docs/plans/*.md`: la primera casilla sin marcar es el siguiente paso.
2. Mira `docs/BACKLOG.md` para las ideas sin plan.
3. Los specs antiguos (`docs/flywheel-legacy/specs/*.md`) dicen en su línea `**Status:**` qué
   les falta. Solo importan si se retoma esa línea de trabajo.

## Convenciones del proyecto (cuando exista código)

- Solo `src/autojs/` puede tocar globals de AutoJS6 (`images`, `press`, `auto`,
  `device`, `sleep`, `toast`); `src/core/` es JS puro testeable en Node.
- `main.js` es el composition root: único sitio con `require()` entre
  directorios (la doc de AutoJS6 solo garantiza requires al mismo directorio).
- **Ningún nombre de nivel superior se repite** entre ficheros de `src/` y
  `main.js`: AutoJS6 evalúa todos los módulos en un **único ámbito compartido**
  (Node no, de ahí que la suite no lo viera). Un `const` repetido aborta el
  arranque; una **función** repetida se sobrescribe en silencio y gana la última
  cargada. Lo vigila `test/rhino-compat.test.js`.
- Tests con `node --test` vía `bash run-tests.sh` (cero dependencias); es
  la verificación unitaria de cada PR.
- Añadir automatización = 1 entrada en `src/config/targets.js` + 1 PNG en
  `assets/templates/<id>@<WxH>.png` (o coords fallback) + 1 fichero en
  `src/tasks/` + registro en `main.js`. Nunca modificar `src/core/` para ello.
- En dispositivo: siempre `dryRun` primero; nunca reciclar el `Image` de
  `captureScreen()`, sí las plantillas de `images.read()`.
