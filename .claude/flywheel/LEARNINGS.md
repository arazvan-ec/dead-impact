# flywheel learnings

## gotcha: cinco streams pueden cumplir el contrato cada uno y no conectar ninguno

<!-- fw: type=gotcha; date=2026-09-13; files=main.js,src/autojs/overlay.js,test/autojs-overlay.test.js,.claude/flywheel/specs/overlay-config-mode.plan.md; spec=overlay-config-mode; branch=claude/plugin-update-job-6-mlnnl1; evidence=el e2e con modulos reales (F1) fallo en el primer intento con `Cannot read properties of undefined (reading 'minRectPx')`; las 33 notas de contrato de los cinco PRs no mencionaban ninguno de los cuatro fallos -->

Los cinco streams de `overlay-config-mode` cerraron en verde, con 493 tests y 33
notas de «este contrato roza». Al juntar los módulos reales aparecieron **cuatro
contratos rotos que ninguna nota vio**, y los cuatro tienen la misma forma: un
elemento del contrato cuyo **productor y consumidor viven en streams distintos y
no tienen dueño escrito**. La máquina leía settings de su state y el adaptador la
iniciaba sin ellos; la máquina esperaba un evento `ACTION` que nadie traducía; el
adaptador pasaba el `status` del store donde la máquina espera su `reason`; y el
bucle releía `cfg.mode` «porque el panel puede cambiarlo» sin que nadie se lo
contara. Cada lado estaba bien.

Dos reglas: **el primer paso del job de integración es un e2e con los módulos
reales, no más tests unitarios** —es lo único que ejecuta las costuras—, y al
escribir un plan, **todo elemento del contrato que cruza de un stream a otro
necesita dueño nombrado** (quién lo emite, quién lo traduce). Las notas de
contrato detectan lo que roza; lo que **falta** no lo nota nadie desde dentro de
su stream.

## gotcha: una validación que deduce la capa por el id no puede vigilar un campo por capa

<!-- fw: type=gotcha; date=2026-09-13; files=src/core/target-store.js,src/core/config-validate.js,main.js; spec=overlay-config-mode; branch=claude/plugin-update-job-6-mlnnl1; evidence=/flywheel-review (security) lo reprodujo sobre el codigo real: fundido.demo.fallback {enabled:true} con validate → {"ok":true} y cfg.fallback.enabled → true; test 'merge descarta `fallback` de la capa device aunque el id sea del repo' -->

La salvaguarda mayor del spec —el tap a ciegas por coordenadas no se enciende
desde el móvil— se implementó como «`fallback` prohibido en la capa device», y
`validate` decidía la capa con `sourceOf(id, repoTargets)`: por el **id**, no por
de dónde vino el campo. Como el `merge` aplana las capas antes, un registro
device con el id de un target del repo contaba como repo y su `fallback` pasaba
entero. Nadie lo vio en tres revisiones de PR porque cada capa, por separado,
cumplía su regla.

La regla: **cuando un merge aplana capas, una prohibición POR CAPA solo se
sostiene donde las capas siguen separadas** — en el propio merge, por
construcción, no en el validador de aguas abajo. Y el aviso se queda donde
todavía se ven las dos capas crudas (aquí, el composition root), o la
prohibición se cumple en silencio, que para el owner es indistinguible de que no
exista.

## decision: un plan ya repartido se enriquece por columna, no renumerando sus tareas

<!-- fw: type=decision; date=2026-09-09; files=.claude/flywheel/specs/close-loot-bag.plan.md,.claude/flywheel/specs/overlay-config-mode.plan.md; spec=overlay-config-mode; branch=claude/update-flywheel-plugin-i93ina; evidence=flywheel 0.39.0 fija el bloque `### T<n>` con `- route:`; los dos planes del repo son tablas con ids A1/C7/D3 citados por 16 issues, sus prompts de job y §Salvaguardas; `plan-route.sh` solo parsea el bloque -->

Al llegar el routing P27 (flywheel 0.39.0) los dos planes ya estaban aprobados y
uno repartido en ocho sesiones. Adoptar el formato del skill al pie de la letra
—bloques `### T<n>`— exigía renumerar A1…F8 a T1…T45, y esos ids son la
referencia de las issues, de los prompts de arranque ya publicados y de la tabla
de salvaguardas. Peor: `CLAUDE.md` §Prompts de job prohíbe a las sesiones hijas
arreglar un contrato que no encaja, así que la renumeración las habría dejado
leyendo un plan que no cita su issue, sin poder corregirlo.

Se añadió una columna `Route` a las tablas. La regla que sale de aquí:

- **Un formato nuevo se retrofitea por adición mientras los ids sean una clave
  externa.** Lo que la herramienta necesita (el tier por tarea) casi nunca es lo
  mismo que su sintaxis (el bloque); si el dato cabe sin tocar la clave, cabe.
- **El precio se escribe en el sitio donde se paga.** `plan-route.sh` no linta
  una tabla: sale con exit 2. Está anotado en §Tareas de los dos planes, no aquí
  ni en un backlog, porque quien lo va a sufrir es quien abra el plan.
- **La deuda muere sola.** No hay tarea de migración: el próximo plan escrito de
  cero nace en formato bloque y se lintará. Migrar los viejos costaría los
  contratos y no compraría nada — su trabajo o está hecho o está repartido.

Corolario sobre el propio routing: un job es una sesión pero sus tareas no
comparten tier (el Job 3 abre en `opus/high`, baja a `sonnet` y vuelve a subir).
La tabla es una previsión, no un techo: la regla de escalar al segundo rojo la
pisa siempre.

## decision: un modo «solo observa» que no corre la máquina no puede enseñar lo que hay que verificar

<!-- fw: type=decision; date=2026-09-09; files=.claude/flywheel/specs/overlay-config-mode.md,.claude/flywheel/specs/overlay-config-mode.plan.md; spec=overlay-config-mode; pr=26; branch=claude/simplify-pr-review-workflow-he9vpq; evidence=§R prometía «un dryRun por automatización», §A lo implementaba sin `step` y O.7.3 pedía el tap resuelto antes de armar la acción: sin `step` no se emite TAP, no se llama a `toTap` y no existe tap resuelto — criterio de aceptación irrealizable en el orden escrito -->

`detect` nació como observación pura (match, contador, sin `step`) por una
optimización: ahorrar el `step` por frame. Pero el frame ya paga `screen.match`,
que es lo caro; lo que se ahorraba era un reducer puro sobre un estado pequeño.
A cambio, el modo dejaba sin verificar precisamente el campo que más fácil se
graba mal —`tapAt`, que además se escala por `baseResolution`— hasta que la
acción ya estaba armada. Y como el `dryRun` es **global**, comprobarlo con
varias automatizaciones en marcha obligaba a parar las que funcionan.

La enmienda A2 lo resuelve por el lado del producto: `detect` y `act` son la
misma máquina y difieren en **una sola cosa**, si se ejecuta el gesto. Dos
corolarios que valen para cualquier modo «simulado»:

- **Lo suprimido no debe consumir recursos compartidos — y hay que enumerarlos
  todos.** Un tap logueado no gasta el slot de tap del frame: si lo gastara,
  observar una automatización dejaría sin pulsar a otra que sí trabaja. Pero el
  slot **sí** lo consumen las de `act` aunque el dryRun global esté puesto,
  porque ahí la simulación tiene que ser fiel a lo que pasaría sin él.

  El slot era el recurso compartido **evidente**, y cerrarlo dejó abierto el
  otro: **el ritmo**. El bucle dormía el máximo de los `SLEEP` emitidos, así que
  la que acaba de pulsar (`cooldownMs` 800) frenaba a las que solo escanean
  (`scanIntervalMs` 400) — y con `detect` corriendo la máquina, eso incluía a
  una que solo se estaba observando. La misma fuga, por otro canal, escrita tres
  reglas más abajo en el mismo contrato. Lección: al aislar un modo simulado,
  **listar todos los recursos que el bucle comparte** (el slot, el reloj, el
  frame, los contadores) y decidir uno por uno, en vez de cerrar el que dio
  origen a la discusión. El arreglo —un vencimiento por automatización en vez de
  una espera global— además hizo verdad una optimización que el spec ya
  prometía: coste por frame proporcional a los detectores **vencidos**, y cero
  captura cuando todas están en cooldown.
- **No exceptuar los stops.** Se consideró que en `detect` no corrieran los
  contadores ni los stops; se descartó porque era un caso especial sobre la
  máquina compartida, y porque una plantilla que no matchea parándose sola por
  `maxConsecutiveMisses` es justo lo que quieres ver al calibrar.

Queda una limitación aceptada y escrita: `detect` dice **dónde** pulsaría, no si
ganaría el frame frente a otra en `act`. Un modo simulado que no comparte los
recursos en disputa no puede simular la disputa; conviene decirlo en el spec en
vez de que lo descubra el owner en el móvil.

La señal que lo destapó: un criterio de aceptación (O.7.3) que ninguna de las
dos secciones que lo implementan podía satisfacer. Cuando §R y §A del mismo spec
describen la misma cosa con verbos distintos («calibrar» vs «observar»), el
criterio de aceptación es lo que revela cuál de los dos es el que manda.

## pattern: un contrato copiado en un plan son N+1 copias, así que deduplicar es un gate de aprobación

<!-- fw: type=pattern; date=2026-09-09; files=.claude/flywheel/specs/overlay-config-mode.plan.md,CLAUDE.md; spec=overlay-config-mode; pr=26; branch=claude/simplify-pr-review-workflow-he9vpq; evidence=/simplify (4 agentes) sobre el diff de #26: 6 contratos copiados de fuentes que ya los poseen, 3 escrituras de estado vivo y 1 cifra derivada falsa, en un plan que se reparte en 8 prompts de job -->

`CLAUDE.md` fijaba «no duplicar contratos» mirando el salto issue→plan. El salto
caro es el otro: **plan→sus fuentes**. Un contrato copiado en el plan lo heredan
los N prompts de job que citan esa sección, así que son N+1 copias antes de que
corra un test — y las sesiones tienen prohibido arreglarlo («un contrato que no
encaja no se cambia, se anota en el PR»), de modo que el defecto llega entero al
job de integración habiendo pasado por N suites en verde.

La consecuencia de flujo: el PR de un plan pasa `/simplify` **antes** de
mergearse, porque aprobar es mergear y ese es el último punto barato. Y el
reparto es distinto al de código: lo que sale de reuse/simplificación se aplica
(quitar una copia no cambia ninguna decisión), lo que sale de altitud —el
reparto en jobs, las dependencias, dónde vive una salvaguarda— se lleva a la
review, porque aprobar el plan es firmarlo y esa firma es del owner.

Señal barata de que un plan está copiando: cita una fuente **y** la reimprime a
continuación («La de close-loot-bag, sin cambios: ES5 + …»). La cita sola era
suficiente; lo que sigue es la copia.

## gotcha: dos copias de una regla no se detectan releyendo el plan, sino comparándolas entre sí

<!-- fw: type=gotcha; date=2026-09-09; files=.claude/flywheel/specs/overlay-config-mode.plan.md; spec=overlay-config-mode; pr=26; branch=claude/simplify-pr-review-workflow-he9vpq; evidence=§Store daba cfg.fallback.enabled = (target.fallback.enabled === true) y §config-validate (target.fallback && target.fallback.enabled) === true para la misma regla; y «los 451 tests de runner.test.js» son 20 tests en 451 líneas (node --test → # tests 20; wc -l → 451), contra los 166 de la suite que el propio plan cita -->

El plan de overlay-config-mode enunciaba la regla «`fallback` ausente =
deshabilitado» en dos secciones, y las dos copias ya habían divergido: una
expresión lanzaba justo en el caso que la regla existe para permitir (un target
sin `fallback`), y la otra tenía la guarda. Ninguna de las dos se lee mal por
separado; el defecto solo existe en la comparación. Lo mismo con `region`
validada contra la `baseResolution` «del propio target» en un sitio y «efectiva»
en otro: dos comportamientos, y el job que las lea elige.

Corolario para las cifras: «los 451 tests de `test/runner.test.js`» eran sus
líneas (son 20 tests), y contradecían los 166 de la suite que el mismo plan cita
370 líneas antes. Toda cifra derivada del repo que se escribe en un plan es una
copia con fecha de caducidad, y ésta además sostenía un argumento («`runner.js`
no se toca porque tiene 451 tests detrás»). Se comprueban ejecutando el comando,
no releyendo, y si no sostienen nada se quitan.

## gotcha: uniformar un merge por capas puede tirar una salvaguarda que sostenía la asimetría

<!-- fw: type=gotcha; date=2026-09-08; files=src/core/config-validate.js,test/config-validate.test.js; spec=close-loot-bag; pr=23; branch=claude/job-5-close-loot-bag-m69xs4; evidence=hallazgo High de reviewer-correctness sobre el commit eeede3d; el test nuevo comprobado rojo sin el arreglo (fail 1) y verde con él -->

`effective()` copiaba `cfg.fallback` solo del target y el resto de claves
anidadas solo de settings: una inconsistencia real (un override de otra capa se
perdía en silencio). Al uniformarlo a `settings ⊕ target ⊕ task` desapareció
una invariante que nadie había escrito porque la sostenía la propia asimetría —
que una task **no puede** encender `fallback.enabled`, la salvaguarda mayor del
spec. La lección: antes de generalizar un caso especial, preguntar qué impedía
ese caso especial, porque a veces impedía algo a propósito. El arreglo mantiene
la generalización y **rechaza** con error el `enabled` declarado fuera del
target, en vez de ignorarlo: ignorarlo en silencio era el defecto original.

## gotcha: un guardián que escanea un directorio no cubre el código que nace fuera de él

<!-- fw: type=gotcha; date=2026-09-08; files=test/rhino-compat.test.js,main.js; spec=close-loot-bag; pr=23; branch=claude/job-5-close-loot-bag-m69xs4; evidence=inyectado `?.` en main.js: con el guardián ampliado el test se pone rojo y señala main.js:142; antes pasaba verde -->

`test/rhino-compat.test.js` escanea `src/` para prohibir la sintaxis que Rhino
no soporta. `main.js` corre en Rhino igual (es el `main` de `project.json`) pero
vive en la raíz, así que nació fuera del escaneo y un `?.` allí habría pasado la
suite para petar en el móvil. Todo guardián definido por directorio hereda este
hueco en cuanto el proyecto crea código válido fuera de él; se cierra añadiendo
el fichero por nombre **y** comprobando el camino rojo (inyectar la construcción
prohibida y ver el fallo), que es lo único que distingue un guardián de un test
que pasa por vacuidad.

## pattern: en un reparto por streams, lo que se rompe no son los contratos sino sus huecos

<!-- fw: type=pattern; date=2026-09-08; files=.claude/flywheel/specs/close-loot-bag.plan.md; spec=close-loot-bag; pr=23; branch=claude/job-5-close-loot-bag-m69xs4; evidence=Job 5: el caso compuesto con los módulos reales de los 4 streams pasó a la primera; de las 7 notas de contrato abiertas, 4 se ratificaron sin tocar código y 3 exigieron cambio -->

Cuatro sesiones en paralelo contra los contratos del plan compusieron a la
primera: firmas, formas de datos y reglas de la máquina encajaron sin ajustes.
Lo que sí hubo que resolver fueron los **huecos** del contrato — lo que no
fijaba: qué capa puede declarar qué, si las entradas de log son strings u
objetos, si un `reason` cubre uno o dos casos. De ahí dos consecuencias para el
próximo reparto: el plan gana más fijando esos detalles que refinando las
firmas, y el job de integración hay que reservarlo para esa agenda (cada stream
deja su nota de «esto no encaja» y el integrador las cierra con test), no para
pegar módulos.

## decision: flywheel se instala SOLO vendored, nunca marketplace a la vez
<!-- fw: type=decision; date=2026-09-07; files=.claude/settings.json,CLAUDE.md; pr=1; branch=claude/autojs6-android-click-automation-erp4us; evidence=review de PR #1 verificada contra hooks/hooks.json de xmarks -->

Habilitar el marketplace (`extraKnownMarketplaces` + `enabledPlugins`) junto a
la copia vendored registra dos veces los mismos cuatro hooks y crea dos juegos
de comandos (`/flywheel:spec` vs `/flywheel-spec`) con skew de versiones entre
sí y entre local y web. La copia vendored cubre ambos entornos y se actualiza
con `/flywheel-update`; el marketplace no debe re-habilitarse en este repo.

## decision: en DATA.md un write aterriza cuando está commiteado, no staged
<!-- fw: type=decision; date=2026-09-07; files=.claude/flywheel/DATA.md; pr=1; branch=claude/autojs6-android-click-automation-erp4us; evidence=review de PR #1 (un write staged se pierde con git reset/stash) -->

El criterio «staged» del ejemplo upstream es insuficiente aquí: la convención
del owner es commit atómico por cambio lógico, así que los `/flywheel-run`
commitean su resultado como parte de la ejecución. DATA.md es además el
canónico del schema persistido; specs y contratos lo referencian en vez de
duplicar campos (evita drift entre dos fuentes).

## decision: el prompt de cada job lleva el contexto resuelto, no lo hace redescubrir
<!-- fw: type=decision; date=2026-09-08; files=CLAUDE.md; pr=15; branch=claude/job-0-inicio-t7k8xo; evidence=sesión del Job 0: ~10 llamadas de herramienta gastadas en averiguar estado del repo, versión de Node y forma de la suite antes de la primera línea -->

Un prompt de job que solo describe la tarea obliga a cada sesión a redescubrir
el repo: cómo se ejecuta la suite, qué hay en `src/`, qué sintaxis rechaza
Rhino, qué versión de Node. Con streams en paralelo ese coste se multiplica por
el número de sesiones y se paga entero antes de escribir código. La norma
(CLAUDE.md §Prompts de job) fija los siete bloques del prompt, con dos límites:
el prompt **apunta** a los contratos del plan y nunca los copia (una copia en el
issue deriva en silencio del plan, que es la única fuente), y cada sesión
comenta en su issue sus transiciones de estado, porque «abierto» no distingue
«sin empezar» de «en curso» y eso provoca trabajo duplicado.

## gotcha: `node --test test/` falla en Node 22 — la suite necesita el glob
<!-- fw: type=gotcha; date=2026-09-08; files=run-tests.sh,test/rhino-compat.test.js; pr=14; branch=claude/job-0-inicio-t7k8xo; evidence=ejecutado en Node v22.22.2 con y sin test/mocks/ presente: exit 1 en ambos casos; con el glob, exit 0 -->

`run-tests.sh` usa `node --test test/*.test.js` y no `node --test test/`. El
plan lo justificaba porque la forma con directorio trataría `test/mocks/*.js`
(Stream D) como suites vacías; al comprobarlo resultó ser peor: **falla también
con `test/` sin mocks**. No «arreglar» el glob.

Corolario para cualquier guardián que escanee un directorio todavía vacío
(`test/rhino-compat.test.js` escanea `src/`): pasa verde por vacuidad. Se
acompaña de tests unitarios sobre el propio detector y se comprueba su camino
rojo inyectando el dato inválido, o no está probando nada.
