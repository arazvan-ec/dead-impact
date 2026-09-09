# Backlog de automatizaciones

Cada idea se desarrolla con el ciclo flywheel. El `**Status:**` del spec de cada
idea (en `.claude/flywheel/specs/<slug>.md`) dice el siguiente comando exacto.

## En curso

### close-loot-bag — cerrar la bolsa de loot tras lootear un animal

- Spec: `.claude/flywheel/specs/close-loot-bag.md` — el siguiente comando es el
  que indique su línea `**Status:**` (fuente única del estado vivo).
- Plan: `.claude/flywheel/specs/close-loot-bag.plan.md` — jobs, issues y
  prompts de sesión en el epic #3. Lo que requiere al usuario y su móvil es el
  Job 7 (#11); el contrato pilar 2 `add-tap-task` es el Job 6 (#10).
- Jobs 0–5 cerrados: el código está completo y la suite verde en Node. Lo que
  queda no es programar, es calibrar en el dispositivo (Job 7): plantilla PNG
  real, `region` y `fallback` (hoy placeholders) y `threshold`.

## Siguiente

### overlay-config-mode — configurar automatizaciones desde el propio juego

- Spec: `.claude/flywheel/specs/overlay-config-mode.md` (firmado; issue #13) —
  siguiente según su línea `**Status:**`.

## Pendiente de calibrar en dispositivo

Automatizaciones dadas de alta en código cuyo PNG y coordenadas siguen sin
medir en el móvil. Hasta que se calibren, `screen.js` avisa de la plantilla
ausente y `main.js` sigue con las demás tareas.

- `dismiss-ad-banner` — falta el PNG real, `region`, `fallback` y `threshold`
  (alta de ensayo de `/flywheel-run add-tap-task`).

## Ideas futuras

(añadir aquí: una línea por idea + `/flywheel-spec "<idea>"` cuando toque)

- Matching invariante a escala con `images.matchFeatures` para no depender de
  plantillas por resolución.
- Kill-switch por tecla física (`events.observeKey` + `events.setKeyInterceptionEnabled`;
  la doc de AutoJS6 confirma que funciona sin root, solo con accesibilidad).
- OCR (`ocr.detect`) como tercera vía de detección.
