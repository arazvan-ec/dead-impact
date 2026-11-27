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

## Ciclo de desarrollo: la premisa se prueba en el móvil antes de construir

Regla del owner desde el 2026-11-26. Ese día se construyeron ~2000 líneas (un
grabador de rutas con su panel) encima de una suposición que nadie había medido
en el móvil —que `gesture(600, centro, borde)` mueve al personaje— y el
personaje no se movió. Desde entonces:

1. **Primero la premisa.** Antes de una funcionalidad, una sonda corta en
   `tools/sonda-<tema>.js` que prueba solo lo esencial en el móvil (para
   caminar: «un paso con el gesto A y otro con el gesto B»).
2. **La sonda da ojos.** Guarda capturas antes y después de cada acción, más un
   `resumen.txt`, en `Pictures/dead-impact-sonda/` del móvil (sale en la
   galería, fácil de pasar). Claude mide en las capturas; no depende de que el
   owner describa lo que vio.
3. **Un cambio pequeño por ZIP**, con su sonda. Nada de varias funcionalidades
   grandes a la vez.
4. **Solo se construye encima de lo medido.** Si la sonda falla, se arregla la
   base, no lo de arriba.

Cada PR de un plan (`docs/plans/*.md`) que aún no ha empezado lleva una casilla
`Sonda:` con la premisa que hay que medir antes de escribir su código. Lo exige
`test/plan-sondas.test.js`.

## Verificación: nada llega al móvil sin estas tres puertas

Regla del owner desde el 2026-11-26, tras mandar al móvil un grabador de rutas
que solo había pasado tests de Node y que no se pudo usar. Los tests de Node
corren contra un AutoJS6 falso (`test/mocks/`): prueban la lógica, no que la
burbuja, un panel o un gesto funcionen en el dispositivo. Por eso un ZIP para
el móvil exige, en este orden:

1. **Suite en verde** (`bash run-tests.sh`).
2. **Revisión independiente** del cambio por un agente que no lo escribió,
   más `/deslop`. La autorevisión, la suite o el CI no cuentan como revisión.
3. **Una sonda de dispositivo** de 1–2 minutos para cada funcionalidad nueva
   con interfaz o gestos (ver `tools/sonda-*.js`), que el owner ejecuta antes
   de usarla de verdad. Dice qué debe salir en el log para que pase.

Hasta que su sonda pase en el móvil, una funcionalidad se presenta como
**«sin probar en el móvil»**, nunca como «lista». Las casillas Live de un plan
solo se marcan con el log del móvil delante.

## Trabajo pendiente / cómo continuar

0. **Objetivo actual:** `docs/plans/campamento-flows.md` §Objetivo actual. Lo
   que no acerque a cumplir sus cinco casillas espera.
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
