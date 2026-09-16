# Plan: tap-sequence

Spec firmado: `.claude/flywheel/specs/tap-sequence.md`. Este plan no repite sus
contratos —schema, invariantes, salvaguardas y métrica viven allí— y lo que
añade es el reparto, el orden y el check de cada paso.

## Routing

| Tier | Route | Tareas |
| --- | --- | --- |
| 1 mecánico | `haiku/low+delegate` | T1, T8 |
| 2 por defecto | `sonnet/medium` | T2, T3, T5, T7 |
| 3 juicio | `opus/high` | T4, T6 |

El paso más arriesgado es **T4** (la fase de secuencia en `task-machine`): es la
única pieza que toca a la vez el invariante «un TAP por step» del que depende la
regla 6 del watcher, el orden de evaluación de los stops y la compatibilidad con
las automatizaciones de un tap que ya corren en el móvil. Romper cualquiera de
las tres no da un test rojo evidente: da una automatización que pulsa de más.

## Comprobación de diseño

`src/core/watcher.js` y `main.js` **no aparecen en ninguna tarea**. Si el trabajo
acaba abriéndolos, el enfoque del spec §A está mal elegido y toca volver al
spec, no improvisar en el job.

## Tareas

### T1 — `DATA.md`: declarar `taps` en el schema
- route: `haiku/low+delegate`
- changes: `.claude/flywheel/DATA.md` §Schema
- check: `grep -q "taps" .claude/flywheel/DATA.md` y el bloque declara los tres
  invariantes del spec §E (exclusión con `tapAt`, espacio de coordenadas, y el
  default de `waitMs`), sin copiar el texto del spec
- test-first: no

### T2 — `effective()` normaliza `tapAt` y `taps` a UNA lista
- route: `sonnet/medium`
- changes: `src/core/config-validate.js` (`effective`), `test/config-validate.test.js`
- check: `bash run-tests.sh` verde con un caso que afirma que una entrada con
  `tapAt` y otra con `taps` de un paso producen la MISMA forma interna, y que la
  máquina no tiene que distinguirlas
- test-first: yes

### T3 — `validate()` rechaza una secuencia imposible
- route: `sonnet/medium`
- changes: `src/core/config-validate.js` (`validate`), `test/config-validate.test.js`
- check: `bash run-tests.sh` verde con la tabla de rechazos del spec §E y §S —
  `tapAt` + `taps` a la vez, menos de 2 o más de 8 pasos, `waitMs` fuera de
  [100, 5000], punto no numérico — y con el error agrupado bajo el id, que es lo
  que deja a `main.js` ponerla en cuarentena sin tumbar el arranque
- test-first: yes

### T4 — `task-machine`: la fase de secuencia
- route: `opus/high`
- risk: highest
- changes: `src/core/task-machine.js`, `test/task-machine.test.js`
- check: `bash run-tests.sh` verde con los puntos 1, 2 y 4 de la métrica del
  spec —3 pasos → 3 TAP en orden con su SLEEP; `maxTaps` cortando a mitad de
  secuencia; y una entrada con `tapAt` produciendo EXACTAMENTE la misma lista de
  acciones que antes de esta tarea— y cada uno comprobado por mutación
- test-first: yes

### T5 — el bucle real ejecuta la secuencia y la suprime entera
- route: `sonnet/medium`
- changes: `test/watcher.test.js` (solo tests: el watcher no cambia)
- check: `bash run-tests.sh` verde con el punto 3 de la métrica —`dryRun: true` y
  `mode: 'detect'` registran los 3 taps y ejecutan 0— y con un caso que afirma
  que dos automatizaciones en secuencia siguen sin pulsar dos veces en el mismo
  frame (regla 6)
- test-first: yes

### T6 — `recorder-machine`: capturar N puntos de acción
- route: `opus/high`
- changes: `src/core/recorder-machine.js`, `test/recorder-machine.test.js`
- check: `bash run-tests.sh` verde con: tres toques seguidos producen tres pasos
  en orden; el evento de «ya está» cierra la secuencia; una secuencia de un solo
  punto se graba como `tapAt` y no como `taps` (eso no es una secuencia); y
  cancelar a mitad no deja nada escrito
- test-first: yes

### T7 — `overlay`: grabar la secuencia sin salir del juego
- route: `sonnet/medium`
- changes: `src/autojs/overlay.js`, `test/autojs-overlay.test.js`
- check: `bash run-tests.sh` verde con: el marco señala el paso en curso; el
  aviso de cada paso va por `STATUS` y no por `TOAST` (§N); el picker sigue
  consumiendo los toques mientras se marcan los puntos; y ninguna ventana queda
  visible en el instante de capturar
- test-first: yes

### T8 — la guía del móvil cuenta cómo se graba una secuencia
- route: `haiku/low+delegate`
- changes: `docs/DEVICE-SETUP.md` §7, `docs/BACKLOG.md`
- check: §7 describe los N puntos y el final de la secuencia sin transcribir los
  textos literales de `recorder-machine`, y `bash run-tests.sh` sigue verde
- test-first: no

## Cómo cubre las salvaguardas del spec

| Salvaguarda (spec §S) | Dónde se comprueba |
| --- | --- |
| `maxTaps` cuenta cada paso | T4, check 2 |
| Stop a mitad no deja la secuencia pendiente | T4, check 2 |
| `dryRun` y `mode` suprimen TODOS los pasos | T5 |
| Límites de pasos y de `waitMs` | T3 |
| El verify es del final | T4 (la fase entra en COOLDOWN tras el último paso) |
| Compatibilidad con `tapAt` | T2 y T4, check 3 |
| Grabar sigue sin pulsar nada | T7 |
