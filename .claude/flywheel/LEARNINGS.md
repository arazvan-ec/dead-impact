# flywheel learnings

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
