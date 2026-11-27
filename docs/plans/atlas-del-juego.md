# Plan: el atlas del juego y los flujos que se construyen encima

Proceso: pstack (playbook *Multi-phase plan*). Petición del owner del
2026-11-27: que Claude conozca todas las pantallas, mapas y opciones de Dead
Impact, sepa qué es cada cosa que aparece, y sobre eso se construyan flujos de
movimiento, de interacción, de ataque y flujos enteros (una mazmorra), sin que
el owner tenga que explicar ni grabar el juego.

Reglas que mandan sobre todo el plan: `CLAUDE.md` §Ciclo de desarrollo (cada
fase empieza por una sonda que mide su premisa en el móvil) y §Verificación
(suite, revisión independiente y sonda antes de cada ZIP).

## Qué cambia

Hoy el repo sabe de pocas pantallas sueltas (el Ahumadero, los paneles de
estación) y de un mapa (el Campamento). La pieza que falta es un **atlas**: un
catálogo de pantallas del juego, cada una con cómo reconocerla, qué elementos
tiene, qué hace cada uno y a qué pantalla lleva. Con el atlas, el móvil puede
contestar «¿en qué pantalla estoy?», y un flujo deja de ser una lista de toques
para ser un recorrido por pantallas conocidas, que sabe qué hacer con cada cosa
que aparece y qué hacer si aparece algo inesperado.

## Forma de los datos

```
Pantalla = { id, nombre, reconocer: Recognizer[],   // OCR de un título o plantilla; ver flow-machine
             elementos: [{ id, que, region, accion }],
             transiciones: [{ elemento, lleva_a: PantallaId }] }
Mapa     = { id, nombre, minimapa: 'data/places/<mapa>.png', sitios: Sitio[] }
```

Fichero por pantalla en `data/atlas/pantallas/<id>.json` y su ficha legible en
`docs/atlas/<id>.md` con las capturas. El `Recognizer` es el mismo de
`docs/plans/campamento-flows.md` §Forma de los datos: el atlas no inventa un
segundo formato.

## Fases en orden

```
A1 grabadora de sesión ──► A2 atlas de pantallas ──► A3 «¿en qué pantalla estoy?» en el móvil
                                                        │
A4 mapas y sitios (PR-4b de campamento-flows) ──────────┼──► A5 flujos de interacción ──► A7 mazmorra entera
                                                        │
A6 combate (premisa más incierta) ──────────────────────┘
```

- A1 y A4 son independientes. A2 espera a A1. A3 espera a A2.
- A5 espera a A3 y A4. A6 espera a A3. A7 espera a A5 y A6.
- Todas las que tocan la burbuja o gestos necesitan la prueba del owner en el
  móvil antes de pasar a `main`.

### A1 · Grabadora de sesión: el owner juega y el móvil apunta

- [ ] Sonda: `tools/sonda-sesion.js`. Premisa a medir: (1) que la captura de
      pantalla incluye los puntos de «Mostrar toques» (en las grabaciones de
      vídeo sí salen; en `captureScreen` está sin medir); (2) que guardar una
      captura solo cuando la pantalla cambia (diferencia en una versión
      reducida) cabe en el móvil sin estorbar al juego: ms por vuelta y MB por
      minuto.
- [ ] Cambio: el owner juega 5–10 minutos con normalidad (menús, estaciones,
      mapa, una partida). La grabadora guarda una captura cada vez que la
      pantalla cambia de verdad, con la hora, en `Pictures/dead-impact-sesion/`.
      No toca nada.
- [ ] Resultado visible: una carpeta con todas las pantallas que el owner
      visitó, en orden, con sus toques.

### A2 · El atlas de pantallas

- [ ] Sonda: la carpeta de A1. Premisa: que las capturas se agrupan por
      pantalla con un título legible por OCR o una zona fija reconocible.
- [ ] Cambio: herramienta offline que agrupa las capturas en pantallas y una
      skill `catalogar-pantallas` con la receta, como `explorar-campamento`.
      Por pantalla: ficha en `docs/atlas/` y datos en `data/atlas/pantallas/`.
- [ ] Resultado visible: el índice del atlas, con cada pantalla, cómo se
      reconoce, sus botones y a dónde llevan.

### A3 · «¿En qué pantalla estoy?» en el móvil

- [ ] Sonda: con el atlas cargado, el owner pasa por 10 pantallas y el log dice
      cuál cree el móvil que es cada una. Premisa: acierto y ms por consulta.
- [ ] Cambio: un reconocedor de pantallas en `src/core/` sobre los
      reconocedores que ya existen (plantilla y OCR) y una línea en la burbuja
      con la pantalla actual.

### A4 · Mapas y sitios

- [ ] Sonda: la de `docs/plans/campamento-flows.md` §PR-4b (localizar por
      minimapa, medida) y `tools/sonda-explorar.js` en cada mapa nuevo.
- [ ] Cambio: lo que PR-4b ya planifica (📍 sitios, «ir a»), repetido por mapa.

### A5 · Flujos de interacción

- [ ] Sonda: la de PR-3 de `campamento-flows.md` (panel de estación por OCR).
- [ ] Cambio: el flujo del Campamento (PR-3) y los demás de interfaz fija que
      el atlas descubra (cofres, diarias, correo), escritos contra pantallas
      del atlas y no contra coordenadas sueltas.

### A6 · Combate

- [ ] Sonda: `tools/sonda-combate.js` en una zona PvE fácil. Premisa, la más
      incierta del plan: que los enemigos se pueden detectar en pantalla o en
      el minimapa (marcas rojas, barras de vida) y que los botones de ataque y
      habilidades se pulsan y responden como los demás. Sin esta medida no se
      escribe ni una línea de combate.
- [ ] Cambio: un flujo de combate básico (acercarse, atacar, curarse por
      debajo de un umbral de vida, huir si algo sale mal).
- [ ] Riesgo de cuenta: la EULA (§6.2.4) prohíbe «automation software, bots»;
      automatizar combate es lo más visible para el servidor. Nunca PvP.

### A7 · Una mazmorra entera

- [ ] Sonda: el atlas y los mapas de una mazmorra concreta, más A6 medido.
- [ ] Cambio: el flujo que encadena entrar, moverse por sitios, combatir,
      lootear y salir, sabiendo qué hacer con cada pantalla que aparezca y
      parando ante lo desconocido.

## Lo que queda sin probar

Todo lo de arriba depende del móvil del owner. A6 puede salir mal por la
premisa: si los enemigos no se distinguen de forma fiable en la imagen, el
combate automático no se construye y se dice.
