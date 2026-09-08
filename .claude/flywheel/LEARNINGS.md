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
