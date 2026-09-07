# Backlog de automatizaciones

Cada idea se desarrolla con el ciclo flywheel. El `**Status:**` del spec de cada
idea (en `.claude/flywheel/specs/<slug>.md`) dice el siguiente comando exacto.

## En curso

### close-loot-bag — cerrar la bolsa de loot tras lootear un animal

- Spec: `.claude/flywheel/specs/close-loot-bag.md` — **signed 2026-09-07**.
- **Siguiente paso: `/flywheel-plan close-loot-bag`**, después `/flywheel-work`
  (implementación test-first) y `/flywheel-verify`.
- Pendiente que requiere al usuario y su móvil (tras el work):
  1. Recortar el PNG real del botón de cierre → `assets/templates/close-loot-bag@<WxH>.png`
     y poner coords de fallback reales en `src/config/targets.js`.
  2. Smoke test en dispositivo con `dryRun` (valida requires bajo Rhino, permiso
     de captura y que el juego acepte gestos inyectados) — el paso más arriesgado.
  3. Tuning de `threshold` con el log de similarity y e2e real.
- Al verificar: `/flywheel-compound` (learnings) y crear el contrato pilar 2
  `add-tap-task` con `/flywheel-process` para que las siguientes ideas sean
  `/flywheel-run add-tap-task "<idea>"`.

## Ideas futuras

(añadir aquí: una línea por idea + `/flywheel-spec "<idea>"` cuando toque)

- Matching invariante a escala con `images.matchFeatures` para no depender de
  plantillas por resolución.
- Kill-switch por tecla física (`events.observeKey`).
- OCR (`ocr.detect`) como tercera vía de detección.
