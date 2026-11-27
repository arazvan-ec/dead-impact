# Plan: flujos seleccionables, empezando por la ronda del Campamento

Proceso: pstack (playbook *Multi-phase plan*), no el ciclo flywheel. El owner
lo pidió así el 2026-11-26. Las convenciones de código de `CLAUDE.md` siguen en
vigor: `src/core/` es JS puro, solo `src/autojs/` toca globals, `main.js` es el
único `require()` entre directorios, ningún nombre de nivel superior se repite
(`test/rhino-compat.test.js`), y la suite es `bash run-tests.sh`.

## Objetivo actual (fijado por el owner el 2026-11-27)

**La ronda del Campamento, automática de punta a punta.** Desde cualquier
punto del Campamento, una sola pulsación en ⛓ hace que el personaje vaya a la
Fundición, al Banco de carpintero y a la Mesa de costura; en cada una abre el
panel, comprueba por el título que es la estación correcta, crea lo que esté
disponible sin pulsar nunca «Acelerar», cierra y pasa a la siguiente; al acabar
se para.

Se da por cumplido solo con evidencias del móvil del owner:

- [ ] 1. Tres rondas seguidas, cada una desde un punto distinto del
      Campamento, acaban con `fin: ronda completa` (log de las tres).
- [ ] 2. En cada estación, el título leído por OCR es el esperado (una línea
      `estación: <TÍTULO>` por estación en el log).
- [ ] 3. Cero toques sobre «Acelerar»: cada toque de crear va precedido de la
      lectura de «Crear» en ese botón (líneas del log antes de cada toque).
- [ ] 4. Una captura del panel antes y después de cada creación
      (`Pictures/dead-impact-ronda/`).
- [ ] 5. El owner solo pulsa ⛓: ningún toque suyo entre el inicio y el fin.

Fuera de este objetivo (después): combate, mazmorras, otros mapas, el atlas
completo (`docs/plans/atlas-del-juego.md`). Lo que no acerque a cumplir las
cinco casillas espera.

Camino hacia él, en orden: «Ir a» (PR-4b, entrega 4b-2) → sonda del panel de
estación → flujo de la ronda (PR-3) contra el panel reconocido por OCR.

## Qué cambia

Hoy cada automatización es **reactiva**: «cuando veas X, pulsa Y». El watcher
mira N plantillas a la vez y cada una dispara por su cuenta. Eso no basta para
una ronda: estar en el Campamento, entrar en cada edificio, hacer lo que haya
disponible, salir e ir al siguiente. Eso es **navegación con estado**: el
siguiente gesto depende de dónde estás.

Se añade un **flujo**: un grafo de nodos con nombre que el owner activa desde la
burbuja. Cada nodo reconoce algo, actúa y elige el siguiente nodo entre una
lista ordenada de candidatos. El modelo se copia de MaaFramework (pipeline de
nodos), no la librería.

## Forma de los datos

Se fija antes de escribir lógica. El resto del plan cuelga de ella.

```
Flow       = { id, title, start: NodeId, nodes: { [NodeId]: Node },
               limits: { maxRuntimeMs, maxSteps } }
Node       = { recognize: Recognizer,      // cómo sé que estoy aquí
               action: Action,             // qué hago al llegar
               next: NodeId[],             // candidatos, en orden: gana el primero que se reconoce
               timeoutMs,                  // cuánto espero a que aparezca algún candidato
               onTimeout: NodeId | 'abort' }
Recognizer = { kind: 'always' }
           | { kind: 'template', target: TargetId }     // plantilla de targets
           | { kind: 'text', text, region }             // PR-5
           | { kind: 'features', target: TargetId }     // PR-6
Action     = { kind: 'none' }
           | { kind: 'tap', at: 'match' | {x, y} }
           | { kind: 'sequence', steps: [{x, y, waitMs}] }
           | { kind: 'swipe', from: {x, y}, to: {x, y}, ms }
           | { kind: 'walk', dir: {dx, dy}, ms }      // joystick: mantener y arrastrar
           | { kind: 'back' }
```

`walk` existe porque el Campamento es un mundo 3D que se recorre con joystick,
no un menú (`docs/research/dead-impact-juego.md` §3). El runner lo traduce a un
`gesture(ms, centro, centro + dir·radio)` sobre el joystick. El centro y el
radio son ajustes de `settings.js`.

Por qué `next` es una **lista ordenada** y no un solo destino: así se expresa
«si este edificio tiene algo disponible, hazlo; si no, pasa al siguiente» sin
ramas en el código. El primer candidato es el indicador de «disponible», el
último es «nada que hacer, volver». Un nodo sin `next` termina el flujo.

La máquina es un reducer puro `step(state, event, now)`, igual que
`task-machine.js`. Eventos: `FRAME(hits)`, `TICK`, `KILL`. Efectos: `TAP`,
`SWIPE`, `WALK`, `BACK`, `SLEEP`, `STOP(reason)`, `NODE(id)`. Qué reconocer lo
dice el helper puro `candidates(state)`, que el runner consulta antes de
capturar. `timeoutMs` y `onTimeout` solo son obligatorios en nodos con `next`
(y `timeoutMs` también en `start`). Un nodo de rescate (entrado por
`onTimeout`) no puede hacer `tap at:'match'`, porque no hay match.

## PRs en orden de aterrizaje

```
PR-0 (móvil) ───────────────────────────────┐
PR-1 flow-machine (Node) ──► PR-2 runtime ──┼─► PR-4a grabador de rutas ──► PR-3 Campamento v1 ──► PR-4 grabador de flujos
                                            │
PR-1 ──► PR-5 OCR ──► PR-6 matchFeatures (los dos tocan screen.js: van en serie)
```

- PR-0 y PR-1 son independientes y salen de `main`.
- PR-2 espera a PR-1. PR-4a espera a PR-2. PR-3 espera a PR-0, PR-2 y PR-4a.
  PR-4 espera a PR-3.
- **Cambio de orden decidido por el owner el 2026-11-26:** el grabador de rutas
  (PR-4a) va antes del Campamento. Caminar por tiempo deducido de un vídeo es
  impreciso; una ruta grabada en el móvil es lo mismo que luego se reproduce.
- PR-5 espera a PR-1. PR-6 espera a PR-5.
- **Necesitan review del owner antes de pasar a `main`** (cambian una
  interacción): PR-2, PR-4a, PR-3 y PR-4. Se integran en la rama de trabajo para
  poder probarlos en el móvil, porque el contenedor es efímero y solo esa rama
  se puede subir; la review del owner es la prueba en el móvil. Ajustado el
  2026-11-26 tras integrar PR-2 así (ver la desviación anotada en PR-2).

### PR-0 · Cerrar la calibración en el dispositivo (Tarea 0)

- [x] Depende de: nada.
- [x] Ficheros: `src/config/targets.js` (solo `threshold`) y `docs/DEVICE-SETUP.md`.
- [x] Cambio: el `threshold` de `craft-and-close-smoker` sale de un
      `similarity` medido, no del valor por defecto.
- [x] En la misma sesión: las capturas de §Capturas de
      `docs/research/dead-impact-juego.md`. Sustituidas por dos vídeos del
      owner (2026-11-26): `docs/research/campamento-video.md`.
- Guía paso a paso de la sesión de móvil: `docs/GUIA-PRUEBA-FLUJOS.md`.
- [x] Resultado visible: en el log hay dos pasadas de 30 s, una con el ahumadero
      abierto y otra cerrado, con sus `similarity`, y después un tap real con
      `dryRun` apagado que crea y cierra.
- [x] Unit: `bash run-tests.sh` en verde.
- [x] Live (owner): paso 10 de `DEVICE-SETUP.md`. Pasa si el valor mínimo con el
      panel abierto supera al máximo con el panel cerrado y el umbral queda
      entre los dos.
- [x] Perf: n/a.
- Hecho el 2026-11-26 con el log del owner (AutoJS6 6.8.0): panel abierto
  0.988 en todas las detecciones, panel cerrado 0.612 como mejor falso
  candidato. El umbral 0.85 queda entre los dos y se mantiene. Hubo taps
  reales: crear y cerrar funcionó 3 veces con el watcher y 2 con el flujo.

### PR-1 · `flow-machine` y su validador (Tarea 1, núcleo)

- [x] Depende de: nada.
- [x] Ficheros: `src/core/flow-machine.js`, `src/core/flow-validate.js`,
      `test/flow-machine.test.js`, `test/flow-validate.test.js`.
- [x] Cambio: el reducer con la forma de datos de arriba. El validador rechaza
      un `start` inexistente, un `next` que apunta a un nodo que no existe, un
      `onTimeout` colgante, un nodo inalcanzable y un `target` sin entrada en
      targets.
- [x] Resultado visible: un flujo de prueba de tres edificios recorre los nodos
      en el orden esperado con frames simulados.
- [x] Unit: casos para «gana el primer candidato», el timeout que lleva a
      `onTimeout`, `KILL` que para en cualquier nodo, `maxSteps` y
      `maxRuntimeMs`, un nodo terminal y `abort`.
- [x] Live: n/a (núcleo puro). Se prueba en vivo dentro de PR-2.
- Hecho el 2026-11-26: 36 tests nuevos (suite 684 → 720).
- [x] Perf: n/a.

### PR-2 · Ejecutar flujos en el móvil: selector y kill-switch (Tarea 1, runtime)

- [x] Depende de: PR-1.
- [x] Ficheros: `src/autojs/flow-runner.js` (bucle: captura, reconocer
      candidatos y aplicar efectos, incluido `walk` sobre el joystick), `src/autojs/overlay.js` (botón «Flujos» en
      la burbuja con la lista de `data/flows/*.json`), `src/autojs/store-fs.js`
      (leer flujos), `main.js` (cableado), y los tests de cada uno.
- [x] Cambio: el owner elige un flujo en la burbuja y se ejecuta. El watcher
      reactivo se pausa mientras corre un flujo, para que dos dueños no pulsen a
      la vez. Kill-switch con la tecla de bajar volumen
      (`events.observeKey` + `setKeyInterceptionEnabled`) y con el botón ■ de la
      burbuja.
- [x] Resultado visible: la burbuja muestra el nodo actual y el motivo de
      parada.
- [x] Unit: el flow-runner con el doble de `screen`/`tapper`, y que el watcher
      no emite taps mientras un flujo está activo.
- Trampa: tras la acción de un nodo hay que dejar asentarse la pantalla antes
  de la siguiente captura. Si no, el frame viejo puede reconocer un candidato
  que en realidad ya no está.
- [x] Live (owner): un flujo de dos nodos, «abrir ahumadero → crear y cerrar»,
      en `dryRun` y luego real. Pasa si el log muestra la secuencia de nodos y
      bajar volumen lo para en menos de 1 s.
- [x] Perf: latencia por vuelta (captura + N matches). Primero se mide la base
      del watcher actual con una plantilla. Falla si un nodo con 4 candidatos
      supera 2× esa base.
- Probado en el móvil el 2026-11-26: el flujo del Ahumadero hizo `stop: done`
  dos veces con taps reales, y ■ lo paró con `stop: killed` en 2 s.
  Rendimiento: 108–142 ms por vuelta. **Sin probar todavía:** la parada con
  bajar volumen y la pausa del watcher con ▶ en marcha.
- Código hecho el 2026-11-26 (55 tests, suite 720 → 775). Falta la caja Live
  y la de Perf en el móvil: los pasos están en «Cómo probar PR-2» abajo.
- Pendientes que salieron al construirlo:
  - [ ] Un flujo no declara `baseResolution`: sus puntos son píxeles del móvil
        del owner (2316x1080) y no se escalan. Vale para su móvil, no es portable.
  - [x] `screen.js` permite 3 re-peticiones de proyección por proceso y cada
        ▶ gasta una. Arreglado: el contador se pone a 0 cuando la captura se
        recupera, así que solo lo agotan las denegaciones (2 tests nuevos).
  - [x] El centro y el radio del joystick (`flowJoystick` en `settings.js`):
        medidos sobre el vídeo del owner (9a27d48), (367, 781) y radio 130.
        Es una medida sobre vídeo comprimido, no sobre captura nativa.
  - Desviación: el plan pide la review del owner **antes** del merge. PR-2 se
    integró en la rama de trabajo (8cf5a63), no en `main`. La review sigue
    pendiente y bloquea el paso a `main`.
  - Decidido: ■ para todo (watcher y flujo). Bajar volumen solo para el flujo.
  - Decidido: un `walk` no se puede interrumpir a medias; mantenerlos ≤ 800 ms.

#### Cómo probar PR-2 en el móvil

1. Arrancar el script. En el log debe salir `overlay: tecla de parada armada`.
   Si sale `sin tecla de parada`, activar la observación de teclas en los
   ajustes de accesibilidad de AutoJS6.
2. Abrir el panel del ahumadero, dejar 🛡 (dryRun) encendido, pulsar ⛓ y elegir
   «Ahumadero: crear y cerrar». Esperado: `nodo ahumadero-abierto`,
   `nodo crear-y-cerrar`, dos `TAP SIMULADO` y `stop: done`.
3. Apagar 🛡 y repetir: tiene que crear y cerrar de verdad.
4. Con el panel cerrado, elegir el flujo y pulsar bajar volumen; repetir con ■.
   Los dos deben dar `stop: killed` en menos de 1 s.
5. Con ▶ en marcha, elegir un flujo: el log dice `watcher: EN PAUSA` y luego
   `reanuda`.
6. Perf: leer `ms/vuelta` en las líneas `flow-stop` y `flow-heartbeat`.

### PR-4a · Grabador de rutas desde la burbuja

- [x] Sonda: `tools/sonda-caminar.js` (2026-11-26), tras ver en el móvil que
      los 43 gestos del grabador no movieron al personaje. Resultado medido en
      sus capturas: anda con «borde en 100 ms y mantener» (B, C, D, E), con
      cualquier punto de apoyo; el control quieto no anda. El buscador de suelo
      de la sonda falló en 4 de 5 casos: la medida buena salió de las fotos.
- [x] Depende de: PR-2.
- [x] Forma de los datos (se fija antes de la lógica):
      `Route = { id, title, steps: [{ dir: {dx, dy}, ms }] }`, un fichero por
      ruta en `data/routes/<id>.json`. Un flujo la usa con una acción nueva
      `{ kind: 'route', route: '<id>' }`. Al cargar, `main.js` la sustituye por
      `{ kind: 'walks', steps }` y la máquina emite un `WALK` por paso. El
      validador rechaza una ruta que no existe.
- [x] Ficheros: `src/core/route-recorder.js` (reducer puro del grabador),
      `src/core/flow-machine.js` y `src/core/flow-validate.js` (acción
      `walks`), `src/autojs/route-pad.js` (el panel de flechas),
      `src/autojs/store-fs.js` (leer y guardar rutas), `src/autojs/overlay.js`
      (un botón 🧭 en la burbuja), `main.js` y sus tests.
- [x] Cambio: 🧭 abre un panel con 8 flechas y 3 duraciones (300, 600 y
      1000 ms). Cada flecha mueve al personaje con el joystick y apunta el paso.
      «Guardar» pide un nombre y escribe la ruta. «Probar» la reproduce desde el
      principio. «Cancelar» la descarta.
- [x] Salvaguarda: grabar exige 🛡 apagado, porque grabar es mover de verdad.
      Con 🛡 encendido, 🧭 lo dice y no mueve nada. Así `dryRun` sigue
      suprimiendo todos los gestos sin excepción.
- [ ] Resultado visible: grabar «aparición → Fundición» desde la burbuja y que
      «Probar» lleve al personaje hasta que aparezca el botón de mano.
- [x] Unit: el reducer (añadir paso, guardar, cancelar, ruta vacía), la acción
      `walks` en la máquina y el validador, y que 🧭 no mueve con 🛡 encendido.
- [x] Live (owner): grabar las rutas entre estaciones y reproducir cada una
      dos veces. Pasa si las dos acaban con el botón de mano a la vista.
      2026-11-27: `fundicion` (8 pasos) grabada y reproducida dos veces desde
      ⛓ con los 8 gestos completados y `stop: done`; el owner confirma que
      llega («ahora sí»). Falta grabar las demás rutas entre estaciones.
- [x] Perf: n/a.
- Código hecho el 2026-11-26 (suite 789 → 862). Duraciones finales 300, 600 y
  800 ms: el techo de 800 es la decisión de PR-2 para que ■ pare en < 1 s.
- Cambió fuera de la lista de ficheros: `flow-runner.js` (la puerta `walk` que
  usa el panel), `settings.js` y el doble de `files`. `validate` recibe un
  tercer argumento, los ids de ruta conocidos.
- Sin probar en el móvil: que las flechas ↖↗↙↘ y 🧭 se vean, y que reproducir
  pasos seguidos lleve al mismo sitio que grabarlos con pausas.
- Revisión independiente del 2026-11-26 (dos revisores). Pendiente de arreglar
  **después** de que `sonda-caminar` diga qué gesto mueve al personaje:
  - [x] `walk` ignora lo que devuelve `gesture`: un gesto fallido se graba como
        paso entero. Arreglado: solo cuenta un gesto completado.
  - [x] **La base, medida con la sonda:** el paso de joystick era un arrastre
        lento de centro a borde, que no mueve al personaje. Ahora va al borde en
        100 ms y mantiene (`src/core/joystick-trazo.js`); la sonda midió ~250 px
        en 600 ms con esa forma. Pendiente de confirmar en el móvil con 🧭.
  - [ ] Elegir duración mientras camina se ignora sin avisar.
  - [ ] `walk` y `run` comparten la bandera de «dueño de los gestos»; ⛓ no
        comprueba si el panel de rutas está abierto.
  - [ ] Un ■ justo después de «Probar» se puede perder.
  - [ ] El panel no tiene salida en WALKING/NAMING salvo ✕; el texto de fallo
        culpa siempre a 🛡.
  - [ ] La burbuja se puede arrastrar encima del joystick y comerse el gesto.

### PR-4b · Ir a un sitio desde cualquier punto del Campamento

Petición del owner (2026-11-27): que el personaje sepa ir a una posición
indicada desde donde esté. Las rutas grabadas solo valen desde su punto de
partida.

- [x] Sonda: `tools/sonda-minimapa.js`. Premisa medida primero con las fotos
      de `sonda-caminar` (minimapa centrado en el personaje, escala ~1:12) y
      después en el móvil el 2026-11-27, con un cuadrado de 4 × 800 ms:
      arriba (2, −23), derecha (30, −23), abajo (23, −1) / (31, 4), izquierda
      (4, 4) / (3, 4). Resultado: el signo es correcto; los dos trozos
      coinciden al píxel en 3 de 4 tramos y discrepan 8 px en uno; 800 ms son
      ~23 px de minimapa en vertical y ~28 en horizontal (~30–35 ms/px); el
      cuadrado cierra a ~4 px del origen. Consecuencias de diseño: localizar
      con TRES trozos y aceptar solo si dos coinciden (±3 px); bucle cerrado
      con pasos cortos, porque a ciegas deriva.
- [x] Costura medida el 2026-11-27 con un vídeo del owner
      (`docs/research/campamento-minimapa.md`): 178 recortes cosidos con error
      de ~1 px; el Campamento mide ~450×455 px de minimapa y NO cabe en uno
      (±90 px de alcance). La referencia será el mapa cosido.
- [ ] Sonda: `tools/sonda-explorar.js` (el personaje anda solo y guarda
      recortes nativos del minimapa), para coser aquí el mapa definitivo con
      `tools/offline/coser-minimapa.py` (skill `explorar-campamento`).
- [ ] Forma de los datos: `Sitio = { id, title, x, y, ref }` en coordenadas del
      minimapa de referencia (`data/places/<id>.json`; `ref` es
      `referencia.png@<ancho>x<alto>`, la referencia con la que se midió) y la referencia en
      `data/places/referencia.png` (PNG a calidad 100: sin plugin). Se guarda
      poniéndose en el sitio y pulsando 📍. El primer 📍 crea la referencia
      con ese sitio en (0, 0).
- Entrega en dos ZIP pequeños (CLAUDE.md §Ciclo de desarrollo):
  - [x] **4b-1:** localizador puro (tres trozos, consenso de dos) + 📍 que
        guarda sitios. Comprobación en el móvil: guardar dos sitios separados
        y que el log dé coordenadas coherentes con lo andado.
        2026-11-27, log del owner: referencia `(0, 0)` en los tres trozos;
        sitios guardados en (0, 0), (23,5, −50) y (−1, −11); el consenso
        descartó un trozo discrepante en `(56, −17) · (45, −3) · (56, −17)`.
        Fallo de uso: 7 de 10 📍 acabaron «sin nombre» (la pregunta del nombre
        confunde) y 📍 sin «ir a» no tiene efecto visible. Ambos van en 4b-2.
    Cómo se hace y se lee la comprobación de 4b-1 (el owner, en el móvil):

    1. Sin flujo en marcha y con ☰ y 🧭 cerrados (📍 se niega con ellos
       abiertos y lo dice en la burbuja). Si hay restos de pruebas anteriores,
       borrar `data/places/` entero.
    2. Quieto en el sitio A, pulsar 📍 (el nombre se pone solo: `sitio-1`,
       `sitio-2`…, sin diálogo). Sin tocar el joystick hasta que la burbuja diga
       «Referencia creada».
    3. Leer en el log la línea `minimapa: trozos …` de ese 📍: sale una vez por
       comparación y es la prueba de que la referencia es buena. Esperado:
       `(0, 0) · (0, 0) · (0, 0)` (vale ±1 px). Si algún trozo sale `null` o
       distinto, repetir con el personaje QUIETO.
    4. Andar al sitio B (p. ej. 800 ms hacia arriba) y pulsar 📍. En la línea
       `minimapa: trozos …` de ese 📍 tienen que coincidir al menos dos trozos en un valor que case con lo andado (800 ms son ~23 px
       en vertical y ~28 en horizontal; hacia arriba, `y` negativa) y la
       burbuja da ese mismo `(x, y)`.
    5. **Hay que leer la línea por trozo, no fiarse de la burbuja.** Dos trozos
       que coinciden en `(0, 0)` después de haber andado son un falso consenso:
       la burbuja diría «localizado» y el sitio B quedaría en el mismo punto que
       A. Lo mismo si, andando, los tres trozos dan valores distintos entre sí.
       En los dos casos el sitio no vale: borrarlo y repetir.
    6. Si falta la referencia pero hay sitios en `data/places/` (o hay uno
       medido con otra referencia), 📍 se niega y dice qué borrar o restaurar:
       es lo esperado, no un fallo.

  - [ ] **4b-2:** «ir a <sitio>» en ⛓ con el bucle cerrado. Hecho en código
        (`src/core/navigate.js`, `src/autojs/go-to.js`); falta la comprobación
        en el móvil de abajo. Además, 📍 pasa a guardar con nombre automático
        `sitio-<n>` (el diálogo de nombre lo dejó en «sin nombre» 7 de 10 veces).
- [x] Cambio: «ir a <sitio>» en ⛓ como «📍 Ir a <sitio>» (como las rutas salen
      como «🧭 Ruta: …»). Bucle cerrado: localizar → vector al sitio → paso corto
      de joystick (`walk`: 32 ms/px, de 150 a 600 ms) → repetir. Para por
      `llegado` (≤ 2 px), `atascado` (3 pasos seguidos que avanzan < 30% de lo
      esperado; antes prueba de lado, alternando izquierda y derecha),
      `perdido` (3 localizaciones fallidas seguidas) o `limite` (60 pasos o
      2 min). Constantes en `settings.navigate`. Con 🛡 encendido no camina ni
      simula; se niega si el `ref` del sitio no es el de la referencia actual y
      con ☰ o 🧭 abiertos; ■ y bajar volumen paran entre capturas.
  Cómo se hace y se lee la comprobación de 4b-2 (el owner, en el móvil):

    1. Con 4b-1 ya comprobada (referencia buena). Con 🛡 APAGADO y ☰ y 🧭
       cerrados, ir al sitio A y pulsar 📍 (`sitio-1`), andar ~1,5 s hacia
       arriba y pulsar 📍 (`sitio-2`). Mira en el log `sitio: sitio-2 en (x, y)`
       con `y` negativa.
    2. Alejarse del sitio a mano (otros ~2 s en cualquier dirección). Abrir ⛓:
       salen «📍 Ir a sitio-1» y «📍 Ir a sitio-2». Elegir «📍 Ir a sitio-2».
    3. El log tiene que mostrar, por paso, una línea
       `ir-a: sitio-2 desde (x, y) → paso <rumbo> <ms> ms` con las `(x, y)`
       acercándose a las del sitio, pasos de ≤ 600 ms, y al final
       `ir-a: sitio-2 fin: llegado (a N px del sitio, …)` con N ≤ 2. La burbuja
       acaba en «📍 Llegué a sitio-2». Entre línea y línea sale una
       `minimapa: trozos …` con al menos dos trozos iguales.
    4. Lo que NO es un fallo: `fin: atascado` contra un obstáculo (con
       `(de lado, hay algo en medio)` antes), `fin: perdido` si el minimapa no
       se localiza (repetir con el personaje fuera de zonas oscuras) y, con 🛡
       encendido, «🛡 encendido: no camino» sin ningún paso.
    5. Si las `(x, y)` del log se alejan en vez de acercarse, el signo o la
       escala están mal: no tocar `navigate.js`, apuntar las líneas y volver a
       medir con `tools/sonda-minimapa.js`.
- [ ] Live (owner): desde tres sitios distintos del Campamento, ir a la
      Fundición. Pasa si las tres llegan y el título del panel se lee por OCR.

### PR-3 · Flujo «Campamento v1» escrito a mano (caso real)

- [ ] Sonda: `tools/sonda-panel-estacion.js`, con el panel de una estación
      abierto. Mide si el OCR lee el título y las filas «Se puede crear: N», y si
      tocar una fila y leer el botón distingue «Crear» de «Acelerar». Va después
      de que `tools/sonda-caminar.js` diga qué gesto mueve al personaje.
- [ ] Depende de: PR-0 y PR-2, y de las capturas del owner (ver Preguntas
      abiertas).
- [ ] Ficheros: `data/flows/campamento.json`,
      `assets/templates/camp-*@2316x1080.png` y `src/config/targets.js`
      (targets de los edificios).
- [ ] Cambio: la ronda por los edificios. Para cada uno: caminar hasta la
      estación (`walk`) hasta que aparezca el título de su panel, y según lo que
      haya, «disponible» → acción, o si no, cerrar. Después la siguiente. La
      v1 cubre solo las estaciones más cercanas al spawn. Antes de caminar se
      comprueba si el botón «Craft» del HUD abre las recetas sin moverse: si es
      así, la ronda pasa a ser de menús y `walk` sobra.
- [ ] Resultado visible: desde el Campamento, una pulsación recorre todos los
      edificios y vuelve.
- [ ] Unit: el validador acepta el JSON, y un test de humo con frames grabados
      de cada pantalla recorre el grafo entero.
- [ ] Live (owner): tres rondas seguidas. Pasa si las tres terminan en el nodo
      final sin `abort` y no hay ningún tap fuera de un edificio.
- [ ] Perf: duración de la ronda, solo informativa.

### PR-4 · Grabador de flujos desde el juego (Tarea 2)

- [ ] Sonda: la que necesite el grabador de nodos (recorte + toque en el
      juego). Se define cuando PR-3 haya medido cómo se reconoce cada pantalla.
- [ ] Depende de: PR-3. El formato tiene que haber aguantado un caso real antes
      de grabarlo.
- [ ] Ficheros: `src/core/recorder-machine.js` (modo «flujo»: cada nodo
      reutiliza recuadro → toque), `src/autojs/overlay.js` (botones «+ nodo»,
      «terminar», «alternativa de este nodo») y `src/core/flow-validate.js`
      (se reutiliza al guardar).
- [ ] Cambio: el owner graba un flujo nodo a nodo jugando. Cada toque recorta
      la plantilla y crea el nodo encadenado. Se guarda en `data/flows/<id>.json`
      con self-test de cada plantilla.
- [ ] Resultado visible: grabar «ronda corta» de dos edificios y ejecutarla sin
      editar el JSON a mano.
- [ ] Unit: transiciones del grabador en modo flujo, y que el JSON guardado pasa
      `flow-validate`.
- [ ] Live (owner): grabar y ejecutar en `dryRun`, y después real. Pasa si el
      flujo grabado se completa dos veces seguidas.
- [ ] Perf: n/a.

### PR-5 · Reconocer por texto (OCR) (Tarea 3a)

- [x] Depende de: PR-1.
- [x] Ficheros: `src/autojs/screen.js` (`matchText` sobre `ocr.detect` en una
      región), `src/core/flow-machine.js` (el kind `text` ya existe en la unión:
      solo se cablea) y sus tests.
- [x] Cambio: un nodo puede reconocerse por un texto, como el nombre del edificio
      o «Recoger».
- [x] Unit: el doble de `ocr` devuelve cajas y `matchText` encuentra el texto
      normalizado (mayúsculas y acentos).
- [ ] Live (owner): sonda en el Campamento. Pasa si lee el título de 3 edificios.
- [ ] Perf: ms por `ocr.detect` en la región, con la base medida primero. Falla
      si supera los 1500 ms.
- Código hecho el 2026-11-26 (suite 775 → 784). API verificada en las
  declaraciones oficiales: `ocr.detect(img) → [{label, confidence, bounds}]`.
  `flow-machine.js` no necesitó cambios.
- Live y Perf: `tools/sonda-ocr.js` en el móvil, con `REGION` sobre el título
  de 3 edificios. Imprime lo leído, los ms de cada pasada y un veredicto contra
  1500 ms.
- Límites conocidos: un nodo `text` no tiene umbral de confianza (acierta si el
  texto está contenido) y un texto partido en dos cajas no se reconoce.

### PR-6 · `matchFeatures` para no depender de la resolución (Tarea 3b)

- [ ] Sonda: una línea en el móvil, `typeof images.matchFeatures`. Si no es
      una función en la 6.8.0, PR-6 sigue aplazado.
- [ ] Depende de: PR-5 (mismo fichero, `screen.js`).
- [ ] Ficheros: `src/autojs/screen.js` y sus tests.
- [ ] Cambio: el kind `features` usa `images.matchFeatures`. Una plantilla
      grabada en una resolución vale en otra.
- [ ] Live (owner): la misma plantilla a dos escalas de captura. Pasa si las dos
      la encuentran.
- [ ] Perf: ms por match frente a la plantilla normal (base primero). Falla si
      supera 3×.
- **Aplazado el 2026-11-26.** `images.matchFeatures` no existe en las
  declaraciones fijadas en `test/autojs-api.txt` (commit 58af960), que son las
  de la versión del móvil. Sí existe en las declaraciones actuales de AutoJS6
  (`detectAndComputeFeatures` + `matchFeatures`, que devuelve un `ObjectFrame`).
  Además no hace falta todavía: el owner graba las plantillas en el mismo móvil
  donde corren, así que no hay otra resolución que cubrir. Se retoma si cambia
  de móvil o actualiza AutoJS6: primero comprobar en el móvil
  `typeof images.matchFeatures`.

## AutoJS6 6.8.0 en el móvil (2026-11-26)

El móvil ya no tiene la 6.7.0 con la que se midió todo, sino la **6.8.0**. Dos
consecuencias:

- Trae un módulo global `settings` que tumbaba el arranque (`46f18f0`, ahora
  vigilado por `test/autojs-globales.txt`).
- `test/autojs-api.txt` sigue congelado en las declaraciones de 6.7.0
  (`58af960`). Hay que regenerarlo contra 6.8.0. Puede que `images.matchFeatures`
  ya exista, que es la condición para retomar PR-6.

## Lo que enseñó el vídeo del Campamento (2026-11-26)

Detalle y coordenadas en `docs/research/campamento-video.md`. Lo que cambia PR-3:

- Joystick flotante: `walk` solo necesita un centro en la mitad izquierda.
- El botón de mano (1726, 810) abre el panel, pero **no indica a qué estación
  se ha llegado**: aparece junto a cualquier cosa interactuable. Lo que dice
  dónde estás es el título del panel, leído por OCR.
- Si hay producción terminada, el primer toque de la mano la recoge y el panel
  se abre con el segundo (visto una vez). El flujo toca la mano y, si en ~0,5 s
  no ve un título, vuelve a tocar.
- Rutas medidas en el vídeo (`docs/research/campamento-rutas.md`): Fundición →
  Banco → Mesa → Almacén → Kyoko, con error de 25–45 px de vídeo. La de la
  aparición a la Fundición tiene el primer tramo sin medir. Las estaciones
  están a ~100 px unas de otras, así que un fallo puede abrir la de al lado: el
  flujo comprueba el título y corrige.
- «Disponible» = «Se puede crear: N» > 0 en una fila del panel (OCR, PR-5).
- **Trampa:** con una receta en marcha, el botón «Crear» pasa a ser «Acelerar»
  (gasta gemas) **en el mismo sitio**. El nodo de crear se reconoce por el
  texto «Crear», nunca se pulsa por posición.
- Estaciones vistas: Fundición, Banco de carpintero, Mesa de costura (y el
  Ahumadero ya conocido). Además, el cofre con «Disponer todo».

## Lo que ya se sabe del juego

Investigado el 2026-11-26 en `docs/research/dead-impact-juego.md`, con fuente o
etiqueta de inferido en cada dato. Lo que cambia el plan:

- El Campamento se **recorre a pie con joystick** (inferido, fiabilidad alta).
  De ahí la acción `walk`.
- Cada estación abre un panel con título «NOMBRE • NIVEL», receta y un botón de
  acción ancho. El nombre del título es el reconocedor de «estoy en X».
- La lista completa de edificios y cómo se ve «listo» **no está publicada en
  ningún sitio**. Solo sale de capturas del móvil.
- **Riesgo de cuenta.** La EULA (§6.2.4, comprobada en deadimpact.com/di_license)
  prohíbe «automation software, bots», con castigo hasta el bloqueo permanente.
  No consta ningún baneo público por auto-clicker. Mitigación: jitter en tiempo
  y posición (ya está en `humanize.js`), límites `maxRuntimeMs`/`maxSteps`, sin
  bucles nocturnos y sin PvP. La decisión de asumirlo es del owner.

Las capturas que faltan van juntas en la sesión de móvil de PR-0, en la lista
de §Capturas del informe. Después ya no hace falta explicar nada: el grabador
(PR-4) captura el resto jugando.

## Lo que queda sin probar

- Todo el comportamiento en vivo depende del móvil del owner. Las cajas Live son
  suyas.
- No se sabe aún si `ocr.detect` existe en el AutoJS6 6.7.0 instalado. La sonda
  de PR-5 lo dice primero.
