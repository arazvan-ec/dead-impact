# Mejoras del flujo de trabajo

Registro de mejoras al **flujo** —cómo se trabaja en este repo: herramientas,
gates, normas, contexto que gasta una sesión—, no a lo que el juego automatiza:
eso es `docs/BACKLOG.md` y no se mezclan (sus etiquetas `[add-tap-task]`/`[spec]`
enrutan altas de target, que no es lo que enruta esto).

Cada entrada lleva **la medición que la justifica**. Es la regla de este fichero:
una mejora sin número es una opinión, y una opinión no merece un ciclo.

- Buscar: `/mejoras [consulta]`
- Implementar: `/flywheel-run implementar-mejora <id>`

## Estados

`abierta` · `hecha` (con su commit) · `desaconsejada` (con el número que lo dice).
Las desaconsejadas **se quedan escritas**: si se borran, alguien vuelve a
proponerlas dentro de tres meses y se repite la medición para llegar al mismo
sitio.

## Rutas

- `[directo]` — herramienta, documentación o norma. Se implementa y se commitea.
- `[spec]` — cambia el comportamiento del producto: empieza por `/flywheel-spec`.
- `[upstream]` — vive en flywheel vendored, así que un cambio local lo pisa el
  próximo `/flywheel-update`: el arreglo va a `arazvan-ec/xmarks`.

---

## suite-veredicto — que `run-tests.sh` diga si ha pasado
<!-- fw-mejora: id=suite-veredicto; estado=hecha; ruta=directo; commit=ec384db; fecha=2026-09-17 -->

**Medición.** El reporter TAP por defecto son 140.829 bytes / 4.157 líneas para
669 tests. Una sesión de Claude Code no recibe esa salida: el harness la
persiste a fichero y enseña los primeros 2 KB —los siete primeros `ok`— y nunca
el `# fail N`, que va al final. El veredicto caía fuera de la ventana, así que
saber si la suite había pasado costaba un segundo comando cada vez, y CLAUDE.md
lo exige verde antes de cada push: en el bug de la burbuja (PR #60, 4 commits)
eso son entre 4 y 10 pasos gastados en preguntar algo que el comando ya sabía.

**Hecho.** TAP completo a fichero fuera del repo; stdout lleva el veredicto:
40 bytes en verde, 176 en rojo con el nombre de cada test caído. Código de
salida intacto.

**Check.** `bash run-tests.sh` imprime una línea que empieza por `SUITE VERDE` o
`SUITE ROJA`, y sale 0 / distinto de 0 como antes.

---

## log-primero — un bug de dispositivo empieza por el log
<!-- fw-mejora: id=log-primero; estado=hecha; ruta=directo; commit=598dbcd; fecha=2026-09-17 -->

**Medición.** Sin el log del móvil, las averías que desde fuera se ven igual son
indistinguibles, y la sesión escribe instrumentación defensiva para todas a la
vez. El PR #60 salió con dos commits de instrumentación, uno de documentación y
un único arreglo candidato, cuyo propio comentario declara que la suite solo
puede fijar DÓNDE se captura, no qué pasa en el hilo de la interfaz. Se mergeó
sin verificar porque no había con qué.

**Hecho.** Norma en `CLAUDE.md` §Bug de dispositivo: pedir el log antes de la
hipótesis y parar si no lo hay; nombrar la instrumentación como instrumentación;
decir en el PR lo que la suite no puede fijar.

**Check.** `CLAUDE.md` contiene §«Bug de dispositivo: el log antes que la
hipótesis» y apunta a `docs/DEVICE-SETUP.md` §12.1.

---

## log-persistido — que el log sobreviva a la avería
<!-- fw-mejora: id=log-persistido; estado=abierta; ruta=spec; prioridad=1; spec=.claude/flywheel/specs/log-persistido.md -->

**Medición.** `registrar()` en `main.js:75` es `console.log` y nada más: el log
vive solo en la consola de AutoJS6. Cuando la burbuja muere no queda nada que
entregar, y por eso `log-primero` —que manda pedir el log— hoy se puede cumplir
sin que haya log que pedir. Es la raíz de la depuración a ciegas del PR #60,
no su síntoma.

**Propuesta.** Que `registrar()` escriba además a un fichero acotado en el
dispositivo, para que entregar el log sea copiar un fichero y no transcribir una
consola que ya se ha cerrado.

**Ruta.** `[spec]`: es cambio de comportamiento del producto, así que entra por
`/flywheel-spec` como manda CLAUDE.md §Disciplina. Lo que hay que decidir ahí y
no antes: dónde vive el fichero, cuánto se acota, rotación, y si el sync al repo
lo arrastra o no.

**Check.** Lo fija su spec. Como mínimo: tras una ejecución en el móvil existe
un fichero de log legible, y su tamaño está acotado por contrato.

---

## recall-sin-truncar — no cortar a 500 caracteres la lección que acierta
<!-- fw-mejora: id=recall-sin-truncar; estado=abierta; ruta=upstream; repo=arazvan-ec/xmarks; prioridad=2 -->

**Medición.** El inyector de `SessionStart` corta cada entrada a 500 caracteres
(`session-start.sh`, el corte es literal y no configurable; `FLYWHEEL_LEARNINGS_INJECT`
solo controla **cuántas** entradas, hoy 12). Es el peor de los dos mundos: paga
el contexto y además obliga a un `/flywheel-recall` justo cuando ha acertado. A
la sesión del bug de la burbuja le sirvió la lección correcta —«una ventana
`floaty` no mantiene vivo el script»— cortada. El ledger entero son 31.154 bytes
y 24 entradas: las 3 mejor puntuadas completas más el resto como títulos caben
en **menos** de los 5.947 bytes que gasta hoy.

**Ruta.** `[upstream]`: `session-start.sh` es flywheel vendored y un cambio local
lo pisa el próximo `/flywheel-update`. El arreglo va a `arazvan-ec/xmarks`, que
no está en esta sesión: hay que añadirlo. Beneficia a todos los repos con
flywheel, no solo a este.

**Check.** En xmarks: la entrada mejor puntuada se inyecta entera, y el total
inyectado no sube respecto a la versión anterior.

---

## linters-de-plan — dos linters de plan que se excluyen entre sí
<!-- fw-mejora: id=linters-de-plan; estado=abierta; ruta=upstream; repo=arazvan-ec/xmarks; prioridad=3 -->

**Medición.** Los dos formatos de plan son incompatibles, comprobado el
2026-09-17 sobre planes reales: `plan-route.sh` (flywheel vendored) exige bloques
`### T<n>` con línea `- route:` y sale **exit 2** sobre
`.claude/flywheel/specs/tap-sequence.plan.md`, que es un plan ya entregado de
este repo; y `test/plan-routes.test.js` exige tablas `# | Route | … | Check` y
tumba 3 casos sobre el formato de bloque. Cumplir los dos a la vez obligaría a
duplicar cada tarea en las dos formas.

**Coste real.** El plan de `log-persistido` se escribió primero en el formato que
fija la skill vendored, pasó su linter, y lo tumbó la suite. Un ciclo entero de
reescritura que ningún linter avisó antes, porque cada uno solo mira el suyo.

**Ruta.** `[upstream]`: manda el test del repo —es la suite y la suite es el
gate—, así que lo que sobra es que la skill vendored fije un formato que sus
propios usuarios no usan. Dos salidas posibles, y elegir es parte del trabajo:
que `plan-route.sh` acepte también la tabla, o que deje de fijar formato y lo
delegue en el repo. Hasta entonces, en este repo el formato bueno es el de la
tabla y `plan-route.sh` no sirve para validarlo.

**Check.** En xmarks: `plan-route.sh` sale 0 sobre un plan en formato tabla, o la
skill deja de prometer un formato que el repo consumidor contradice.

## claude-md-dieta — mover la doctrina de orquestación fuera de CLAUDE.md
<!-- fw-mejora: id=claude-md-dieta; estado=desaconsejada; ruta=directo; fecha=2026-09-17 -->

**Medición.** El 69% de `CLAUDE.md` (12.395 de 17.751 bytes) es doctrina de
orquestación —§Prompts de job, §Sesiones en paralelo, §Elegir tier, §Gate
`/simplify`— que solo vincula a una sesión que reparte trabajo entre hijas. La
sesión del bug no lanzó ninguna. Moverla a un fichero que se cargue en su
disparador ahorra ~2.970 tokens releídos ~55 veces = **$0,08 por sesión**.

**Por qué se desaconseja.** Ocho céntimos no compensan el riesgo de que una
norma no llegue cuando toca, y esas normas están escritas porque fallaron cosas
en fechas concretas que ellas mismas citan. El argumento bueno era la atención,
no el dinero, y ese no se puede medir: por eso no se vende como optimización.

**Qué la reabriría.** Una medición de atención —p. ej. sesiones que incumplen una
norma de §Convenciones estando la doctrina delante—, o que la doctrina crezca
hasta que el ahorro deje de ser calderilla.

---

## mcp-poda — quitar de este repo los MCP que no usa
<!-- fw-mejora: id=mcp-poda; estado=desaconsejada; ruta=directo; fecha=2026-09-17 -->

**Medición.** No hay `.mcp.json`: Atlassian, Figma, Slack, Supabase, Gmail,
Drive y Calendar vienen de la cuenta y están presentes en un repo de
automatización Android que solo necesita `github`. **Sin medir**: con carga
diferida cuestan solo el nombre, y no he cuantificado cuánto.

**Por qué se desaconseja.** Es la propia regla de este fichero: sin número es
una opinión. Y podarlos en el repo se paga el día que sí haga falta uno.

**Qué la reabriría.** Medir el coste real del listado diferido, o constatar que
una sesión gastó pasos buscando una tool que aquí no pinta nada.
