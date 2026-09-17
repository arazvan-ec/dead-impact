# CLAUDE.md — dead-impact

Automatización de interacción Android con **AutoJS6** (JS sobre el servicio de
accesibilidad, sin root) para eliminar taps manuales repetitivos en el juego
(p. ej. cerrar la bolsa de loot tras lootear un animal). El repo está pensado
para escalar: cada nueva automatización es un target + una tarea, sin tocar el
núcleo. Las automatizaciones también podrán grabarse desde el móvil con un
modo de configuración en overlay (spec `overlay-config-mode`), persistidas en
`data/targets.json` y fusionadas en runtime con `src/config/targets.js`.

## Disciplina de desarrollo: flywheel (obligatoria)

Este repo usa el plugin **flywheel**, vendored desde `arazvan-ec/xmarks` en
`.claude/skills/flywheel-*` — la copia vendored es la ÚNICA instalación (no
habilitar además el marketplace: duplicaría hooks y comandos con skew de
versiones; se actualiza con `/flywheel-update`). Todo cambio de comportamiento
sigue el ciclo:

`/flywheel-spec` → `/flywheel-plan` → `/flywheel-work` → `/flywheel-verify` → `/flywheel-compound`

- Specs y planes viven en `.claude/flywheel/specs/`.
- La estrategia de datos está en `.claude/flywheel/DATA.md` (store git-nativo).
- Lecciones acumuladas en `.claude/flywheel/LEARNINGS.md`.
- Las nuevas ideas de automatización se registran en `docs/BACKLOG.md`. Las que
  solo añaden otro elemento que pulsar **no recorren el ciclo**: se ejecutan con
  `/flywheel-run add-tap-task "<idea>"` contra el contrato
  `.claude/flywheel/processes/add-tap-task.md` (pilar 2, agent-native), que da
  de alta los cuatro artefactos y deja el PNG pendiente del dispositivo. Las que
  cambian cómo se detecta o se pulsa sí empiezan por `/flywheel-spec`. Dónde
  cae exactamente la frontera lo fija §Guardrails de ese contrato, que es quien
  aborta el run: aquí solo se orienta, no se redefine.

## Trabajo pendiente / cómo continuar

Al empezar una sesión para desarrollar una idea con flywheel:

1. Mira `docs/BACKLOG.md` — estado de cada idea.
2. Mira `.claude/flywheel/specs/*.md` — la línea `**Status:**` de cada spec dice
   el siguiente comando `/flywheel-*` exacto a ejecutar.
3. Ejecuta ese comando y avanza el ciclo; al cerrar, actualiza el `Status:`
   del spec — es la **única fuente del estado vivo**; este fichero y el backlog
   solo apuntan ahí, no repiten el paso concreto.
4. Gate local (`.claude/flywheel/gate.sh`): la primera vez en cada máquina, el
   Stop hook imprime un comando de *trust* (registra el hash del gate en
   `~/.local/state/flywheel/trusted-gates`) — ejecútalo una vez; cada edición
   del gate revoca el trust y hay que repetirlo. En sesiones web (contenedor
   efímero) ese registro no persiste y el gate es no-op: allí el gate efectivo
   es `/flywheel-verify`.

## Convenciones del proyecto (cuando exista código)

- Solo `src/autojs/` puede tocar globals de AutoJS6 (`images`, `press`, `auto`,
  `device`, `sleep`, `toast`); `src/core/` es JS puro testeable en Node.
- `main.js` es el composition root: único sitio con `require()` entre
  directorios (la doc de AutoJS6 solo garantiza requires al mismo directorio).
- **Ningún nombre de nivel superior se repite** entre ficheros de `src/` y
  `main.js`: AutoJS6 evalúa todos los módulos en un **único ámbito compartido**
  (Node no, de ahí que la suite no lo viera). Un `const` repetido aborta el
  arranque; una **función** repetida se sobrescribe en silencio y gana la última
  cargada. Lo vigila `test/rhino-compat.test.js`.
- Tests con `node --test` vía `bash run-tests.sh` (cero dependencias); es el
  success metric de los specs y el gate (`.claude/flywheel/gate.sh`).
- Añadir automatización = 1 entrada en `src/config/targets.js` + 1 PNG en
  `assets/templates/<id>@<WxH>.png` (o coords fallback) + 1 fichero en
  `src/tasks/` + registro en `main.js`. Nunca modificar `src/core/` para ello.
- En dispositivo: siempre `dryRun` primero; nunca reciclar el `Image` de
  `captureScreen()`, sí las plantillas de `images.read()`.

## Bug de dispositivo: el log antes que la hipótesis

Lo que no se reproduce en Node —la burbuja desaparece, el script muere, el tap
cae donde no debe— se depura con el log del móvil o no se depura. Sin él, las
averías que desde fuera se ven igual son indistinguibles, y una sesión acaba
escribiendo instrumentación defensiva para todas a la vez. Pasó el 2026-09-17
con la burbuja al abrir el juego (PR #60): dos commits de instrumentación, uno
de documentación y un único arreglo candidato, que además dejó escrito en su
propio comentario que la suite solo puede fijar DÓNDE se captura, no qué pasa
en el hilo de la interfaz. Se mergeó sin verificar porque no había con qué.

Por eso, en una sesión de bug de dispositivo:

1. **Pedir el log antes de formular la hipótesis.** Cómo sacarlo:
   `docs/DEVICE-SETUP.md` §12.1. Si no lo hay, decirlo y parar ahí; no
   compensarlo con cambios defensivos, que es como se gastan los pasos y se
   mergea un arreglo que nadie ha visto funcionar.
2. La instrumentación que haga falta para **poder** ver el fallo es trabajo
   legítimo, pero se nombra como lo que es y no cuenta como el arreglo.
3. Lo que la suite no puede fijar se dice en el PR en vez de darlo por
   verificado. Y se pide el log *antes* de que la avería se lleve la consola por
   delante: `registrar()` es `console.log` y nada más, así que hoy el log no
   sobrevive al cierre del script.

## Prompts de job: contexto resuelto, no redescubierto (norma de todo plan)

Todo plan que reparta el trabajo en jobs (`/flywheel-plan`) crea un issue por job,
y ese issue lleva el prompt con el que se abre la sesión nueva. Ese prompt es el
contrato de arranque: la sesión gasta su contexto **implementando**, no
averiguando cómo está el repo. Cada prompt lleva, en este orden:

1. **Identidad** — repo, issue y rama a crear (`claude/job-<n>-<stream>`).
2. **Estado de `main` ya comprobado** — lo que la sesión encontrará hecho, para
   que no lo investigue: cómo se ejecuta la suite, qué hay y qué no hay en `src/`,
   versión de Node, dependencias (ninguna). Son hechos del repo, comprobables en
   segundos, y por eso pueden escribirse aquí. Lo que **no** cabe es enumerar el
   contenido de una tarea del plan disfrazado de estado —«el PR 0-a deja los
   settings X, Y, Z»—: eso es una copia del contrato y deriva. Se dice dónde
   mirar: «los settings que lista la tarea 0.3, en `src/config/settings.js`».
3. **Normas que muerden** — lo que hará fallar la suite si se ignora. Hoy: la
   sintaxis que Rhino no soporta y que vigila `test/rhino-compat.test.js`.
4. **Qué leer y qué NO** — las secciones exactas del plan y del spec que ese job
   necesita, con la orden explícita de no explorar el resto del repo ni los
   ficheros de otros streams.
5. **Trabajo** — el comando flywheel, un puntero a **su** sección de §Tareas del
   plan, y los ficheros propios como lista cerrada. **Ni las tareas ni su número
   se copian aquí**: el plan es la única fuente y un recuento se queda atrás en
   cuanto una fila entra o sale de esa tabla. Lo único que el prompt añade sobre
   el plan son las **trampas**: cuáles de las reglas son fáciles de implementar
   mal y **qué se rompe** si se hacen mal. Esa es la parte que no vive en ningún
   otro sitio y la que no puede derivar, porque habla de consecuencias y no del
   contenido de la regla. Se nombra la trampa por su tema, no reimprimiendo la
   regla ni su número.
6. **Qué hacer si un contrato no encaja** — no cambiarlo: anotarlo en el PR. Eso
   cubre el contrato que *roza*; el encargo que **no se puede entregar** (un check
   que ninguna implementación satisface, dos valores exigidos a la vez) es otra
   cosa: la sesión se para, lo dice en su issue, y **esa parada cierra su ciclo**.
   Prohibidas las dos salidas fáciles —ablandar el test que estorba o declarar
   PASS sobre un gate rojo—, con su corolario: un gate pre-aprobado lo está solo
   si ya está verde. Y el silencio cuesta el doble hacia fuera, que es el fallo
   que §Sesiones en paralelo existe para detectar: la que calla y sigue
   intentándolo se lee como lenta, no como bloqueada.
7. **Cierre** — commit atómico por tarea con su check en verde y push tras cada
   uno, `bash run-tests.sh` verde antes de cada push, `/flywheel-verify`, PR que
   cierre su issue y resumen final. La palabra de cierre va en el cuerpo del PR
   **en texto plano**: GitHub no la interpreta dentro de código inline, así que
   escribirla entre backticks —como la escribía esta misma línea— deja el issue
   abierto con el trabajo mergeado. Pasó el 2026-09-13 con el Job 4 (#31), que
   copió literal el formato de aquí.

Dos reglas que sostienen esto:

- **No duplicar contratos, en los dos saltos.** El prompt *apunta* a las
  secciones del plan y nunca las copia; y el plan apunta a sus propias fuentes
  —`CLAUDE.md`, `DATA.md`, `test/rhino-compat.test.js` §`REGLAS`,
  `add-tap-task.md` §Rules, las notas de contrato del plan anterior— en vez de
  reimprimirlas. La regla nació mirando solo el salto issue→plan, y el otro
  salto es el caro: una copia en el plan la heredan los N prompts de job, así
  que un contrato copiado en el plan son N+1 copias antes de que corra un test.
- **Estado visible en el issue.** Un issue abierto no distingue «sin empezar» de
  «en curso», y con jobs en paralelo eso provoca trabajo duplicado o arrancado
  antes de tiempo. Cada sesión comenta en su issue sus transiciones de estado
  (arranque y PR abierto); el detalle técnico vive en el PR, no en el issue.

### Gate: `/simplify` al PR del plan, antes de aprobarlo

Aprobar un plan es mergear su PR, y es el último punto barato: a partir de ahí
el plan se reparte en sesiones que tienen prohibido cambiar un contrato que no
encaja («se anota en el PR y se resuelve en el job de integración»). Un defecto
de duplicación que sobreviva a la aprobación no lo arregla ninguna de ellas —lo
codifican en tests, en paralelo, y llega entero al job de integración.

Por eso el PR de un plan pasa `/simplify` **antes** de mergearse, y el paso mira
tres cosas que la revisión de código no mira: contratos copiados de una fuente
que ya los posee, estado vivo escrito fuera del `Status:` del spec, y cifras
derivadas del repo (recuentos de tests, versiones) que el §Prompts de job
promete como «estado ya comprobado». Lo que salga de altitud —el reparto en
jobs, las dependencias, dónde vive una salvaguarda— no se aplica: se lleva a la
review del PR, porque es decisión del owner y aprobar el plan es firmarla.

## Sesiones en paralelo: registro y suscripción (norma de la coordinadora)

Cuando una sesión reparte el trabajo en varias sesiones paralelas —los jobs de un
plan— esa sesión queda de **coordinadora** y contrae tres obligaciones. Sin ellas
el paralelismo es un lanzamiento a ciegas: nadie se entera de que un job lleva
media hora parado esperando una respuesta del owner, y nadie dice cuándo toca el
siguiente paso.

1. **Registrar a los hijos al lanzarlos.** Una línea por sesión en
   `.claude/flywheel/runs/<spec-slug>/sessions.jsonl` con
   `{ts, job, issue, branch, session_id, title}`. Reconstruirlo después es
   adivinar: una sesión lanzada a mano solo se distingue por su título y su hora.
   El `session_id` lo devuelve `create_session`; si las lanzó el owner, la
   coordinadora las localiza con `list_sessions` y completa el registro. Las ramas
   `claude/job-<n>-<stream>` de §Prompts de job son la clave que une sesión, issue
   y PR.
2. **Suscribirse a lo que emite eventos.** `subscribe_pr_activity` sobre el PR de
   cada job en cuanto existe: es el único canal que despierta a la coordinadora
   sola (comentarios de review, CI). Todo lo demás hay que ir a consultarlo.
3. **Sondear lo que no los emite**, con un check-in propio programado que se
   rearma solo hasta que el último job del reparto está mergeado, y que calla si
   no hay novedad:
   - `list_sessions` → `status_bucket` y `post_turn_summary`: distingue WORKING de
     BLOCKED y trae `needs_action`. Es lo único que detecta al job detenido
     pidiendo input, que desde GitHub es indistinguible de un job lento.
   - los issues y PRs de los jobs: comentarios de estado (§Prompts de job) y PRs
     abiertos.

La coordinadora **no implementa jobs**: revisa los PRs contra los contratos del
plan, acumula las notas de «este contrato no encaja» que son la agenda del job de
integración, comprueba que `main` sigue verde tras cada merge, y dice cuál es el
siguiente paso. Cuando el reparto termina es quien escribe el prompt del job de
integración con el estado real de `main`, que hasta ese momento no se podía
escribir.

Límite conocido: no hay canal de mensajería hacia las sesiones hijas lanzadas
desde la web —se las observa, no se las dirige—. Lo que haya que corregirles se le
dice al owner o se arregla al revisar el PR del job.

### Elegir tier y contexto al abrir trabajo delegado (obligación 0)

Antes de las tres de arriba va una que es más barata y se saltó una vez: **abrir
trabajo delegado —una sesión hija o un subagente— es elegir su tier, no
heredarlo**. Sin `model` explícito el hijo se queda con el de quien lo llama, en
silencio; el 2026-09-13 eso puso en Opus cinco jobs de `overlay-config-mode` que
el plan enrutaba a Sonnet, y no se vio hasta preguntarlo. Lo vigila el hook
`PreToolUse` `.claude/flywheel/bin/delegation-guard.sh`, que pide confirmación en vez
de dejar pasar el default.

Tres cosas se deciden, y ninguna tiene el mismo canal:

- **Modelo** — parámetro `model`. Sale de la columna `Route` del plan; los tiers
  los fija `.claude/flywheel/bin/route-tiers.txt`. Un job cuyas tareas no
  comparten tier se abre en el de la **mayoría** de sus tareas, y `flywheel-work`
  §*Honor the plan's route* sube desde ahí donde haga falta: subir una tarea es
  barato, bajar no está escrito en ninguna parte y por eso no ocurre solo.
- **Esfuerzo** — **no es parámetro de ninguna de las dos herramientas**. Viaja en
  el prompt del hijo, que luego hace `/model <tier> <esfuerzo>`. Si no se dice,
  no se cumple.
- **Contexto** — lo que se le pasa. No es un ajuste más: es lo que decide si el
  hijo **trabaja o investiga**, que es la promesa que §Prompts de job hace desde
  su primera línea. Tiene cuatro partes y su propia sección, abajo.

Heredar el modelo es legítimo **cuando es deliberado**: un job cuyo paso más
arriesgado es `opus/high` quiere Opus. Lo que no vale es no haberlo decidido.

#### El contexto justo: ancla, delta, colisiones, trampas

Un contexto mal dado no se ve en la factura, se ve en que el hijo tarda el doble
y llega con peor criterio. Las cuatro partes, en este orden, y ninguna es
opcional por defecto:

1. **Ancla** — el puntero a su contrato, **nunca una copia**. El contrato vive
   en su issue; pegarlo en el arranque crea una copia que diverge en cuanto
   alguien edite el issue, y son N+1 copias con N hijos. Se apunta al issue *y a
   sus comentarios*: ahí es donde la coordinadora corrige sin tocar un contrato
   ya publicado. Sin ancla el hijo adivina, y una sesión lanzada por API **no
   tiene canal de vuelta** para preguntar (ver el límite conocido de arriba).
2. **Delta** — lo posterior a que ese contrato se escribiera, que el hijo no
   puede deducir: qué se ha mergeado ya, qué cifra de su §2 ha caducado. Un
   prompt de job dice «el PR 0-a ya dejó…» en futuro anticipado; al lanzarlo de
   verdad hay que confirmarle que ya es presente, o irá a comprobarlo.
3. **Colisiones** — quién más corre a la vez y **qué ficheros no son suyos**. Con
   streams en paralelo, pisar el fichero de otro es el fallo más caro del
   reparto, y el hijo no puede verlo desde dentro: solo lo sabe quien reparte.
4. **Trampas** — lo que el trabajo de aguas arriba ya aprendió y este hijo
   repetiría. Es lo único de las cuatro que no está escrito en ninguna parte que
   él pueda leer: vive en el PR del job anterior, y si no se lo pasas lo
   redescubre pagándolo.

Lo mecánico de esto lo mira `delegation-guard.sh` —que haya ancla, que no sea una
copia pegada— y lo demás no se puede comprobar por grep: por eso la razón del
hook recita las cuatro cada vez que salta. Pasar de más también es un defecto:
lo que el hijo puede leer de su ancla en un tool-call no se le copia.

#### El hijo que no debía existir

Las dos anteriores dan por hecho que el hijo va a existir. Esta lo pregunta, y
es la que más tarde se paga porque **ninguna de sus dos formas se ve**:

- **Duplicado** — delegar otra vez algo que ya tiene hijo vivo. El
  2026-09-13 esta coordinadora estuvo a punto de relanzar el Job 2 «porque
  apenas había empezado», cuando ese job ya había terminado y abierto su PR: el
  relanzamiento habría tirado cinco commits y una suite en verde. Se evitó por
  mirarlo a mano, y lo que se mira a mano un día no se mira otro. **Antes de
  relanzar se comprueba qué dejó el anterior**: rama en el remoto, PR, y
  comentarios de estado en su issue — que existen para esto (§Estado visible en
  el issue).
- **Ancho** — N sesiones consumen la **misma** cuota N veces más rápido. Un
  reparto que el plan pide es legítimo; un abanico que ha ido creciendo sesión a
  sesión no lo pidió nadie, y la diferencia solo la sabe quien reparte.

Lo mira `delegation-guard.sh` leyendo un registro por sesión padre que escribe
`delegation-record.sh` en **PostToolUse**: se cuenta lo que se creó, no lo que se
propuso —un contador de intenciones acusaría de duplicado a un hijo que el owner
denegó—. El registro es efímero y vive **fuera del repo**: dentro de `.claude/`
ensuciaría `git status` y acabaría commiteado. Perderlo solo significa que el
guardián deja de avisar, nunca que bloquee de más.

Ninguno de los tres arneses decide por ti: los tres devuelven `ask`. Lo que
impiden no es delegar caro, mal informado o de más — es hacerlo **sin haberlo
decidido**.
