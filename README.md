# dead-impact

Automatización de taps en Android con [AutoJS6](https://github.com/SuperMonster003/AutoJs6)
(servicio de accesibilidad, sin root) para eliminar pulsaciones manuales
repetitivas en el juego — primera automatización: cerrar la bolsa de loot
automáticamente tras lootear un animal.

## Estado

**El proyecto está completo y verde en Node; le falta el dispositivo.** La
primera automatización (`close-loot-bag`) está implementada de punta a punta:
núcleo puro, adaptadores de AutoJS6, bucle de ejecución y `main.js` como
composition root, con la suite (`bash run-tests.sh`, cero dependencias) en
verde.

Para verlo funcionando sin móvil: `node demo/close-loot-bag.js` corre `main.js`
y todo `src/` contra un dispositivo de mentira y un juego simulado, y afirma en
verde lo que tiene que pasar (sale 1 si algo falla). Lo que la demo no alcanza
es justo lo de la lista de abajo.

Lo que **no** puede hacer Node y queda pendiente del móvil:

- El PNG real de la plantilla (`assets/templates/close-loot-bag@<WxH>.png`): hay
  que recortarlo de una captura nativa del juego.
- La calibración de `region` y de las coordenadas de `fallback` en
  `src/config/targets.js` — hoy son **placeholders** marcados como tales.
- El tuning del `threshold` leyendo la similarity que el log escribe en cada
  frame con candidato.

Hasta entonces, `dryRun: true` y `fallback.enabled: false` vienen puestos de
fábrica: el proyecto registra los taps que haría y no toca la pantalla. La
puesta a punto en el dispositivo está en `docs/DEVICE-SETUP.md`.

Riesgos que solo el móvil puede cerrar (validados ahí, no en Node):
`getBitmap()` sobre `ImageWrapper` está tomado del plan y no de la doc de
AutoJS6, que tiene esa página incompleta; y el ruido de fondo del juego puede
no dejar separar la señal del verify de fallback, en cuyo caso ese fallback se
degrada a «no verificable» y queda acotado solo por `maxTaps` y el cooldown.

- Siguiente paso y estado vivo: la línea `**Status:**` del spec en
  `.claude/flywheel/specs/close-loot-bag.md`; el resto de ideas, en
  `docs/BACKLOG.md`.

## Cómo está montado

```
main.js              composition root: único fichero con requires entre directorios
src/core/            JS puro y testeable en Node — no toca ningún global de AutoJS6
src/autojs/          los únicos módulos que hablan con el dispositivo
src/runner.js        el bucle; todo (pantalla, tapper, reloj, log) llega inyectado
src/config/          settings.js (defaults) + targets.js (qué buscar y dónde)
src/tasks/           una automatización = un fichero declarativo aquí
```

Añadir una automatización nueva: una entrada en `src/config/targets.js`, su PNG
en `assets/templates/`, un fichero en `src/tasks/` y una línea en el registro de
`main.js`. `src/core/` no se toca nunca para ello.

## Uso responsable

La entrada automatizada puede contravenir los términos de servicio del juego.
El proyecto está pensado para sesiones cortas y supervisadas: `dryRun` por
defecto hasta calibrar y stops obligatorios (`maxRuntimeMs`, `maxTaps`,
`maxConsecutiveMisses`) siempre activos.

## Desarrollo

Abre el repo con Claude Code (los comandos `/flywheel-*` cargan solos desde
`.claude/skills/`). Tests: `bash run-tests.sh` (cuando exista código).
