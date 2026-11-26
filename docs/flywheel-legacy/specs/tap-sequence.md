<!-- origen: flywheel-legacy -->
> **Origen: flywheel (legado).** Escrito con el proceso anterior y congelado el
> 2026-11-26. Sirve de referencia; el trabajo nuevo va en `docs/plans/` (pstack).

# Spec: tap-sequence — una automatización que pulsa varios puntos en orden

**Slug:** tap-sequence · **Created:** 2026-09-16 · **Status:** **IMPLEMENTADO y VERIFICADO** (2026-09-16) — las nueve tareas cerradas: T1 (schema) y T9 (guía) delegadas, Stream A (#57) y Stream B (#58) en paralelo, y la costura entre ambos cosida por la coordinadora en `test/tap-sequence-costura.test.js`. `/flywheel-verify` en PASS: 664 tests verdes y los OCHO puntos de la métrica con su caso nominal. Falta lo que ningún test en Node puede dar: probarlo en el móvil. Siguiente: `/flywheel-compound` · **Backlog:** docs/BACKLOG.md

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
- **Adyacencia**: mientras una secuencia está en curso, ninguna otra
  automatización pulsa entre sus pasos. Declarar el orden sin declarar esto
  dejaría «Crear → lo que gane ese frame → Cerrar», que es justo el accidente
  que el spec dice evitar.
- **Aborto por disparador ausente**: si al ir a dar un paso el disparador ya no
  está, la secuencia se corta. Los pasos son ciegos, y la pantalla que se
  esperaba ya no está debajo.
- El grabador del móvil sabe capturar esos N puntos sin volver al ordenador.
- **Compatibilidad total**: una automatización de un tap —las que existen hoy,
  con `tapAt` o sin él— se comporta exactamente igual, mismo número de taps y
  mismo cooldown. No se migra nada.
- Los stops, el `dryRun` y el `mode` siguen mandando sobre cada paso.

Out of scope (primer corte, y cada uno con su motivo):

- **Condicionar un paso a un target PROPIO** («pulsa B solo si aparece X», con X
  distinto del disparador): exige un detector y un verify por paso, y el verify
  a ciegas ya se sabe que es el punto débil del sistema (`task-machine`
  §`verificar`, casos `no-baseline`/`below-noise`). Dos automatizaciones siguen
  siendo la respuesta para eso.
  Ojo con la frontera: mirar si el DISPARADOR sigue ahí **sí** entra (§R,
  aborto). No es un verify por paso —es la observación que el watcher ya hace en
  todo frame para toda automatización vencida, y que ignorarla era tirar algo ya
  pagado.
- **Editar o reordenar la secuencia desde el panel**: se regraba. El panel
  conmuta modos y nada más (spec `overlay-config-mode`).
- **Esperas aleatorias por paso**: `waitMs` es fijo; lo humano sigue siendo el
  jitter del punto y la duración del toque (`humanize`).

## E — Entities

El cambio de datos es UN campo en la entrada del store. Fuente canónica del
schema: `docs/flywheel-legacy/DATA.md` §Schema — este spec lo modifica, no lo copia.

| Campo | Hoy | Con este spec |
| --- | --- | --- |
| `tapAt` | tal y como lo declara `DATA.md` §Schema | igual, sin tocar |
| `tapSequence` | — | `[{x, y, waitMs?}]`, opcional, 2..8 pasos. El PRIMER elemento puede ser `null`, con el mismo significado que `tapAt: null` — pulsar el punto del match |

Invariantes:

- El campo NO se llama `taps`: `state.taps` ya es el contador de taps de la
  máquina, y `cfg` vive dentro del state. `state.taps` y `state.cfg.taps` a un
  carácter de distancia corrompen el contador en silencio, que es la clase de
  fallo que este repo describe como «no da un test rojo evidente».
- `tapAt` y `tapSequence` son **excluyentes**, y se rechaza en las DOS capas:
  `validate` solo ve el fundido repo⊕device y **nunca ve la capa task**
  (`main.js` llama `validate(settings, fundido, targets)`), así que un
  `tapSequence` dentro de una task embebida se colaría entero. Es el mismo
  agujero que el repo ya pagó con `fallback.enabled`, y por el que `effective`
  lleva hoy una comprobación por capa.
- Un paso `null` solo vale el PRIMERO: los siguientes son ciegos por definición
  y no tienen match al que anclarse.
- Los puntos de `tapSequence` están en la `baseResolution` **de la entrada**, igual
  que `tapAt` (D4: la del móvil que la grabó, no la de `settings`).
- `waitMs` ausente vale `cooldownMs` de la entrada: el mismo ritmo que ya
  separa un tap de su verify.

Estado de la máquina (`task-machine`), campos nuevos: `paso` (índice dentro de
la secuencia) y la fase que lo sostiene. El árbitro (`watcher`) gana un dato
derivado: si la automatización que tiene el turno está a mitad de secuencia.

## A — Approach

**La secuencia la lleva la máquina de estados**, que emite UN `TAP` por `step()`
y un `SLEEP` de `waitMs`, avanzando su índice hasta el último paso; entonces
entra en COOLDOWN y verifica como hoy. La regla «un tap por frame» sigue intacta
porque la máquina nunca emite dos TAP en el mismo step.

**Y el árbitro reserva el slot mientras la secuencia dura.** Esto es un cambio
de criterio respecto al primer corte de este spec, que se prohibía tocar
`watcher.js` y llamaba a esa prohibición «comprobación de diseño». Era circular:
validaba que se implementó lo elegido, no que se eligiera bien. El dato duro que
lo tumba está en el código — `slotGastado` se declara DENTRO de cada vuelta
(`watcher.js`), así que entre el paso 1 y el paso 2 otra automatización en `act`
puede llevarse el tap de ese frame. Una secuencia que promete orden y entrega
«Crear → lo que gane ese frame → Cerrar» no resuelve el problema que el spec
enuncia. La adyacencia solo puede declararla quien arbitra, y ese es el watcher
por diseño propio (su cabecera: «lo que sí es suyo, y el runner no tenía, es el
ARBITRAJE entre automatizaciones»).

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
| `docs/flywheel-legacy/DATA.md` | `tapSequence` en §Schema, con sus invariantes |
| `src/core/config-validate.js` | valida `tapSequence` y la exclusión con `tapAt`; normaliza los dos a una lista interna, para que la máquina tenga un solo camino |
| `src/core/task-machine.js` | fase de secuencia, índice de paso, un TAP por step |
| `src/core/recorder-machine.js` | captura N puntos de acción en vez de uno |
| `src/autojs/overlay.js` | el marco señala el paso en curso; preguntar «¿otro punto?» tras cada uno |
| `docs/DEVICE-SETUP.md` | §7, grabar una secuencia |
| `src/core/watcher.js` | UNA regla: quien está a mitad de secuencia se queda el slot del frame |
| `src/core/target-resolver.js` | **sin cambios**: sigue traduciendo UN ancla |
| `main.js` | **sin cambios**: el cableado no distingue |

La comprobación de diseño que queda —ya no circular— es doble: `main.js` no se
toca, y del watcher se toca **solo** la regla del slot. Si el trabajo acaba
abriendo su captura, su ritmo o sus stops, el enfoque está mal elegido.

## O — Operations

1. `DATA.md`: declarar `tapSequence` y sus invariantes (es la fuente; todo lo demás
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

- Rhino: nada de la lista de `test/rhino-compat.test.js` §REGLAS, y el invariante
  de nombres de nivel superior únicos que vigila ese mismo fichero
  (`CLAUDE.md` §Convenciones).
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
- **Un stop a mitad de secuencia corta en el paso en curso y NO se reanuda**: la
  automatización queda `DONE` como cualquier otra. La redacción anterior
  —«vuelve a un punto del que se puede seguir»— prometía algo que la máquina no
  puede dar: `detener()` deja `DONE`, que es terminal, el watcher saca esa
  automatización del run y no hay re-`init`. Un encargo que ninguna
  implementación satisface es lo que manda parar a un job (`CLAUDE.md`
  §Prompts de job, punto 6), así que se corrige aquí y no allí.
- **`dryRun` y `mode` suprimen TODOS los pasos**, no solo el primero. Un
  `detect` que ejecutara el paso 2 sería la peor sorpresa posible.
- **Límites duros**: 2..8 pasos y `waitMs` en [100, 5000]. Una secuencia larga
  a ciegas es exactamente el dedo fantasma que el repo evita.
- **El fallback NO recorre la secuencia**: sigue siendo UN tap verificado por
  `diff`. Decisión tomada durante el trabajo y que el spec no fijaba: los pasos
  2..N solo se dan mientras el disparador sigue visible, y el fallback es por
  definición el caso en que no se ve. Una secuencia a ciegas sobre una pantalla
  que nadie observa es el dedo fantasma que este repo evita.
- **El verify es del final**: `target-gone` mira si el disparador se fue tras el
  último paso. Un verify por paso no es observable sin evidencia por paso.
- **La secuencia se aborta si el disparador ya no está** al ir a dar un paso: el
  resto son taps ciegos sobre una pantalla que ya cambió. Cuenta como fallo, no
  como verify en verde.
- **Un frame perdido no avanza la secuencia ni reescribe su ritmo.** Hoy un TICK
  «solo duerme» `scanIntervalMs`, y el watcher convierte ese SLEEP en el próximo
  vencimiento: sin decidirlo, una captura fallida cambiaría en silencio el hueco
  entre un paso y el siguiente, que es de lo que depende que el paso acierte. El
  paso espera su `waitMs`, y un TICK no lo sustituye.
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
4. una entrada con `tapAt` (sin `tapSequence`) produce exactamente la misma lista de
   acciones que produce hoy;
5. una entrada con `tapAt` **y** `tapSequence` queda en cuarentena, también
   cuando el segundo llega por la capa task, que `validate` no ve;
6. mientras una secuencia está en curso, otra automatización en `act` con hit en
   ese frame NO consume el tap;
7. si el disparador desaparece a mitad, los pasos que quedan no se ejecutan;
8. un primer paso `null` pulsa el punto del match, y un `null` en cualquier otra
   posición se rechaza.
