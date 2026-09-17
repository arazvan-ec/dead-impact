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
- `docs/MEJORAS.md` — registro de mejoras del **flujo de trabajo** (no del juego:
  eso es `docs/BACKLOG.md`). Una entrada por mejora, encabezada por
  `## <id> — <título>` y seguida de la línea greppable
  `<!-- fw-mejora: id=<id>; estado=<abierta|hecha|desaconsejada>; ruta=<directo|spec|upstream>; [commit=<sha>;] [fecha=<YYYY-MM-DD>;] [prioridad=<n>;] [repo=<owner/name>; [spec=<ruta-del-spec>;] -->`.
  El cuerpo lleva **Medición** (obligatoria: la entrada sin número no se admite),
  y según el estado **Propuesta**+**Ruta**+**Check**, o **Hecho**+**Check**, o
  **Por qué se desaconseja**+**Qué la reabriría**. `id` es la clave de
  idempotencia y lo consume el proceso `implementar-mejora`.
- `data/targets.json` — **capa device** del store de targets: la que escribe el
  móvil al grabar (`overlay-config-mode`). Mismo mapa `{ "<id>": <registro> }` y
  **misma forma de registro** que `src/config/targets.js`, que es la **capa
  repo**. Las dos se funden por campo sobre la unión de ids:

  ```js
  effective[id] = Object.assign({}, repo[id], device[id])   // para TODO id de la unión
  ```

  Que las dos capas tengan la misma forma es lo que hace que un registro device
  con un id del repo sea, por construcción, una capa de ajustes (`{mode}` hoy,
  `threshold` mañana): no hay distinción completo/parcial ni whitelist de campos.
  El repo trackea el fichero (inicialmente `{}`), y su ruta la declara
  `settings.deviceStorePath`.

  Campos que `overlay-config-mode` añade al registro, sobre los que ya lista
  `src/config/targets.js` (`template`, `region`, `threshold`, `fallback?`):

  ```js
  { mode: 'off' | 'detect' | 'act',      // ausente ⇒ 'act' (lo resuelve effective)
    name: 'Bolsa de loot',               // fila «Detectar <name>»
    actionName: 'Pulsar automáticamente',// default en settings; fila 2
    tapAt: {x, y} | null,                // null = pulsar el punto del match
    tapSequence: [{x, y, waitMs?}, ...] | undefined,  // secuencia de N puntos en orden; excluyente con tapAt
    baseResolution: {width, height},     // la del móvil AL GRABAR (D4)
    task: { verify: 'target-gone'|'none', stops?: {} } }  // task embebida
  ```

  `task` embebida es la misma forma que un fichero de `src/tasks/<id>.js`: una
  automatización grabada no tiene fichero propio, así que lleva su task dentro.

  `tapSequence` define una secuencia de múltiples puntos que se pulsan en orden,
  disparados por un único trigger. Es opcional y mutuamente excluyente con `tapAt`.
  Su rango válido es 2–8 pasos. El primer elemento de la lista puede ser `null`,
  con idéntico significado que `tapAt: null` (pulsar el punto del match); los
  siguientes son ciegos y no pueden ser `null`. Las coordenadas se expresan en la
  `baseResolution` de la entrada. `waitMs` —lo que se espera ANTES de dar ese
  paso— es opcional en cada elemento; cuando falta, vale el `cooldownMs` de la
  entrada.

  `fallback` es un campo **de la capa repo**: obligatorio en
  `src/config/targets.js` y **prohibido** aquí. El porqué —y las otras dos
  reglas que el plan fija sobre este schema, sobre `region` y `threshold`— vive
  en `overlay-config-mode.plan.md` §Contratos entre streams → Store, que es
  quien las decide; este fichero describe la forma, no la política.

## Conventions

- Clave de idempotencia: el `target-id` (re-ejecutar un proceso sobre el mismo
  target actualiza su entrada, nunca duplica).
- Prohibido borrar plantillas PNG o entradas de `targets.js` sin confirmación
  humana explícita.
- Timestamps en ISO 8601 UTC en telemetría.

### Sync móvil → repo (capa device)

`data/targets.json` se escribe en el proyecto del móvil (`files.cwd()`) y los
PNGs de sus plantillas en `assets/templates/`. El sync es en un solo sentido
—del móvil al repo— y es una **copia de ficheros, no una exportación**: las dos
capas ya tienen la misma forma, así que no hay nada que convertir.

1. Copiar del móvil `data/targets.json` y los `assets/templates/<id>@<WxH>.png`
   que haya grabado.
2. `git diff` muestra entonces **exactamente lo grabado**, entrada a entrada:
   es para lo que el repo trackea el fichero con `{}` en vez de ignorarlo.
3. Según §Access, el write **aterriza al commitear**. Hasta ese commit la copia
   del móvil está «staged» y no es dato del repo — el móvil sigue siendo la
   fuente de verdad de su propia capa.

`store-fs` persiste el fichero **completo**, a temporal + `files.move`, con
`JSON.stringify(…, null, 2) + '\n'`: nunca un write a medias, y el formato es
el que hace legible este diff.

### Promoción device → repo (opcional)

Una automatización grabada **funciona indefinidamente desde la capa device**: no
hay que promocionarla. Promocionar es pasarla a la capa repo —una entrada en
`src/config/targets.js` y su fichero en `src/tasks/`— y se hace con el proceso
`add-tap-task`, que es el alta de siempre.

Se gana lo que solo tiene la capa repo: `fallback` por coordenadas (prohibido en
device) y una task con fichero propio. Ambas capas comparten el **mismo espacio
de ids** y la misma forma de id (regla 1 de `add-tap-task`, kebab-case 3–32), y
por eso la promoción es reescribir la misma clave en la otra capa.

Ojo al orden que impone la clave de idempotencia de arriba: una vez el id existe
en las dos capas, el registro device **pisa campo a campo** al del repo. Tras
promocionar, la entrada device o se borra —con la confirmación humana que exige
la convención de borrado— o se deja a propósito como capa de ajustes del móvil.
