# Backlog de automatizaciones

Cada idea con plan vive en `docs/plans/` (proceso pstack). Las altas de tap van
por `/flywheel-run` (§Ideas futuras). El `**Status:**` del spec de cada idea (en
`.claude/flywheel/specs/<slug>.md`) dice el siguiente comando exacto.

## En curso

### close-loot-bag — cerrar la bolsa de loot tras lootear un animal

- Spec: `.claude/flywheel/specs/close-loot-bag.md` — el siguiente comando es el
  que indique su línea `**Status:**` (fuente única del estado vivo).
- Plan: `.claude/flywheel/specs/close-loot-bag.plan.md` — jobs, issues y
  prompts de sesión en el epic #3. Lo que requiere al usuario y su móvil es el
  Job 7 (#11); el contrato pilar 2 `add-tap-task` (Job 6, #10) ya existe en
  `.claude/flywheel/processes/add-tap-task.md`.

### overlay-config-mode — configurar automatizaciones desde el propio juego

- Spec: `.claude/flywheel/specs/overlay-config-mode.md` (firmado con A1 y A2;
  issue #13) — siguiente según su línea `**Status:**`.
- Plan: `.claude/flywheel/specs/overlay-config-mode.plan.md` — aprobado al
  mergear #35; jobs, issues y prompts de sesión en el epic #13. Cuál es el
  siguiente lo dice el `Status:` del spec y solo él: el que había escrito aquí
  («el Job 0») llevaba cinco jobs caducado.

### tap-sequence — pulsar varios puntos en orden desde un disparador

- Spec: `.claude/flywheel/specs/tap-sequence.md` — el siguiente comando es el
  que indique su línea `**Status:**` (fuente única del estado vivo).
- Nace del caso real del ahumadero: pulsar «Crear» y después «Cerrar». Hoy eso
  son dos automatizaciones y el orden funciona por una propiedad emergente del
  bucle, no por contrato.

## Siguiente

Vacío: las dos ideas con spec están en curso. Las que aún no lo tienen viven en
§Ideas futuras con su ruta.

## Pendiente de calibrar en dispositivo

Automatizaciones que existen en código pero cuyo PNG y coordenadas siguen sin
medir en el móvil: hasta que se calibren, `screen.js` avisa de la plantilla
ausente y `main.js` continúa con las demás tareas. Toda alta de
`/flywheel-run add-tap-task` aterriza aquí hasta que el owner la calibra.

- `close-loot-bag` — falta el PNG real, la `region`, las coordenadas de
  `fallback` y fijar el `threshold`. Es el Job 7 (#11).
- `craft-and-close-smoker` — el PNG y las coordenadas ya salen de una captura
  del dispositivo a resolución nativa, así que lo que queda es la pasada en
  `dryRun`: fijar el `threshold` con el `similarity` que salga (detrás del
  título hay mundo del juego atenuado, que cambia entre aperturas) y confirmar
  el `waitMs` de 600 ms entre «Crear» y el cierre, que es el único número sin
  medir. La captura llegó en JPEG: si el `similarity` sale bajo, recortar la
  plantilla otra vez desde una captura sin pérdida antes de tocar el umbral.
- `overlay-config-mode` — el código está entero y la suite lo cubre, pero lo que
  ninguna suite en Node puede decidir es del Job 7 (#34): que el picker consuma
  de verdad los toques del juego, que `floaty` exponga las vistas hijas como el
  adaptador supone, que `files.move` exista, y grabar una automatización real
  para fijar su `threshold`.

## Ideas futuras

Una línea por idea, etiquetada con su ruta: así la clasificación viaja con la
idea y ninguna cabecera tiene que seguir cuadrando con la longitud de la lista.

- `[add-tap-task]` — otro elemento que pulsar («cuando salga X, ciérralo»). No
  recorre el ciclo: `/flywheel-run add-tap-task "<idea>"` da de alta los cuatro
  artefactos contra el núcleo que ya existe.
- `[spec]` — cambia cómo se detecta o se pulsa, así que empieza por
  `/flywheel-spec "<idea>"`. Qué ficheros obligan a esta ruta lo fija
  §Guardrails de `.claude/flywheel/processes/add-tap-task.md`, y solo ahí.

- `[spec]` Matching invariante a escala con `images.matchFeatures` para no
  depender de plantillas por resolución.
- `[spec]` Kill-switch por tecla física (`events.observeKey` + `events.setKeyInterceptionEnabled`;
  la doc de AutoJS6 confirma que funciona sin root, solo con accesibilidad).
- `[spec]` OCR (`ocr.detect`) como tercera vía de detección.
