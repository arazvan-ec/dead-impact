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
A1 el juego desde internet ──► A2 atlas de pantallas ──► A3 «¿en qué pantalla estoy?» en el móvil
                                                        │
A4 mapas y sitios (PR-4b de campamento-flows) ──────────┼──► A5 flujos de interacción ──► A7 mazmorra entera
                                                        │
A6 combate (premisa más incierta) ──────────────────────┘
```

- A1 y A4 son independientes. A2 espera a A1. A3 espera a A2.
- A5 espera a A3 y A4. A6 espera a A3. A7 espera a A5 y A6.
- Todas las que tocan la burbuja o gestos necesitan la prueba del owner en el
  móvil antes de pasar a `main`.

### A1 · El juego desde internet (sin vídeos ni sesiones del owner)

Decisión del owner (2026-11-27): no grabar vídeos ni sesiones; Claude busca la
información del juego en internet. Arranque aprobado ese día para A1–A7.

- [x] Sonda: la propia búsqueda. Premisa a medir: cuántas pantallas, mapas y
      mazmorras del juego se pueden documentar con imágenes y textos públicos
      (capturas de Play y App Store, web oficial, notas de versión, canales
      públicos de VK y Telegram). Lo que no aparezca en ninguna fuente pública
      se marca como hueco, sin inventarlo.
- [x] Cambio: `docs/research/atlas-web/` con las imágenes descargadas y su
      fuente, y un índice de pantallas, mapas, mazmorras y mecánicas con la
      etiqueta de fuente o inferido en cada dato.
- Hecho el 2026-11-27: 18 pantallas (11 con imagen), 16 mapas y lugares, 6
  mazmorras y modos, 29 imágenes con su fuente, 2.250 reseñas de Play leídas.
  Huecos: el interior de cualquier mazmorra, la lista completa de lugares, 7
  pantallas solo por nombre, casi nada en español. Lo que cambia el plan: el
  HUD de combate se ve entero (enemigos como manchas rojas en el minimapa,
  barra del objetivo, vida como «1 710/3 204», 4 habilidades) y varias reseñas
  dicen que el ataque es automático. Si se confirma, A6 es mucho más fácil de
  lo supuesto: su sonda se adelanta en cuanto A3 lo permita.
- [ ] Límite conocido: las imágenes de internet están en inglés y a otra
      resolución. Sirven para saber qué existe y qué hace; las plantillas para
      reconocer cada pantalla en el móvil se toman en el móvil (A3).

### A2 · El atlas de pantallas

- [ ] Sonda: el índice de A1. Premisa: que cada pantalla tiene un título o una
      zona fija con la que reconocerla (en las capturas públicas, los paneles
      llevan título «NOMBRE • NIVEL»).
- [ ] Cambio: herramienta offline que agrupa las capturas en pantallas y una
      skill `catalogar-pantallas` con la receta, como `explorar-campamento`.
      Por pantalla: ficha en `docs/atlas/` y datos en `data/atlas/pantallas/`.
- [ ] Resultado visible: el índice del atlas, con cada pantalla, cómo se
      reconoce, sus botones y a dónde llevan.

### A3 · «¿En qué pantalla estoy?» en el móvil

- [ ] Sonda: con el atlas cargado, el móvil lee por OCR el título de cada
      pantalla por la que pasa el owner mientras juega normal, y lo apunta en
      el log con una captura. Premisa: acierto y ms por consulta. Las capturas
      que guarda son las plantillas reales del atlas en su móvil.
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
