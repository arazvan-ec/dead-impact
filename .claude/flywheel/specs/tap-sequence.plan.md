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

El paso más arriesgado corre en el tier de arriba: **T4**, la fase de secuencia
en `task-machine`, porque es la única pieza que toca a la vez el invariante «un
TAP por step» del que depende la regla 6 del watcher, el orden de evaluación de
los stops, y la compatibilidad con las automatizaciones de un tap que ya corren
en el móvil. Romper cualquiera de las tres no da un test rojo evidente: da una
automatización que pulsa de más.

## Comprobación de diseño

Ver spec §S: `watcher.js` y `main.js` no aparecen en ninguna tarea. Si el
trabajo acaba abriéndolos, toca volver al spec, no improvisar en el job.

## Tareas

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| T1 | `haiku/low+delegate` | Declarar `taps` en el schema, con los tres invariantes del spec §E | `.claude/flywheel/DATA.md` | el bloque de `taps` en §Schema nombra los tres identificadores de sus invariantes: `for k in taps tapAt baseResolution cooldownMs; do grep -q "$k" .claude/flywheel/DATA.md \|\| exit 1; done`, y `bash run-tests.sh` exit 0. Que no copie el texto del spec se revisa en el PR: no es pass/fail | — |
| T2 | `sonnet/medium` | `effective()` normaliza `tapAt` y `taps` a UNA lista, sin compartir referencia con el registro del store | `src/core/config-validate.js`, `test/config-validate.test.js` | `bash run-tests.sh` verde con tres casos: (a) `tapAt` y una lista de un paso producen la misma forma interna; (b) un paso sin `waitMs` hereda el de la entrada según spec §E, y con `waitMs` explícito lo conserva; (c) mutar `cfg` no toca el registro del store (lo que `region` ya garantiza con su copia). Cada aserción comprobada por mutación | TF |
| T3 | `sonnet/medium` | `validate()` rechaza una secuencia imposible, con el error agrupado bajo su id | `src/core/config-validate.js`, `test/config-validate.test.js` | `bash run-tests.sh` verde con la tabla de rechazos del spec §E y §S —los cuatro ejes: exclusión, número de pasos, `waitMs`, punto no numérico— sin reimprimir aquí sus valores, y con el error bajo `byId`, que es lo que deja a `main.js` ponerla en cuarentena sin tumbar el arranque. Comprobado por mutación | TF |
| T4 | `opus/high` | La fase de secuencia: un TAP por step, índice de paso, verify al final | `src/core/task-machine.js`, `test/task-machine.test.js` | `bash run-tests.sh` verde con los puntos 1, 2 y 4 de la métrica del spec, más: tras el último paso la fase entra en COOLDOWN con el mismo `pendingVerify` que una automatización de un solo tap. Cada uno comprobado por mutación. La línea base del punto 4 es un fixture capturado en T2, no «como estaba antes» | TF |
| T5 | `sonnet/medium` | El bucle real ejecuta la secuencia: supresión entera y quién pulsa entre paso y paso | `test/watcher.test.js` (el watcher no cambia) | `bash run-tests.sh` verde con el punto 3 de la métrica del spec y con la respuesta AFIRMADA a: ¿puede otra automatización en `act` consumir el tap del frame que hay entre el paso 1 y el paso 2? El test fija la respuesta que el owner haya decidido en la nota de altitud, sea cual sea | TF |
| T6 | `opus/high` | `recorder-machine`: capturar N puntos de acción | `src/core/recorder-machine.js`, `test/recorder-machine.test.js` | `bash run-tests.sh` verde con la tabla de casos del spec §O.4, más dos que son de esta tarea: cancelar a mitad no deja nada escrito, y el estado intermedio no retiene puntos de una grabación abortada. Comprobado por mutación | TF |
| T7 | `sonnet/medium` | `overlay`: grabar la secuencia sin salir del juego | `src/autojs/overlay.js`, `test/autojs-overlay.test.js` | `bash run-tests.sh` verde con: el marco señala el paso en curso; el aviso de cada paso usa el canal que fija spec §N; el picker sigue consumiendo los toques mientras se marcan los puntos; ninguna ventana visible en el instante de capturar. Comprobado por mutación | TF |
| T8 | `haiku/low+delegate` | La guía del móvil cuenta cómo se graba una secuencia | `docs/DEVICE-SETUP.md`, `docs/BACKLOG.md` | §7 describe los N puntos y el cierre de la secuencia, y `bash run-tests.sh` exit 0. Que no transcriba los textos literales de `recorder-machine` se revisa en el PR: no es pass/fail | — |

## Cómo cubre las salvaguardas del spec

| Salvaguarda (spec §S) | Dónde se comprueba |
| --- | --- |
| `maxTaps` cuenta cada paso | T4 |
| Stop a mitad de secuencia | T4 — **ver nota de altitud 3**: la salvaguarda, tal y como está redactada en el spec, no es implementable |
| `dryRun` y `mode` suprimen TODOS los pasos | T5 |
| Límites de pasos y de `waitMs` | T3 |
| El verify es del final | T4 |
| Compatibilidad con `tapAt` | T2 y T4 |
| `tapAt` + `taps` a la vez → cuarentena | T3 |
| Grabar sigue sin pulsar nada | T7 |
