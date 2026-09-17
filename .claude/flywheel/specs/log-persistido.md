# Spec: log-persistido — que el log sobreviva a la avería que hay que depurar

**Slug:** log-persistido · **Created:** 2026-09-17 · **Status:** **FIRMADO** (2026-09-17) — redactado por el run `implementar-mejora log-persistido` (ruta `[spec]`) y firmado por el owner, que fijó el tope en 1 MB. **PLAN APROBADO** por el owner (2026-09-17): `.claude/flywheel/specs/log-persistido.plan.md`, siete tareas, pasado por el gate `/simplify` de `CLAUDE.md` y por `test/plan-routes.test.js`. Siguiente: `/flywheel-work log-persistido` · **Mejora:** `docs/MEJORAS.md` §log-persistido · **Backlog:** no aplica (mejora de flujo, no automatización)

`registrar()` (`main.js:75`) es `console.log` y nada más: el log vive solo en la
consola de AutoJS6. Cuando el script muere —que es exactamente cuando hay que
leerlo— no queda nada que entregar, y la consola o se ha cerrado o hay que
transcribirla a mano desde el móvil.

Eso no es una incomodidad, es lo que hace imposible depurar. El 2026-09-17 el
bug de la burbuja al abrir el juego (PR #60) se cerró con dos commits de
instrumentación, uno de documentación y un único arreglo candidato cuyo propio
comentario declara que la suite solo puede fijar DÓNDE se captura, no qué pasa
en el hilo de la interfaz. Sin log no se podían distinguir dos averías que desde
fuera se ven igual —el sistema oculta la ventana, o el ROM mata el proceso—, así
que se escribió instrumentación defensiva para las dos.

Definición de producto: `CLAUDE.md` dice que el repo existe para eliminar taps
manuales repetitivos **en el móvil**. Todo lo que solo falla en el móvil solo se
puede depurar con lo que el móvil deja escrito; hoy no deja nada. Y `CLAUDE.md`
§Bug de dispositivo ya manda pedir el log antes de la hipótesis — una norma que
hoy se puede cumplir sin que exista log que pedir.

## R — Requirements

In scope:

- `registrar()` escribe **además** a un fichero del dispositivo, sin cambiar lo
  que ya escribe por consola ni el formato que produce `formatear`.
- El fichero **sobrevive al final del script**, sea limpio o por excepción. Es
  el requisito entero: un log que muere con el proceso no sirve para la avería
  que mata el proceso.
- El tamaño en disco está **acotado por contrato**, no por confianza. El móvil
  no tiene disco de sobra y un fichero que crece sin techo deja de ser copiable.
- Al leerlo se puede saber **dónde acaba una ejecución y empieza la siguiente**.
- Entregarlo es **copiar un fichero**, con el mismo gesto que ya documenta
  `docs/DEVICE-SETUP.md` §9 para `data/targets.json`.

Out of scope:

- **Qué** se registra y con qué formato: eso es `formatear`, ya existe y no se
  toca. Este spec cambia dónde acaba la línea, no la línea.
- Cualquier envío por red. No hay subida, ni telemetría remota, ni servicio.
- Leer el log desde la propia app o enseñarlo en el overlay.
- Un nivel de log (`debug`/`info`/`error`). Si hiciera falta, es otro spec.

## E — Entities

| Entidad | Campos | Notas |
| --- | --- | --- |
| Fichero de log actual | ruta (`settings.logPath`), bytes escritos | El que se está escribiendo. |
| Fichero de log anterior | `<logPath>.1` | La rotación previa. Existe o no. |
| Marca de arranque | una línea al empezar, con fecha ISO 8601 UTC | Es lo que separa ejecuciones dentro del mismo fichero. |
| Tope | `settings.logMaxBytes` = `1048576` (1 MB) | Techo del fichero **actual**; el total en disco es como mucho 2×, o sea 2 MB. Lo fijó el owner al firmar: da para varias ejecuciones largas y sigue siendo un fichero que se copia y se abre sin pelearse con el móvil. |

## A — Approach

**Rotación por dos ficheros.** Se escribe al actual; cuando supera el tope, el
actual pasa a `.1` (pisando el `.1` anterior) y se arranca uno nuevo vacío. En
disco hay siempre entre 1× y 2× el tope, y siempre queda al menos un tope
entero de historia reciente.

La alternativa rechazada es **un solo fichero truncado por el principio**: es
más simple y gasta la mitad, pero para leerlo hay que reescribirlo entero en
cada corte —caro en el móvil— y, sobre todo, deja una ventana en la que el
fichero está a medio reescribir justo cuando el script se está muriendo, que es
el único momento en que su contenido importa. La rotación por `files.move` es
atómica y es la que ya usa `store-fs` para `data/targets.json`.

Se descarta también **abrir el fichero una vez y mantener el descriptor**: el
fallo que se persigue mata el script, y lo que no se haya volcado se pierde. Se
escribe por `append` línea a línea, asumiendo el coste.

## S — Structure

Respeta la frontera de `CLAUDE.md` §Convenciones: la decisión es JS puro y
testable, y solo el adaptador toca globals de AutoJS6.

- `src/core/log-rotate.js` **(nuevo)** — puro. Dado el tamaño actual y el tope,
  decide si toca rotar antes de escribir una línea. Sin globals, testable en Node.
- `src/autojs/log-fs.js` **(nuevo)** — adaptador. `files.exists`, `files.append`,
  `files.move`, y el tamaño del fichero. Es el único que toca disco.
- `src/config/settings.js` — suma `logPath` y `logMaxBytes`.
- `main.js` — composition root: compone los dos y `registrar()` pasa a escribir
  también por ahí. Único sitio con `require()` entre directorios.
- `test/log-rotate.test.js`, `test/autojs-log-fs.test.js` **(nuevos)**.
- `docs/DEVICE-SETUP.md` §12.1 — pasa a decir «copia este fichero» en vez de
  «lee el log en la consola».

## O — Operations

1. `settings.logPath` y `settings.logMaxBytes` (default `1048576`), y su
   validación en `config-validate` (tope entero y positivo).
2. `src/core/log-rotate.js`: `debeRotar(bytesActuales, bytesLinea, tope)`.
3. `src/autojs/log-fs.js`: `createLogFs({log})` → `{escribir, marcarArranque}`.
   Resuelve rutas **absolutas** antes de `files.move`.
4. `main.js`: componer y enchufar a `registrar()`; emitir la marca de arranque.
5. `docs/DEVICE-SETUP.md` §12.1 reescrito alrededor del fichero.

## N — Norms

- Solo `src/autojs/` toca globals (`files`, `console`); `src/core/` es JS puro.
- `main.js` es el único con `require()` entre directorios.
- **Ningún nombre de nivel superior se repite** entre ficheros de `src/` y
  `main.js`: AutoJS6 evalúa todo en un ámbito compartido. `debeRotar`,
  `createLogFs` y las constantes nuevas se comprueban contra
  `test/rhino-compat.test.js`, que es quien lo vigila.
- Tests con `node --test` vía `bash run-tests.sh`.
- Timestamps ISO 8601 UTC, como manda `DATA.md` §Conventions.
- En dispositivo, `dryRun` primero.

## S — Safeguards

- **Escribir el log no puede tumbar el script, nunca.** Es la lección del PR #60
  leída al derecho: allí una excepción del hilo de la interfaz se llevaba el
  proceso entero sin dejar rastro. Aquí todo fallo de disco —sin permiso, disco
  lleno, ruta que no existe— se traga, se cuenta y se sigue por consola. El log
  es instrumentación: si se cae, se cae él solo.
- **`files.move` con destino absoluto.** Ya registrado en `LEARNINGS.md`: resuelve
  la ruta de origen y la de destino no, y eso rompió el guardado de
  `data/targets.json` en cada conmutación del panel.
- El tope se comprueba **antes** de escribir, no después: un fichero que supera
  el techo y se corta luego ya ha ocupado el disco que se quería evitar.
- Sin secretos. El log lleva ids de target, coordenadas y similitudes; si algún
  día llevara algo más, este guardarraíl es quien lo prohíbe.
- Si el `.1` no se puede pisar, se sigue escribiendo en el actual y se cuenta:
  perder la rotación es peor que perder el log.
- Nada de borrar ficheros del dispositivo sin confirmación humana explícita
  (`DATA.md` §Conventions).

## Success metric

`bash run-tests.sh` sale 0 y la suite incluye casos que fijan los cuatro puntos:

1. Al superar el tope, el actual pasa a `.1` y el nuevo arranca vacío.
2. El total en disco no excede nunca 2× `logMaxBytes`.
3. Un fallo del adaptador de fichero **no propaga**: `registrar()` devuelve y la
   línea sigue saliendo por consola.
4. La ruta que recibe `files.move` es absoluta.

Lo que ninguna suite en Node puede dar, y por tanto no está en la métrica: que
en el móvil el fichero exista de verdad tras una muerte del script. Eso es
comprobación de dispositivo y se anota como tal, igual que en `tap-sequence`.
