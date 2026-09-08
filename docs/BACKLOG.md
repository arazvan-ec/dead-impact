# Backlog de automatizaciones

Cada idea se desarrolla con el ciclo flywheel. El `**Status:**` del spec de cada
idea (en `.claude/flywheel/specs/<slug>.md`) dice el siguiente comando exacto.

## En curso

### close-loot-bag — cerrar la bolsa de loot tras lootear un animal

- Spec: `.claude/flywheel/specs/close-loot-bag.md` — el siguiente comando es el
  que indique su línea `**Status:**` (fuente única del estado vivo).
- Plan: `.claude/flywheel/specs/close-loot-bag.plan.md` — 8 jobs para sesiones
  en paralelo, seguidos como issues de GitHub (epic #3): Job 0 cimientos #4 →
  Jobs 1–4 en paralelo #6 #7 #8 #9 → Job 5 integración #5 → Job 6 pilar 2 #10
  y Job 7 dispositivo #11. Cada issue lleva el prompt para su sesión.
- Pendiente que requiere al usuario y su móvil (Job 7, issue #11, tras el Job 5):
  1. Recortar el PNG real del botón de cierre → `assets/templates/close-loot-bag@<WxH>.png`
     y poner coords de fallback reales en `src/config/targets.js`.
  2. Smoke test en dispositivo con `dryRun` (valida requires bajo Rhino, permiso
     de captura y que el juego acepte gestos inyectados) — el paso más arriesgado.
  3. Tuning de `threshold` con el log de similarity y e2e real.
- Al verificar (Job 5 → Job 6, issue #10): `/flywheel-compound` (learnings) y crear el contrato pilar 2
  `add-tap-task` con `/flywheel-process` para que las siguientes ideas sean
  `/flywheel-run add-tap-task "<idea>"`.

## Siguiente (spec firmado 2026-09-08; work tras el Job 5)

### overlay-config-mode — configurar automatizaciones desde el propio juego

- Spec: `.claude/flywheel/specs/overlay-config-mode.md` — burbuja flotante para
  grabar disparador (imagen) + acción (pulsación) sin ordenador, store
  `data/targets.json`, watcher multi-automatización. Firmado con D1–D4;
  enmienda A1 (panel para activar/desactivar automatizaciones, detectar vs
  actuar) pendiente de firma (issue #13). El plan se lanza desde el prompt del
  issue cuando close-loot-bag Job 5 (#5) esté en `main`.

## Ideas futuras

(añadir aquí: una línea por idea + `/flywheel-spec "<idea>"` cuando toque)

- Matching invariante a escala con `images.matchFeatures` para no depender de
  plantillas por resolución.
- Kill-switch por tecla física (`events.observeKey` + `events.setKeyInterceptionEnabled`;
  la doc de AutoJS6 confirma que funciona sin root, solo con accesibilidad).
- OCR (`ocr.detect`) como tercera vía de detección.
