<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

---
name: add-tap-task
kind: process
version: 4
created: 2026-09-09
persistence: git-nativo — `src/config/targets.js`, `assets/templates/<id>@<WxH>.png`, `src/tasks/<id>.js`, `main.js` (acceso y convenciones en `docs/flywheel-legacy/DATA.md`)
metric: "`bash run-tests.sh` sale 0 y `node -e \"...\"` confirma que el target nuevo está en `targets.js` y su task registrada en `main.js`"
---

# Process: add-tap-task — añadir una automatización de tap

## Purpose

Convierte una idea de automatización («cuando salga X, púlsalo») en los cuatro
artefactos que el runtime del repo necesita, sin volver a recorrer el ciclo
flywheel completo. Implementa la regla «Añadir automatización» de `CLAUDE.md`
§Convenciones: es la operación que en una app tradicional sería un formulario
de alta de target contra la base de datos, y que aquí ejecuta Claude contra el
store git-nativo de `DATA.md`.

El núcleo ya sabe automatizar cualquier target: este proceso **solo da de alta
datos y su registro**, nunca toca lógica. La frontera exacta —qué ficheros
convierten una idea en `/flywheel-spec` en vez de en un alta— la fija
§Guardrails, y solo ahí.

## Inputs

| Input | Tipo | Req. | Ejemplo |
| --- | --- | --- | --- |
| `idea` | texto libre: qué elemento se pulsa y cuándo | sí | `"cerrar el diálogo de recompensa diaria"` |
| `id=<target-id>` | kebab-case (forma exacta en la regla 1) | no (se deriva de `idea`) | `id=close-daily-reward` |
| `region=<x,y,w,h>` | 4 enteros en `baseResolution` | no (se estima; queda PLACEHOLDER) | `region=648,1320,432,480` |
| `verify=<target-gone\|none>` | regla de verificación | no (se infiere de la idea; regla 5) | `verify=none` |

Invocación: `/flywheel-run add-tap-task "<idea>" [id=...] [region=...] [verify=...]`.

## Rules (fixed contract)

1. **Resolver el `target-id`.** Si viene `id=`, se usa tal cual; si no, se
   deriva de la idea en kebab-case, en inglés, con la forma `<verbo>-<objeto>`
   (`close-loot-bag`, `dismiss-ad-banner`), 3–32 caracteres `[a-z0-9-]`. Un id
   que no case con `^[a-z0-9]([a-z0-9-]*[a-z0-9])?$` aborta el run.
2. **Comprobar idempotencia y línea base.** Leer `src/config/targets.js`: si el
   id ya existe, el run **actualiza esa entrada, jamás añade una segunda** (la
   clave de idempotencia de `DATA.md` es el target-id) y lo declara en la
   salida (`mode: "update"`); si no, `mode: "create"`. Ejecutar
   `bash run-tests.sh` **antes de tocar nada**: si la suite ya está roja, el
   run se detiene — no se añade un target sobre una base en rojo.
3. **Artefacto 1 — entrada en `src/config/targets.js`.** Un objeto bajo la
   clave `<target-id>` con exactamente estos campos, en este orden:
   `template: 'assets/templates/<id>@<W>x<H>.png'` — la convención del sufijo
   es la de `assets/templates/README.md`, donde `<WxH>` es la resolución del
   dispositivo **con el que se recortó**; mientras no haya recorte se declara
   con la `baseResolution` de `settings.js` y queda como PLACEHOLDER, a
   renombrar cuando el owner recorte (regla 8) —, `region: [x, y, w, h]`,
   `threshold: 0.85`, `fallback: { x, y, enabled: false }`. `cooldownMs` y
   `fallbackAfterMisses` **solo** se escriben si la idea pide un valor distinto
   del default de `settings.js`. Tres campos más, solo cuando la idea los pide y
   con la forma que fija `DATA.md` §Schema —que es el canónico, no esta lista—:
   `tapSequence` cuando la idea describe **varios** puntos en orden (2–8 pasos,
   `waitMs` es lo que se espera ANTES de ese paso), `tapAt` cuando describe uno
   solo distinto del punto del match, y `baseResolution` cuando las coordenadas
   están medidas en una orientación o resolución distinta de la de
   `settings.js` — un juego en horizontal es el caso normal, y sin declararla
   `scaleRect` cruza los factores y manda región y taps a cualquier sitio. Toda coordenada sin medir en el dispositivo se
   marca con un comentario `// PLACEHOLDER — sin calibrar en dispositivo`, y el
   punto de `fallback` se sitúa en el centro de la `region`. En `mode: "update"` (regla 2)
   esos valores son **solo los del alta inicial**: el run conserva lo que la
   entrada ya tenga y reescribe únicamente los campos que la invocación aporta
   de forma explícita (`region=`, un `cooldownMs`/`fallbackAfterMisses` pedido
   en la idea); nunca devuelve a su default un campo ya calibrado, porque esa
   medida cuesta una sesión con el móvil y borrarla en silencio desviaría una
   automatización que ya funciona.
4. **Artefacto 2 — plantilla PNG.** El run **no fabrica el PNG**: recortarlo
   exige el dispositivo. Declara su ruta en el target (regla 3) y deja el
   recorte como entrega pendiente del owner (regla 8), con la receta de
   `assets/templates/README.md`. Nunca se crea un PNG vacío, generado o
   reescalado para «rellenar el hueco»: `screen.js` lanza `plantilla ausente:
   <ruta>` y `main.js` lo captura por tarea, así que la automatización sin
   calibrar degrada a un aviso y no tumba a las demás.
5. **Artefacto 3 — `src/tasks/<target-id>.js`.** Módulo declarativo, sin
   lógica: `'use strict';` + comentario de una o dos líneas explicando qué
   automatiza + `module.exports = { targetId: '<id>', verify: '<regla>',
   stops: {} }`. `targetId` debe coincidir con el nombre del fichero y con la
   clave de la regla 3; `test/config.test.js` recorre `src/tasks/` y lo exige
   para toda task, llamando a `effective()`. `verify` sale del input `verify=`
   cuando la invocación lo aporta; si se omite, se infiere de la idea:
   `'target-gone'` salvo que diga que el elemento sigue en pantalla tras el
   tap, en cuyo caso `'none'`. `stops: {}` explícito.
6. **Artefacto 4 — registro en `main.js`.** Añadir `require('./src/tasks/<id>')`
   al array `TAREAS`, al final (el orden del array es el de ejecución). Esa
   línea y ninguna otra del fichero: el comentario que encabeza `TAREAS` ya no
   cuenta cuántas hay, así que ningún alta lo deja mintiendo. `config.test.js`
   comprueba las dos direcciones —toda task de `src/tasks/` registrada, todo
   registro con su fichero—, así que olvidar esta línea pone la suite roja.
7. **Suite verde.** Ejecutar `bash run-tests.sh` y exigir exit 0.
   `test/config.test.js` valida el alta contra la config real (las salvaguardas
   del spec, el emparejamiento de las reglas 5 y 6 y la forma del id) y
   `src/core/config-validate.js` sus invariantes: esos dos ficheros son la lista
   de lo que se pondrá rojo, no esta regla. Si la suite se pone roja, se
   **corrigen los artefactos**; si no se puede, se revierten y el run acaba en
   fallo.
8. **Registrar lo pendiente de dispositivo.** Añadir el target a la sección
   «Pendiente de calibrar en dispositivo» de `docs/BACKLOG.md` con su id y lo
   que falta (PNG real, `region`, `fallback`, `threshold`). Es lo que hace
   visible que la automatización existe en código pero todavía no funciona.
9. **Commitear.** Un commit atómico con los cuatro artefactos y la entrada del
   backlog (`feat(target): alta de <id> …`), y el read-back de la regla
   siguiente. Un write solo ha aterrizado cuando está commiteado (`DATA.md`).

## Output schema

```
{
  targetId:    string,               // kebab-case, clave en targets.js
  mode:        'create' | 'update',  // regla 2
  idea:        string,               // el input tal cual
  template:    string,               // ruta declarada
  region:      [number, number, number, number],
  threshold:   number,               // 0 < t <= 1
  fallback:    { x: number, y: number, enabled: false },
  verify:      'target-gone' | 'none',
  files:       string[],             // rutas tocadas (§Persistence las lista)
  placeholders: string[],            // campos sin calibrar ('region','fallback','threshold','template')
  testsExitCode: number,             // 0 exigido
  commit:      string                // sha del commit del alta
}
```

## Persistence

Store git-nativo (`DATA.md` §Store/§Access). Mapeo:

| Campo | Aterriza en |
| --- | --- |
| `targetId`, `template`, `region`, `threshold`, `fallback` | `src/config/targets.js` |
| `targetId`, `verify`, `stops` | `src/tasks/<targetId>.js` |
| registro de ejecución | `main.js` (`TAREAS`) |
| `placeholders` | `docs/BACKLOG.md` §Pendiente de calibrar en dispositivo |
| telemetría del run | `.claude/flywheel/runs/add-tap-task/<fecha>.jsonl` |

Clave de idempotencia: **`targetId`** (`DATA.md` §Conventions; el
comportamiento, en la regla 2).

Prueba de que el write aterrizó (las dos, en la salida del run). Que el alta sea
*correcta* ya lo cubre la suite de la regla 7 sobre el árbol de trabajo; esto
prueba lo que la suite no puede ver, que además está **commiteada**:

```bash
node -e "const t=require('./src/config/targets.js');const s=require('fs').readFileSync('main.js','utf8');const k='<id>';if(!t[k])throw new Error('target ausente');if(s.indexOf('src/tasks/'+k)<0)throw new Error('no registrada en TAREAS');console.log(JSON.stringify(t[k]))"
git show --stat --oneline HEAD
```

## Judgment latitude

Donde el run razona, siempre dentro de las Rules:

- **Nombrar el target-id** desde una idea en lenguaje natural (regla 1).
- **Estimar la `region` placeholder** por el cuadrante de pantalla que la idea
  sugiere, para que el owner tenga algo que corregir en vez de un `[0,0,0,0]`.
  Sigue siendo un PLACEHOLDER y se etiqueta como tal.
- **Elegir `verify`** leyendo si el elemento desaparece al pulsarlo.
- **Proponer un `cooldownMs` propio** cuando la idea describe una animación
  larga tras el tap.
- **Redactar los comentarios** de los dos ficheros nuevos: por qué existe esa
  automatización, no qué hace la línea.

Nunca: subir o bajar el `threshold` sin dato medido, ni inventar coordenadas
presentándolas como calibradas.

## Guardrails

- **Nunca tocar `src/core/`, `src/runner.js` ni `src/autojs/`.** Un alta que
  los necesite no es este proceso: es un `/flywheel-spec` nuevo.
- **Nunca relajar, saltar ni marcar como pendiente un test** para que pase un
  alta (regla 7).
- **`fallback.enabled: false` siempre**, sin excepción por input. Habilitarlo
  es una decisión del owner con el dispositivo delante.
- **Sintaxis Rhino** en `src/` y `main.js`: la norma (lo prohibido y lo
  permitido) la fija `test/rhino-compat.test.js` §`REGLAS`, que es quien la
  vigila. Copiar aquí la lista sale mal en las dos direcciones: se queda atrás
  cuando cambia, y omitir la mitad permitida hace que el run se auto-limite.
- **Prohibido borrar** plantillas PNG o entradas existentes de `targets.js` sin
  confirmación humana explícita (`DATA.md` §Conventions). Un `mode: "update"`
  solo modifica campos de su propia entrada.
- **`region` dentro de `baseResolution`** y `0 < threshold <= 1`: si el input
  pide otra cosa, el run aborta antes de escribir.
- **Fallo parcial**: si la suite se pone roja y no se puede corregir, revertir
  los cuatro artefactos (`git checkout --` sobre ficheros modificados, borrado
  de los nuevos), dejar el JSONL con el fallo y reportar; nunca commitear un
  alta a medias.
- Sin secretos ni red: el repo no tiene dependencias externas y este proceso no
  introduce ninguna.

## Progress reporting

Una task de host por Rule, en orden, actualizada en cada transición
(`pending → in_progress → completed`, `blocked` en gate o fallo). Una línea
JSON por transición en `.claude/flywheel/runs/add-tap-task/<fecha>.jsonl` con
`{ts, rule, state, note, cost:{bytes_out, tool_calls, elapsed_s}}`, donde
`rule` es `R1`–`R9` o `R0` para el arranque y el cierre del run — `ts` en
ISO 8601 UTC, nunca tokens ni secretos. El informe HTML
`.claude/flywheel/runs/add-tap-task/<fecha>.html` se renderiza desde ese JSONL
solo en gates y en el informe final. El chat queda para gates, bloqueos y el
informe final. Fail-open: si el sistema de tasks o la publicación del artifact
no están disponibles, el run sigue y lo dice en el informe final.

## Improvement log

<!-- Append-only. /flywheel-run añade una entrada fechada cuando un run revela
     un refinamiento durable. Vacío al crearse. -->

### 2026-09-09 — la regla 6 permite actualizar el comentario que encabeza `TAREAS`

El ensayo (`dismiss-ad-banner`, commit `4398575`) cumplió la regla 6 al pie de
la letra —solo el array— y dejó encima un `// Registro de tareas. Hoy una; el
orden es el de ejecución.` que ya era falso: había dos. Un contrato que produce
un comentario mentiroso en cada alta envejece el composition root a cada
ejecución, y ninguna suite lo detecta. La regla pasa a incluir explícitamente
ese comentario, y solo ese: el resto de `main.js` sigue intocable.

### 2026-09-09 — el comentario de `TAREAS` deja de contar, y la regla 6 vuelve a ser estrecha

La entrada anterior eligió la rama equivocada: mantuvo el invariante (un
recuento a mano en un comentario) y nombró a un encargado de recordarlo en cada
alta. La regla 6 pasó así a conceder permiso para editar una línea del
composition root con el único fin de dar servicio a un dato que el fichero no
tiene motivo para llevar, y un run que la siguiera al pie de la letra pero
juzgara mal «cuántas tareas hay» dejaba la misma mentira con una regla
apuntándola.

El arreglo durable es borrar el invariante, no vigilarlo: `main.js` dice ahora
`// Registro de tareas: el orden del array es el de ejecución.`, sin recuento.
Nada envejece, ninguna regla hace falta, y la regla 6 recupera su forma
estrecha —solo el array— que además es revisable en un diff. Un test no era la
vía: comprobar que un comentario dice la verdad exige parsear prosa.

### 2026-09-09 — el emparejamiento task↔target↔`TAREAS` pasa de regla a suite

Las reglas 5 y 6 pedían a cada run *recordar* dos invariantes que ninguna suite
comprobaba para un target nuevo: que `task.targetId` case con la clave de
`targets.js` y que la task quede registrada en `TAREAS`. `config.test.js`
recorría `Object.keys(targets)`, así que cubría el lado del target de toda alta
futura; el lado de la task y el del registro estaban cubiertos solo para
`close-loot-bag`, y por nombre (`runner.test.js` E2). Un alta con un `targetId`
mal escrito, o que creara el fichero y olvidara la línea de `TAREAS`, salía con
la suite verde y exit 0.

Es el hueco de la lección «un guardián que escanea un directorio no cubre el
código que nace fuera de él», un nivel más arriba: el guardián estaba atado a
un nombre en vez de al directorio donde el proceso va a escribir.
`config.test.js` recorre ahora `src/tasks/` y `main.js` y comprueba las dos
direcciones, más la forma del target-id de la regla 1. Comprobado en rojo: con
el `targetId` alterado falla el emparejamiento; con `TAREAS` vacío fallan las
dos direcciones del registro.

### 2026-09-09 — `version` recupera el rastro de dos revisiones que no se anotaron

Dos revisiones deliberadas de las reglas fijas aterrizaron sin entrada de log y
sin subir `version`: «un update conserva lo ya calibrado» (regla 3) y «el input
`verify=` manda sobre la inferencia» (regla 5). El log y `version` son el único
registro de cambios del contrato: en cuanto se sabe incompleto, ninguno de los
dos sirve para decir qué revisión ejecutó un run pasado —y el artefacto del
ensayo, que se anuncia como «contrato v1», ya no se podía situar—. Quedan
anotadas aquí y `version` pasa a 3 con esta tanda.

También se corrigen dos contradicciones de la tabla de Inputs contra las reglas
que gobiernan esos campos: prometía `default target-gone` para `verify` cuando
la regla 5 lo *infiere* de la idea, y una clase de caracteres para el id que
admitía guion inicial y final, que la regla 1 rechaza. Una tabla de entrada que
promete lo que el runtime no hace es peor que una que remite a la regla.

### 2026-09-17 — la lista de campos de la regla 3 alcanza al schema, y `version` pasa a 4

El alta de `craft-and-close-smoker` (ahumadero: «Crear» y luego «✕ CERRAR»)
necesitaba dos campos que la regla 3 no nombraba: `tapSequence`, que el núcleo
soporta desde el spec `tap-sequence`, y `baseResolution`, sin la cual un juego
en horizontal escala sus coordenadas contra una base vertical y las manda a
cualquier sitio. Los dos llevaban desde entonces en `DATA.md` §Schema, que este
contrato declara canónico: la regla 3 enumeraba un subconjunto de su propia
fuente, así que un run que la siguiera al pie de la letra escribiría una entrada
incompleta sin saberlo. La regla remite ahora al schema en vez de competir con él.

Segundo hallazgo del mismo run, ANOTADO Y NO CORREGIDO —le toca al owner, porque
cambia qué se le permite tocar a un alta—: `test/main.test.js` dobla solo la capa
device y fija la lista REAL de `src/config/targets.js`, así que toda alta pone
cinco casos en rojo por recuento. Es una trampa para el guardrail «nunca relajar
un test»: el camino corto es bajar la aserción, y el correcto es derivar el
recuento de la config, que es lo que este run hizo. Mientras la regla 7 no lo
diga, cada alta futura vuelve a descubrirlo desde cero.
