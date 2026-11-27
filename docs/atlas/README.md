# Atlas de pantallas de Dead Impact

Fase A2 de `docs/plans/atlas-del-juego.md`. Un catálogo de pantallas del juego:
cómo reconocer cada una, qué elementos tiene, qué hace cada uno y a qué otra
pantalla lleva. Sirve para que el móvil conteste «¿en qué pantalla estoy?» (A3)
y para escribir flujos contra pantallas conocidas y no contra coordenadas
sueltas (A5). Esta fase es solo datos, validador e índice: no hay código de
móvil.

- Datos: `data/atlas/pantallas/<id>.json`, uno por pantalla.
- Validador: `src/core/atlas-validate.js` (JS puro). Lo vigilan
  `test/atlas-validate.test.js` (cada regla falla al romperla) y
  `test/atlas-datos.test.js` (el atlas que hay en el repo valida).
- Fichas legibles: una por pantalla medida en el móvil (enlazadas abajo). Las de
  la web no tienen ficha: su dato entero cabe en el JSON y en
  `docs/research/atlas-web/README.md`, y no hay captura propia que enseñar.

## Dos orígenes, dos grados de confianza

- **`movil`**: pantallas vistas en los vídeos del owner, en español, con
  coordenadas pasadas a 2316x1080 (`docs/research/campamento-video.md`) o medidas
  sobre captura nativa (`src/config/targets.js`). Las regiones o toques cuyo
  elemento lleva una captura `.jpg` en su `fuente` están **derivados del
  fotograma** (×2,25) y valen unos ±35 px: son orientativos hasta recortarlos
  en el móvil (A3).
- **`web`**: pantallas de capturas públicas, en inglés o ruso y a otra
  resolución (`docs/research/atlas-web/README.md`). Sirven para saber qué existe
  y qué hace. **No llevan región ni reconocedor** (`reconocer: []` con una
  `nota`): inventarlas rompería A3. La plantilla de cada una se toma en el móvil.

## Forma de una pantalla

```
Pantalla = { id, nombre, nombre_es?, origen: 'movil' | 'web', fuente: string[],
             reconocer: Recognizer[], nota?, peligro?,
             elementos: [{ id, que, region?, accion?, peligro?, fuente? }],
             transiciones: [{ elemento, lleva_a }] }
Recognizer = { kind: 'always' } | { kind: 'template', target } | { kind: 'text', text, region }
```

El `Recognizer` es el de `docs/plans/campamento-flows.md` §Forma de los datos
(sin `features`, que el atlas no usa). Reglas del formato que no salen del plan:

- **`fuente` obligatoria** en cada pantalla (rutas de los ficheros de origen) y
  opcional en cada elemento. El test comprueba que existen.
- **Se reconoce si casa cualquiera** de los `reconocer`. Vacío solo con `nota`
  que diga por qué. Cuando casan varias pantallas (el AHUMADERO casa también
  `panel-estacion`), A3 elige la del reconocedor más específico: el título.
- **`accion`** es un subconjunto de la `Action` de los flujos: `tap` (a `{x, y}`
  o `'match'`, que exige `region`), `none` o `back`. **Un elemento con `peligro`
  no puede llevar `accion`**: así un flujo que copie las acciones del atlas no
  pulsa «Acelerar» ni un anuncio a ciegas; quien lo necesite escribe la suya.
- **`transiciones`**: un elemento sin transición deja en la misma pantalla.
  Varias transiciones del mismo elemento son alternativas según dónde estés
  (la mano del Campamento abre una estación, el almacén o a Kyoko).
  `lleva_a: 'desconocida'` es «aún no se ha visto adónde lleva», no un error.
- Regiones y toques caben en 2316x1080; las claves desconocidas se rechazan.

## Pantallas medidas en el móvil (6)

| Pantalla | Nombre | Elementos | Reconocedores | Peligro |
| --- | --- | --- | --- | --- |
| [`ahumadero`](ahumadero.md) | AHUMADERO / Smokehouse panel | 4 | 2 reconocedor(es) | `acelerar` |
| [`almacen`](almacen.md) | Almacén / Storage chest | 3 | 2 reconocedor(es) | — |
| [`campamento-hud`](campamento-hud.md) | Campamento / Camp HUD | 7 | 1 reconocedor(es) | `minimapa`, `arena-pvp` |
| [`dialogo-kyoko`](dialogo-kyoko.md) | Kyoko / Kyoko NPC dialogue | 5 | 2 reconocedor(es) | `tienda-arena`, `intercambiar`, `reparar` |
| [`mejora-de-arma`](mejora-de-arma.md) | MEJORA DE ARMA / Weapon upgrade | 3 | 1 reconocedor(es) | `boton-mejorar` |
| [`panel-estacion`](panel-estacion.md) | Panel de estación («NOMBRE • NIVEL») / Production station panel | 14 | 1 reconocedor(es) | `acelerar` |

## Pantallas solo de la web (15)

| Pantalla | Nombre | Elementos | Reconocedores | Peligro |
| --- | --- | --- | --- | --- |
| `clanes` | Clans | 0 | ninguno | — |
| `cofre-final` | Location final chest | 2 | ninguno | `duplicar-anuncio` |
| `dialogo-npc` | NPC dialogue | 4 | ninguno | — |
| `diario` | Survivor diary and faction tasks | 2 | ninguno | `saltar-tarea` |
| `hud-localizacion` | Location HUD (exploration and combat) | 20 | ninguno | `telegram`, `tienda-icono`, `pvp` |
| `inventario` | Inventory and character | 10 | ninguno | `tienda` |
| `mapa-mundo` | World map | 5 | ninguno | — |
| `menu-lateral` | Sidebar menu | 10 | ninguno | `tienda` |
| `muerte-revivir` | Death and revive | 3 | ninguno | pantalla entera; `revivir-oro`, `revivir-anuncio` |
| `panel-receta-arma` | Weapon recipe panel (forge) | 4 | ninguno | — |
| `pantalla-carga` | Loading screen | 4 | ninguno | `botones-soporte` |
| `pase-de-batalla` | Battle pass | 2 | ninguno | `comprar-elite` |
| `reparar-estructura` | Repair or build a structure | 2 | ninguno | — |
| `talentos` | Multiclass talents | 1 | ninguno | — |
| `tienda` | Store | 1 | ninguno | pantalla entera; `oferta` |

## Peligros

Gastan gemas, oro o dinero real, lanzan anuncios, sacan del juego o son PvP.
Están marcados con `peligro` y sin `accion`:

- `acelerar` (`panel-estacion`, `ahumadero`): ocupa el mismo sitio que «Crear».
  **El nodo de «Crear» se reconoce por el texto del botón, nunca por posición.**
  Por eso `crear` de `panel-estacion` lleva un aviso en su `que`.
- `minimapa` y `arena-pvp` del Campamento: salir de la base y PvP.
- `tienda-arena`, `intercambiar`, `reparar` (Kyoko) y `boton-mejorar`: gastan
  monedas o recursos (inferido, sin ver cuánto).
- En la web: tienda, revivir con oro o anuncio, saltar el diario con oro,
  comprar el pase Elite, duplicar el cofre con anuncio, Telegram y Discord.

## Huecos

- **Ninguna pantalla de la web tiene reconocedor.** Hasta A3 no se sabe cuál es su
  título en español ni dónde cae.
- **`desconocida`**: `crear` (qué pasa al fabricar: ¿se cierra el panel?),
  Tienda de la Arena, Intercambiar, Reparar, ✕ de MEJORA DE ARMA, el minimapa y
  los destinos del menú lateral que aún no son pantalla.
- **«Crear» activo** no se ha visto en el vídeo (todos grises o en «Acelerar»),
  ni el panel con una receta terminada. Las coordenadas de «Crear» difieren
  entre el ahumadero (1673, 983, medida) y el vídeo (1805, 983): ambas caen
  dentro del botón.
- Sin ver: la pestaña de mejora de las estaciones (solo en la web), las
  pestañas de MEJORA DE ARMA, la tarjeta «CAMPAMENTO · Solo» al entrar, el
  interior de las mazmorras, el menú lateral entero, el mapa del mundo en
  español y casi todo en español para las pantallas de la web.
- No hay un `campamento-hud` por estado (con la mano, sin ella, con la
  insignia): el reconocedor es el mismo, `Toca para salir`.
- Los mapas (`Mapa = { id, nombre, minimapa, sitios }` del plan) son de A4, no de
  este atlas.
