# Plan: log-persistido

Spec: `.claude/flywheel/specs/log-persistido.md`. Su línea `**Status:**` dice el
estado vivo y el siguiente comando — este plan no lo repite, que es como se queda
atrás (§Gate de `CLAUDE.md`). El spec posee los contratos —entidades, enfoque,
salvaguardas y métrica—; esto añade el orden y el check de cada paso.

## Routing

| Tier | Route | Tareas |
| --- | --- | --- |
| 1 mecánico | `haiku/low+delegate` | T6 |
| 2 por defecto | `sonnet/medium` | T1, T2, T5, T7 |
| 3 juicio | `opus/high` | T3, T4 |

El paso más arriesgado corre en el tier de arriba: **T3**, fijar contra qué API
de AutoJS6 se escribe. El fallo caro de este spec no es que el adaptador se
rompa —eso lo cazan sus tests— sino que el doble ofrezca una API que el móvil no
tiene: la suite se pone verde, el móvil no escribe nada y nadie se entera hasta
la siguiente avería a ciegas, que es justo lo que este spec existe para evitar.
`LEARNINGS.md` ya lo tiene registrado («un doble que ofrece API inventada
convierte la suite en cómplice»), y lo que el doble cubre hoy lo dice su propia
cabecera en `test/mocks/autojs-globals.js`. T4 es más delicada de escribir, pero
está mejor protegida: cada uno de sus fallos tiene un punto de la métrica encima.

## Tareas

| # | Route | Tarea | Ficheros | Check local | TF |
| --- | --- | --- | --- | --- | --- |
| T1 | `sonnet/medium` | `logPath` y `logMaxBytes` en settings, con su validación bajo el id | `src/config/settings.js`, `src/core/config-validate.js`, `test/config-validate.test.js` | `bash run-tests.sh` verde con casos que rechacen `logMaxBytes` no entero, 0 y negativo, y que fijen el default que el spec §E declara, sin reimprimir aquí su valor. Cada aserción por mutación | TF |
| T2 | `sonnet/medium` | `debeRotar(bytesActuales, bytesLinea, tope)`: la decisión de rotar, en JS puro | `src/core/log-rotate.js`, `test/log-rotate.test.js` | `bash run-tests.sh` verde con los tres bordes: justo en el tope, una línea que por sí sola lo excede, y tope recién superado. Comprobar el tope ANTES de escribir es salvaguarda del spec §S, así que la firma recibe los bytes de la línea | TF |
| T3 | `opus/high` | Fijar contra qué API de AutoJS6 se escribe de verdad, y extender el doble a ESA | `test/mocks/autojs-globals.js` | la cabecera del doble cita la declaración oficial de AutoJS6 que respalda cada método nuevo, y `bash run-tests.sh` exit 0. Si la escritura incremental no existe en la doc, el doble NO la ofrece y el plan cae a `read`+`write`: se anota en el PR y T4 lo consume | — |
| T4 | `opus/high` | `createLogFs({log})`: el adaptador, que nunca puede lanzar | `src/autojs/log-fs.js`, `test/autojs-log-fs.test.js` | `bash run-tests.sh` verde con los CUATRO puntos de la métrica del spec, sin reimprimirlos aquí. Rota por `move` y jamás por `remove`, que es la convención de borrado de `DATA.md`. Cada aserción por mutación | TF |
| T5 | `sonnet/medium` | Componer en `main.js` y emitir la marca de arranque | `main.js`, `test/main.test.js` | `bash run-tests.sh` verde con `rhino-compat` incluido —ningún nombre de nivel superior repetido, que en AutoJS6 se sobrescribe en silencio— y un caso que fije que `registrar()` sigue sacando la línea por consola además de al fichero | TF |
| T6 | `haiku/low+delegate` | Reescribir `docs/DEVICE-SETUP.md` §12.1 alrededor del fichero | `docs/DEVICE-SETUP.md` | §12.1 manda copiar el fichero que nombra `settings.logPath`, con el mismo gesto que §9 para `data/targets.json`, y ya no pide leer la consola: `grep -q 'logPath' docs/DEVICE-SETUP.md` y `bash run-tests.sh` exit 0 | — |
| T7 | `sonnet/medium` | Verificar y cerrar la mejora en su registro | `docs/MEJORAS.md` | `/flywheel-verify` en PASS contra la métrica del spec, y `grep -c 'id=log-persistido; estado=hecha' docs/MEJORAS.md` devuelve 1. Quien autoriza marcarla `hecha` es la rama `[directo]` de la regla 7 de `implementar-mejora` v2, y solo con el Check pasado | — |

## Orden y dependencias

T1 y T2 son independientes entre sí. **T3 bloquea a T4** —el adaptador consume la
API que T3 fija— y T4 bloquea a T5. T6 es independiente de todo. T7 va al final,
cuando la métrica ya se puede verificar.

Dependencias nuevas: **ninguna**. La suite sigue siendo `node --test` sin paquetes.

## Salvaguardas del spec, y qué tarea responde a cada una

El spec §S las posee; esto solo dice quién las cumple, que es lo que el spec no
puede saber hasta que hay reparto.

| Salvaguarda (spec §S) | Tarea |
| --- | --- |
| Escribir el log no puede tumbar el script | T4 |
| `files.move` con destino absoluto | T4 |
| El tope se comprueba antes de escribir | T2 |
| Sin secretos | T5 |
| Si el `.1` no se puede pisar, se sigue escribiendo | T4 |
| Nada de borrar ficheros sin confirmación humana | T4 |

## Nota de contrato: los dos linters de plan no se pueden satisfacer a la vez

`plan-route.sh` (flywheel vendored) exige bloques `### T<n>` con línea `- route:`
y **rechaza con exit 2 los planes que este repo ya tiene**; `test/plan-routes.test.js`
exige estas tablas y rechaza aquel formato. Cumplir los dos duplicaría cada tarea.
Manda el del repo, porque es la suite y la suite es el gate. Queda anotado aquí en
vez de resuelto: es una entrada para `docs/MEJORAS.md`, no una decisión de este plan.
