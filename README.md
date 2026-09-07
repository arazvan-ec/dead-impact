# dead-impact

Automatización de taps en Android con [AutoJS6](https://github.com/SuperMonster003/AutoJs6)
(servicio de accesibilidad, sin root) para eliminar pulsaciones manuales
repetitivas en el juego — primera automatización: cerrar la bolsa de loot
automáticamente tras lootear un animal.

## Estado

Fase de arranque: el repo tiene instalado el plugin de desarrollo
[flywheel](https://github.com/arazvan-ec/xmarks) y el backlog de la primera
idea. El código AutoJS6 se desarrolla siguiendo el ciclo flywheel
(`/flywheel-spec` → `/flywheel-plan` → `/flywheel-work` → `/flywheel-verify`).

- Pendiente y siguiente paso: ver `docs/BACKLOG.md` y la sección
  «Trabajo pendiente / cómo continuar» de `CLAUDE.md`.

## Uso responsable

La entrada automatizada puede contravenir los términos de servicio del juego.
El proyecto está pensado para sesiones cortas y supervisadas: `dryRun` por
defecto hasta calibrar y stops obligatorios (`maxRuntimeMs`, `maxTaps`,
`maxConsecutiveMisses`) siempre activos.

## Desarrollo

Abre el repo con Claude Code (los comandos `/flywheel-*` cargan solos desde
`.claude/skills/`). Tests: `bash run-tests.sh` (cuando exista código).
