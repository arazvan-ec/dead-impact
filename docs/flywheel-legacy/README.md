<!-- origen: flywheel-legacy -->
# Legado de flywheel

Todo lo de esta carpeta se escribió con el proceso flywheel, que el repo usó
hasta el 2026-11-26. Desde entonces el proceso es pstack y lo nuevo vive en
`docs/plans/` y `docs/research/`. Aquí no se añade ni se reescribe nada: si algo
de este legado hay que cambiarlo, el cambio va a un plan nuevo.

| Fichero | Qué es | ¿Sigue describiendo el código? |
| --- | --- | --- |
| `DATA.md` | Schema de los targets y del store en git | Sí: el código actual lo cumple |
| `LEARNINGS.md` | Lecciones de dispositivo y de proceso | Las de dispositivo, sí |
| `add-tap-task.md` | Receta para dar de alta un tap simple | Sí, sin los comandos `/flywheel-*` |
| `coordinacion.md` | Normas de reparto en jobs y de la sesión coordinadora | No: pstack tiene las suyas |
| `specs/*.md` | Specs y planes cerrados (close-loot-bag, overlay-config-mode, tap-sequence) | Son historia; su `Status:` dice qué les faltaba |

Cada fichero empieza con `<!-- origen: flywheel-legacy -->`. Lo comprueba
`test/flywheel-legacy.test.js`.
