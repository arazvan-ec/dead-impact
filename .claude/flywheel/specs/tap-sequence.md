# Spec: tap-sequence — una automatización que pulsa varios puntos en orden

**Slug:** tap-sequence · **Created:** 2026-09-16 · **Status:** **firmado el 2026-09-16; plan escrito y pendiente de aprobación** (`.claude/flywheel/specs/tap-sequence.plan.md`, 8 tareas, el paso arriesgado es T4) — al aprobarlo, `/flywheel-work`. Nada de esto está implementado · **Backlog:** docs/BACKLOG.md

Hoy una automatización pulsa UN punto. La secuencia «cuando se abra el
ahumadero, pulsa Crear y después Cerrar» solo se puede montar con dos
automatizaciones, y que funcionen en ese orden es una propiedad EMERGENTE —un
tap por frame (`watcher` regla 6) más el cooldown de la que acaba de pulsar—
que depende del orden de grabación y que nadie declara ni comprueba. Este spec
convierte esa secuencia en algo que se declara, se valida y se puede grabar.

Definición de producto: `CLAUDE.md` §1 dice que el repo existe para «eliminar
taps manuales repetitivos». Una interacción de dos toques seguidos es el mismo
problema, no uno nuevo; lo que cambia es CÓMO se pulsa, y por eso recorre el
ciclo en vez de ir por `add-tap-task`.

## R — Requirements

In scope:

- Una entrada del store puede declarar **N puntos de acción en orden**, con una
  espera propia entre uno y el siguiente, disparados por UN solo disparador.
- El grabador del móvil sabe capturar esos N puntos sin volver al ordenador.
- **Compatibilidad total**: una automatización de un tap —las que existen hoy,
  con `tapAt` o sin él— se comporta exactamente igual, mismo número de taps y
  mismo cooldown. No se migra nada.
- Los stops, el `dryRun` y el `mode` siguen mandando sobre cada paso.

Out of scope (primer corte, y cada uno con su motivo):

- **Condicionar un paso a lo que se ve** («pulsa B solo si aparece X»): cada
  paso posterior al primero se pulsa a ciegas. Condicionar exige un verify por
  paso, y el verify a ciegas ya se sabe que es el punto débil del sistema
  (`task-machine` §`verificar`, casos `no-baseline`/`below-noise`). Dos
  automatizaciones siguen siendo la respuesta para eso.
- **Editar o reordenar la secuencia desde el panel**: se regraba. El panel
  conmuta modos y nada más (spec `overlay-config-mode`).
- **Esperas aleatorias por paso**: `waitMs` es fijo; lo humano sigue siendo el
  jitter del punto y la duración del toque (`humanize`).

## E — Entities

El cambio de datos es UN campo en la entrada del store. Fuente canónica del
schema: `.claude/flywheel/DATA.md` §Schema — este spec lo modifica, no lo copia.

| Campo | Hoy | Con este spec |
| --- | --- | --- |
| `tapAt` | `{x, y} \| null` — null = pulsar el punto del match | igual, sin tocar |
| `taps` | — | `[{x, y, waitMs?}]`, opcional, 2..8 pasos |

Invariantes:

- `tapAt` y `taps` son **excluyentes**: una entrada con los dos no es
  ambigua para el código, pero sí para quien la lee, y una entrada que se lee
  mal se calibra mal. `validate` la rechaza.
- Los puntos de `taps` están en la `baseResolution` **de la entrada**, igual
  que `tapAt` (D4: la del móvil que la grabó, no la de `settings`).
- `waitMs` ausente vale `cooldownMs` de la entrada: el mismo ritmo que ya
  separa un tap de su verify.

Estado de la máquina (`task-machine`), campos nuevos: `paso` (índice dentro de
la secuencia) y la fase que lo sostiene.

## A — Approach

**La secuencia la lleva la máquina de estados**, que emite UN `TAP` por `step()`
y un `SLEEP` de `waitMs`, avanzando su índice hasta el último paso; entonces
entra en COOLDOWN y verifica como hoy. El watcher no cambia: su regla «un tap
por frame» sigue intacta porque la máquina nunca emite dos TAP en el mismo step.

Rechazado: **la ráfaga dentro de una acción** — un `TAP` que lleve la lista y
que el adaptador ejecute con `press()` y `sleep()` en medio. Es menos código y
más rápido, y por eso es tentador; se descarta por tres cosas:

1. Bloquearía el bucle durante toda la ráfaga. El ■ de la burbuja se consulta
   una vez por vuelta (`watcher` regla 1): con una ráfaga de 8 pasos y esperas,
   el owner pulsa ■ y no pasa nada durante segundos, **con taps reales saliendo**.
2. La política (cuántos pasos, cuánto esperar, cuándo parar) se iría al
   adaptador, que es justo lo que `CLAUDE.md` §Convenciones y el reparto
   máquina/adaptador prohíben.
3. Los stops dejarían de aplicarse entre paso y paso: `maxTaps` no puede cortar
   dentro de una llamada que ya está corriendo.

El precio de la opción elegida, dicho claro: entre paso y paso pasa un frame
(≈`waitMs` + lo que tarde la vuelta), así que la secuencia es **más lenta** que
una ráfaga. A cambio, cada paso se registra en el log por separado, el ■ corta
en medio y los stops cuentan de verdad.

## S — Structure

| Fichero | Cambio |
| --- | --- |
| `.claude/flywheel/DATA.md` | `taps` en §Schema, con sus invariantes |
| `src/core/config-validate.js` | valida `taps` y la exclusión con `tapAt`; normaliza los dos a una lista interna, para que la máquina tenga un solo camino |
| `src/core/task-machine.js` | fase de secuencia, índice de paso, un TAP por step |
| `src/core/recorder-machine.js` | captura N puntos de acción en vez de uno |
| `src/autojs/overlay.js` | el marco señala el paso en curso; preguntar «¿otro punto?» tras cada uno |
| `docs/DEVICE-SETUP.md` | §7, grabar una secuencia |
| `src/core/target-resolver.js` | **sin cambios**: sigue traduciendo UN ancla |
| `src/core/watcher.js`, `main.js` | **sin cambios**: el cableado no distingue |

Que `watcher.js` y `main.js` no se toquen es la comprobación de que el diseño
encaja donde debe. Si el plan acaba abriéndolos, el enfoque está mal elegido.

## O — Operations

1. `DATA.md`: declarar `taps` y sus invariantes (es la fuente; todo lo demás
   apunta aquí).
2. `config-validate`: validar y normalizar. Una entrada inválida cae en la
   cuarentena que ya existe (`main.js` §componer), no tumba el arranque.
3. `task-machine`: la fase de secuencia con su tabla de casos —un paso, N
   pasos, stop a mitad, `dryRun`, `mode: detect`.
4. `recorder-machine`: N puntos, con el evento de «ya está» y el rechazo de una
   secuencia de un solo punto (eso es un `tapAt`, no una secuencia).
5. `overlay`: el flujo de grabación, apoyado en el marco que ya señala el punto.
6. `DEVICE-SETUP` §7 y `BACKLOG`.

## N — Norms

- Rhino: nada de la lista de `test/rhino-compat.test.js` §REGLAS, y **ningún
  nombre de nivel superior repetido** entre ficheros de `src/` y `main.js`.
- `src/core/` es JS puro; solo `main.js` requiere entre directorios.
- La política vive en la máquina; los adaptadores ejecutan efectos.
- Cada cambio de comportamiento con su test, y el test **comprobado por
  mutación**: si revertir el arreglo no lo pone rojo, no vigila nada.
- Los textos que ve el owner viven donde ya viven los del mismo flujo
  (`recorder-machine`), y los avisos que preceden a una captura van por
  `STATUS`, nunca por `TOAST` (un toast es ventana del sistema y sale dentro
  del PNG).

## S — Safeguards

- **`maxTaps` cuenta cada paso, no cada secuencia.** Con 5 pasos, un techo de
  50 son 10 secuencias, y esa es la lectura correcta: el techo existe para
  acotar dedos fantasma, no ciclos.
- **Un stop a mitad de secuencia corta y no deja nada pendiente**: el state
  vuelve a un punto del que se puede seguir sin repetir pasos ya dados.
- **`dryRun` y `mode` suprimen TODOS los pasos**, no solo el primero. Un
  `detect` que ejecutara el paso 2 sería la peor sorpresa posible.
- **Límites duros**: 2..8 pasos y `waitMs` en [100, 5000]. Una secuencia larga
  a ciegas es exactamente el dedo fantasma que el repo evita.
- **El verify es del final**: `target-gone` mira si el disparador se fue tras el
  último paso. Un verify por paso no es observable sin evidencia por paso.
- **Compatibilidad comprobada, no supuesta**: un caso de tabla afirma que una
  entrada con `tapAt` produce la misma secuencia de acciones que hoy.
- **Grabar sigue sin pulsar nada**: el picker se come los toques también
  mientras se marcan los N puntos.

## Success metric

`bash run-tests.sh` termina en 0 con la suite ampliada, y esa suite incluye —
como casos afirmables, no como comentario:

1. una entrada de 3 pasos produce exactamente 3 `TAP` en ese orden, cada uno
   con su `SLEEP` intermedio;
2. `maxTaps` alcanzado a mitad de secuencia corta y emite `STOP`;
3. `dryRun: true` y `mode: 'detect'` registran los 3 taps y ejecutan 0;
4. una entrada con `tapAt` (sin `taps`) produce exactamente la misma lista de
   acciones que produce hoy;
5. una entrada con `tapAt` **y** `taps` queda en cuarentena por `validate`.
