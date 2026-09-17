---
name: implementar-mejora
kind: process
version: 2
created: 2026-09-17
persistence: git-nativo — `docs/MEJORAS.md` (forma de la entrada en `.claude/flywheel/DATA.md` §Schema; acceso y convenciones en el mismo fichero)
metric: "`bash run-tests.sh` sale 0 y `grep` sobre la línea `<!-- fw-mejora: id=<id>; ... -->` de `docs/MEJORAS.md` confirma el `estado` que la salida declara"
---

# Process: implementar-mejora — ejecutar una entrada del registro de mejoras

## Purpose

Convierte una entrada de `docs/MEJORAS.md` en trabajo hecho y en su estado
actualizado, siguiendo **la ruta que la propia entrada declara**. Es la
operación que en una app tradicional sería «coger un ticket del backlog y
cerrarlo»: aquí el backlog es un fichero versionado y el runtime es Claude.

Existe porque las tres rutas del registro exigen cosas incompatibles y la
diferencia es cara si se decide sobre la marcha: una `[directo]` se implementa,
una `[spec]` **no se implementa** —empieza un ciclo— y una `[upstream]` no se
toca aquí, porque `/flywheel-update` pisaría el cambio. Sin contrato, la
tentación en las tres es la misma: escribir código.

## Inputs

| Input | Tipo | Req. | Ejemplo |
| --- | --- | --- | --- |
| `id` | id de una entrada de `docs/MEJORAS.md` (kebab-case) | sí | `log-persistido` |
| `reabrir=si` | anula el corte de la regla 4 sobre una entrada `desaconsejada` | no | `reabrir=si` |

Invocación: `/flywheel-run implementar-mejora <id> [reabrir=si]`.

## Rules (fixed contract)

1. **Resolver el `id`.** Buscar en `docs/MEJORAS.md` la línea
   `<!-- fw-mejora: id=<id>; ... -->`. Si no existe, el run **aborta** y lista
   los `id` con `estado=abierta` — nunca inventa una entrada ni implementa algo
   que el registro no contiene.
2. **Línea base antes de tocar nada.** Ejecutar `bash run-tests.sh`. Si sale
   distinto de 0, el run **se detiene**: no se implementa una mejora sobre una
   base en rojo, porque entonces el Check de la regla 6 no puede distinguir lo
   que ha roto este run de lo que ya estaba roto.
3. **Leer el `estado` y cortar si ya está resuelto.** `estado=hecha` ⇒ el run
   termina sin cambios declarando el `commit` que la entrada ya registra (la
   clave de idempotencia es el `id`: re-ejecutar no duplica trabajo ni abre un
   segundo commit). `estado=abierta` ⇒ sigue por la regla 5.
4. **`estado=desaconsejada` se respeta.** El run **aborta** salvo que venga
   `reabrir=si`, y entonces la salida cita qué condición de §«Qué la reabriría»
   de esa entrada se ha cumplido. Una entrada desaconsejada lleva escrita la
   medición que la desaconseja: implementarla sin nombrar qué ha cambiado es
   repetir una decisión ya tomada, no revisarla.
5. **Despachar por la `ruta` de la entrada**, que es fija y no se reinterpreta:
   - `[directo]` — implementar. Herramienta, documentación o norma.
   - `[spec]` — **no se escribe código de producto.** El run ejecuta
     `/flywheel-spec` con el enunciado de la entrada y su entregable es el spec,
     no la implementación. Que la mejora parezca pequeña no la cambia de ruta:
     la ruta la fija el registro y cambiarla es editar la entrada, no este run.
   - `[upstream]` — **no se edita `.claude/flywheel/`.** El run se detiene y
     declara el repo destino que la entrada nombra, porque un cambio local en
     flywheel vendored lo pisa el próximo `/flywheel-update`: el trabajo existe,
     pero no es de este repo.
6. **El `Check` de la entrada es el gate, y se verifica con un comando.** Una
   ruta `[directo]` no está hecha hasta que su `Check` pasa **y**
   `bash run-tests.sh` sale 0. El comando que lo comprueba se cita literal en la
   salida, con su resultado. Prohibidas las dos salidas fáciles: ablandar el
   `Check` para que pase, y declarar hecho sobre un gate en rojo.
7. **Cerrar el run por su ruta, sin declarar más de lo que ha aterrizado.**
   - `[directo]` — commit atómico de la mejora, con mensaje descriptivo, y push.
     Después, reescribir su línea `<!-- fw-mejora: ... -->` con `estado=hecha`,
     su `commit=<sha>` y su `fecha`, y añadir bajo la entrada lo que se hizo. El
     estado se actualiza **después** del commit del trabajo, nunca antes: hasta
     que el trabajo aterriza (§Access de `DATA.md`) no hay nada que declarar.
   - `[spec]` — la entrada **sigue `abierta`**. Se le añade `spec=<ruta>` a su
     línea, que es lo único que ha aterrizado. La marcará `hecha` el run que
     implemente el resultado de ese spec, no este.
   - `[upstream]` — la entrada **sigue `abierta`**. No se escribe nada en este
     repo salvo el `repo=` destino en su línea, si aún no lo lleva.

   Marcar `hecha` una mejora cuyo `Check` no ha pasado lo prohíbe §Guardrails, y
   estas tres ramas existen para que **ninguna ruta tenga que elegir entre
   cumplir la regla y cumplir el guardarraíl**.

## Output schema

| Campo | Tipo | Restricción |
| --- | --- | --- |
| `id` | string | kebab-case; existe en `docs/MEJORAS.md` |
| `ruta` | enum | `directo` \| `spec` \| `upstream` |
| `estado_antes` | enum | `abierta` \| `hecha` \| `desaconsejada` |
| `estado_despues` | enum | `abierta` \| `hecha` \| `desaconsejada` |
| `accion` | enum | `implementada` \| `spec-arrancado` \| `derivada-upstream` \| `sin-cambios` \| `abortada` |
| `commit` | string \| null | sha corto del commit del trabajo; `null` si `accion` no es `implementada` |
| `check_comando` | string \| null | el comando literal que verifica el `Check` |
| `check_resultado` | enum | `pasa` \| `falla` \| `no-aplica` |
| `suite` | enum | `verde` \| `roja` — salida de `bash run-tests.sh` al cerrar |
| `motivo` | string \| null | obligatorio cuando `accion` es `abortada` o `derivada-upstream` |

## Persistence

Store git-nativo (`DATA.md` §Store). El fichero es `docs/MEJORAS.md`, cuya forma
de entrada es canónica en `DATA.md` §Schema — este contrato no la duplica.

- Clave de idempotencia: el `id` (regla 3). Re-ejecutar sobre el mismo `id`
  actualiza su entrada, jamás añade una segunda.
- Acceso: edición directa + `git add` + `git commit` (`DATA.md` §Access). El
  write **aterriza al commitear**, no al editar.
- Prueba de que el write aterrizó: `git show --stat HEAD` nombra `docs/MEJORAS.md`,
  y `grep -c "id=<id>; estado=<estado_despues>" docs/MEJORAS.md` devuelve `1`.
  Los dos se citan en la salida con su resultado.

## Judgment latitude

Dentro de una ruta `[directo]`, **cómo** se implementa es criterio de Claude: el
registro dice qué y por qué, no el diseño. Y en una `[spec]`, qué preguntas
quedan abiertas para el spec es juicio suyo — la entrada solo apunta el terreno.

Es la parte que debe mejorar con los runs: una mejora bien implementada es la
más pequeña que hace pasar su `Check` sin ensanchar el repo. Ese juicio nunca
pisa Rules, Output schema ni Guardrails — en particular, nunca cambia la `ruta`
de una entrada ni ablanda su `Check`.

## Guardrails

- **Nunca borrar una entrada del registro.** Ni las `desaconsejada`: existen
  para que no se repropongan. El borrado exige confirmación humana explícita
  (`DATA.md` §Conventions), y lo mismo vale para cualquier destructivo.
- **Nunca cambiar la `ruta`** de una entrada dentro de un run. Si la ruta parece
  mal puesta, se anota en la salida y se para; corregirla es editar el registro,
  que es otra operación con su propio commit.
- **Nunca editar `.claude/flywheel/`** para resolver una `[upstream]`: el cambio
  no sobrevive a `/flywheel-update` y deja el registro mintiendo.
- **Nunca escribir código de producto en una `[spec]`.** El entregable es el
  spec; si durante el run aparece que la mejora era en realidad `[directo]`, se
  aplica el guardarraíl anterior: se anota y se para.
- Fallo parcial: si el `Check` falla o la suite queda roja, **no se actualiza el
  estado** y la entrada sigue `abierta`. El run declara `accion: abortada` con
  su `motivo`. Un registro que dice `hecha` sobre algo que no pasa su Check es
  peor que no tener registro.
- Sin secretos en la salida, en el registro ni en la telemetría.

## Progress reporting

Una host-task por Rule, actualizada en cada transición de estado. Una línea JSON
por transición —con sus proxies de `cost`: `bytes_out`, `bytes_in`, `tool_calls`,
`elapsed_s`; nunca tokens— anexada a
`.claude/flywheel/runs/implementar-mejora/<fecha>.jsonl`. El informe HTML en
`.claude/flywheel/runs/implementar-mejora/<fecha>.html` se renderiza solo desde
ese JSONL, y solo en los gates y en el informe final, republicado a una URL de
artifact estable. El chat queda para gates, bloqueos y el informe final. El
reporte es fail-open: nunca bloquea el run. Nunca incluye secretos.

## Improvement log

<!-- Append-only. /flywheel-run añade una entrada fechada cuando un run revela un
     refinamiento duradero. Vacío al crear. -->

### 2026-09-17 — la regla 7 se ramifica por ruta; solo `[directo]` marca `hecha`

El primer run (`log-persistido`, ruta `[spec]`) no pudo cerrar. La regla 7 exigía
reescribir la entrada con `estado=hecha` y `commit=<sha>` tras el commit del
trabajo, pero en una ruta `[spec]` no hay commit del trabajo —hay un spec— y el
Output schema ya lo admitía: `accion: spec-arrancado` con `commit: null`. Cumplir
la regla habría marcado `hecha` una mejora cuyo `Check` no ha pasado, que es lo
que §Guardrails prohíbe: regla y guardarraíl se contradecían para **toda** entrada
`[spec]` y `[upstream]`, no para ese input.

El run paró como blocker y no reescribió la regla en caliente. Se arregla aquí,
como revisión deliberada: la regla 7 pasa a tener una rama por ruta y solo
`[directo]` marca `hecha`; las otras dos dejan la entrada `abierta` y anotan lo
único que aterrizó (`spec=` y `repo=`). `DATA.md` §Schema suma `spec=` a la línea
de metadatos.
