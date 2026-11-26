<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

# Plan: tap-sequence

Spec firmado: `docs/flywheel-legacy/specs/tap-sequence.md`. Este plan no repite sus
contratos —schema, invariantes, salvaguardas y métrica viven allí— y lo que
añade es el reparto, el orden y el check de cada paso.

## Routing

| Tier | Route | Tareas |
| --- | --- | --- |
| 1 mecánico | `haiku/low+delegate` | T1, T9 |
| 2 por defecto | `sonnet/medium` | T3, T7, T8 |
| 3 juicio | `opus/high` | T2, T4, T5, T6 |

El paso más arriesgado corre en el tier de arriba: **T5**, la regla del slot en
el árbitro. Es la única tarea que toca código por el que pasan TODAS las
automatizaciones, incluidas las que ya corren en el móvil y no tienen nada que
ver con este spec; un defecto ahí no se lee como «la secuencia va mal» sino como
«otra automatización dejó de pulsar». T4 es más delicada de escribir, pero está
mejor protegida: es una máquina pura con tabla de casos.

## Streams — cómo se repartió de verdad

Esta sección se escribió al lanzar el reparto y **se perdió antes de llegar a
ningún commit**: el mensaje de `d929387` la describía y su diff no la traía. El
Stream A lo detectó al arrancar y lo anotó como nota de contrato en su issue
(#57) en vez de inventarse el reparto — resolvió con la lista cerrada de
ficheros de su prompt, que decía lo mismo. Queda aquí como registro de lo que
pasó, no como instrucción: las nueve tareas ya están hechas.

| Stream | Tareas | Ficheros propios | Sesión |
| --- | --- | --- | --- |
| — | T1 | `DATA.md` — el contrato que los dos leen | delegada (executor) |
| **A · núcleo** | T2, T3, T4, T5, T7 | `config-validate`, `task-machine`, `watcher` y sus tests | issue #57 |
| **B · grabación** | T6, T8 | `recorder-machine`, `overlay` y sus tests | issue #58 |
| — | T9 | `docs/` | delegada (executor) |

Ningún fichero aparecía en las dos filas, y así fue: la intersección de lo que
tocó cada rama está vacía. Lo que NO cubría el reparto —la costura entre las dos
mitades y los huecos entre contratos— es trabajo de la coordinadora y está en
`test/tap-sequence-costura.test.js`.

## Comprobación de diseño

Ver spec §S: `main.js` no se toca, y del watcher **solo** la regla del slot. Si
el trabajo abre su captura, su ritmo o sus stops, toca volver al spec.

## Tareas

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| T1 | `haiku/low+delegate` | Declarar `tapSequence` en el schema con los invariantes del spec §E | `docs/flywheel-legacy/DATA.md` | el bloque nombra los identificadores de sus invariantes: `for k in tapSequence tapAt baseResolution cooldownMs; do grep -q "$k" docs/flywheel-legacy/DATA.md \|\| exit 1; done`, y `bash run-tests.sh` exit 0. Que no copie el texto del spec se revisa en el PR: no es pass/fail | — |
| T2 | `opus/high` | `effective()`: normaliza `tapAt` y `tapSequence` a UNA lista, sin compartir referencia con el store, y rechaza la exclusión **por capa** | `src/core/config-validate.js`, `test/config-validate.test.js` | `bash run-tests.sh` verde con: (a) `tapAt` y una lista de un paso dan la misma forma interna; (b) el default de `waitMs` del spec §E, y el explícito conservado; (c) mutar `cfg` no toca el registro del store (lo que `region` ya garantiza con su copia); (d) un `tapAt` en el target y un `tapSequence` en la capa **task** se rechazan — el caso que `validate` no puede ver. Cada aserción por mutación | TF |
| T3 | `sonnet/medium` | `validate()` rechaza una secuencia imposible, con el error bajo su id | `src/core/config-validate.js`, `test/config-validate.test.js` | `bash run-tests.sh` verde con la tabla de rechazos del spec §E y §S —exclusión, número de pasos, `waitMs`, punto no numérico, y `null` fuera de la primera posición— sin reimprimir aquí sus valores, y con el error bajo `byId`. Por mutación | TF |
| T4 | `opus/high` | La fase de secuencia: un TAP por step, índice, aborto y verify al final | `src/core/task-machine.js`, `test/task-machine.test.js` | `bash run-tests.sh` verde con los puntos 1, 2, 4, 7 y 8 de la métrica del spec, más: tras el último paso la fase entra en COOLDOWN con el mismo `pendingVerify` que una automatización de un solo tap, y un TICK a mitad no avanza el paso ni reescribe su espera (spec §S). La línea base del punto 4 es un fixture capturado en T2. Cada uno por mutación | TF |
| T5 | `opus/high` | **`risk: highest`** — El árbitro reserva el slot mientras una secuencia está en curso | `src/core/watcher.js`, `test/watcher.test.js` | `bash run-tests.sh` verde con el punto 6 de la métrica del spec, y con dos que acotan el daño: una automatización que NO está en secuencia sigue compitiendo por el slot exactamente como hoy, y una secuencia que para (stop, ■ o aborto) suelta el slot en la vuelta siguiente. Por mutación | TF |
| T6 | `opus/high` | `recorder-machine`: capturar N puntos de acción | `src/core/recorder-machine.js`, `test/recorder-machine.test.js` | `bash run-tests.sh` verde con la tabla de casos del spec §O.4, más dos de esta tarea: cancelar a mitad no deja nada escrito, y un primer punto dentro del recuadro se graba como el `null` del spec §E. Por mutación | TF |
| T7 | `sonnet/medium` | El bucle real suprime la secuencia entera | `test/watcher.test.js` (sin cambios de código: T5 ya los hizo) | `bash run-tests.sh` verde con el punto 3 de la métrica del spec —`dryRun` y `mode: detect` registran todos los pasos y ejecutan 0—, incluida una secuencia que empieza en el punto del match | TF |
| T8 | `sonnet/medium` | `overlay`: grabar la secuencia sin salir del juego | `src/autojs/overlay.js`, `test/autojs-overlay.test.js` | `bash run-tests.sh` verde con: el marco señala el paso en curso; el aviso de cada paso usa el canal que fija spec §N; el picker sigue consumiendo los toques mientras se marcan los puntos; ninguna ventana visible en el instante de capturar. Por mutación | TF |
| T9 | `haiku/low+delegate` | La guía del móvil cuenta cómo se graba una secuencia | `docs/DEVICE-SETUP.md`, `docs/BACKLOG.md` | §7 describe los N puntos y el cierre de la secuencia, y `bash run-tests.sh` exit 0. Que no transcriba los textos literales de `recorder-machine` se revisa en el PR | — |

Orden: T1 → T2 → T3 → T4 → T5 → T6 → T7 → T8 → T9. T5 va detrás de T4 porque el
árbitro necesita saber qué es «estar a mitad de secuencia», y eso lo define la
máquina; T7 va detrás de T5 porque afirma sobre el watcher ya cambiado.

## Cómo cubre las salvaguardas del spec

| Salvaguarda (spec §S) | Dónde se comprueba |
| --- | --- |
| `maxTaps` cuenta cada paso | T4 |
| Un stop a mitad corta y no se reanuda | T4, y T5 comprueba que suelta el slot |
| `dryRun` y `mode` suprimen TODOS los pasos | T7 |
| Límites de pasos y de `waitMs` | T3 |
| El verify es del final | T4 |
| Aborto si el disparador ya no está | T4 (corta) y T5 (suelta el slot) |
| Un frame perdido no avanza ni reescribe el ritmo | T4 |
| Compatibilidad con `tapAt` | T2 (fixture base) y T4 (afirma contra él) |
| Exclusión `tapAt` / `tapSequence`, también por capa | T3 (fundido) y T2 (capa task) |
| Adyacencia: nadie pulsa entre pasos | T5 |
| Grabar sigue sin pulsar nada | T8 |
