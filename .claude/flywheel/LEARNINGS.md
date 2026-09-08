# flywheel learnings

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
