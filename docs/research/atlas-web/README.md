# Dead Impact desde internet: pantallas, mapas, mazmorras y mecánicas

Fase A1 de `docs/plans/atlas-del-juego.md`. Investigación web del 2026-11-27,
sin vídeos ni sesiones del owner. Amplía `../dead-impact-juego.md` (identidad,
versiones, EULA) y `../campamento-video.md` / `../campamento-rutas.md` (el
Campamento medido en el móvil). Lo que ya está allí no se repite aquí.

Etiquetas en cada dato:

- **[fuente]**: está en la URL o imagen citada.
- **[inferido]**: razonado a partir de una fuente (casi siempre, mirando una
  imagen).
- **[suposición]**: sin apoyo directo; hay que confirmarlo en el móvil.

## Resumen

- **Pantallas o paneles documentados: 18** (11 con imagen y 7 solo de nombre), más una tabla de XP que no es una pantalla.
- **Mapas y localizaciones con nombre: 16** (4 asentamientos o bases de
  facción, el Campamento, 3 biomas y 8 localizaciones o modos con nombre). El
  mapa del mundo tiene **~22 nodos visibles**; una reseña habla de **27
  localizaciones**. No hay ninguna lista oficial con todos los nombres.
- **Mazmorras o modos de mazmorra con nombre: 6** (Catacumbas / «Убежище»,
  Profundidades / «Глубь», Laberinto Astral, Fundición, Cuevas y las
  localizaciones de raid). De ninguna se publica su recorrido, sus salas ni su
  jefe.
- Sigue sin existir wiki, fandom, subreddit ni guía de localizaciones. YouTube
  (páginas, búsqueda, Invidious) devuelve captcha desde este entorno. Las
  miniaturas de `i.ytimg.com` sí bajan.
- **Imágenes: 29**, 7,5 MB, en `img/`. La tabla de fuentes está al final.

**El hallazgo más útil para automatizar:** hay capturas reales del HUD actual en
ruso, tomadas por jugadores en diciembre de 2025 (canal público de Telegram
`t.me/s/dead_Impact`), con minimapa, barra del objetivo, botones de habilidad,
barra de vida y ranuras rápidas. Las capturas de las tiendas son de marketing:
recortan el HUD o enseñan una versión antigua (sin minimapa).

---

## (a) Pantallas, menús y paneles

Las posiciones van en **% del ancho y del alto de la pantalla**, medidas sobre la
imagen citada. Sirven para saber dónde buscar, no como coordenadas: las
plantillas y regiones de verdad se miden en el móvil (A3), a 2316x1080 y en
español.

### A1. Pantalla de carga («LOADING» / «ЗАГРУЗКА»)

- **Qué es:** aparece al entrar o cambiar de localización. [fuente]
  `img/gop-pantalla-carga-new-city.jpg`
- **Elementos:** el **nombre de la localización en grande** a la izquierda
  («NEW CITY»), un consejo con icono abajo («CRAFTING ITEMS — … Crafting
  section is in the sidebar menu»), «LOADING» abajo a la derecha, versión,
  ID y servidor arriba a la derecha («Server: green.europe»), y dos botones
  redondos arriba a la izquierda (soporte, Discord). [fuente] La captura de
  temporada lleva arte de evento y «ЗАГРУЗКА 100%». [fuente]
  `img/tg-pantalla-carga-temporada22.jpg` («Сезон 22 — встречайте Хэллоуин!»)
- **Cómo reconocerla:** el texto de carga abajo a la derecha. El nombre grande
  de la localización dice **a dónde vas**: es el reconocedor más barato para
  saber en qué mapa entras. [inferido]
- **Para automatizar:** esperar a que desaparezca. Las reseñas dicen que los
  cambios de localización son el momento con más cierres y desconexiones.
  [fuente: reseñas de Play, ver §d]

### A2. HUD en una localización (exploración y combate)

La pantalla principal del juego. Hay dos versiones públicas.

**HUD actual (dic. 2025, capturas de jugadores, en ruso)**: `img/tg-hud-combate-jefe-snezhny-volk.jpg`
(800x360) y `img/tg-hud-mazmorras-6-capturas.jpg` (6 más pequeñas). [fuente]

| Elemento | Dónde (% x, % y) | Qué es |
| --- | --- | --- |
| Minimapa | 5–17 %, 3–25 % | arriba a la izquierda, ver A3 |
| Retrato del grupo | 17–30 %, 3–15 % | nivel en un escudo + nombre de cada compañero |
| Objetivo de la localización | 5–15 %, ~35 % | texto amarillo con icono y un contador «N/M»; a esta resolución no se lee [inferido] |
| Barra del objetivo o jefe | 42–62 %, ~12 % | **nombre + «Ур. N»** sobre una barra roja («Снежный Волк Ур. 43», Lobo de las Nieves, nivel 43). Aparece al fijar un enemigo [inferido] |
| Iconos arriba a la derecha | 75–99 %, 3–8 % | evento con temporizador («5д 15ч»), un icono de habilidad/evento, Telegram, tienda (carrito con %), diario (libro) |
| Menú lateral (≡) | ~97 %, ~41 % | botón redondo en el borde derecho |
| Habilidades | arco 78–92 %, 45–80 % | 4 botones redondos naranjas alrededor del arma |
| Ataque / arma principal | ~88 %, ~70 % | círculo grande con el arma y su nivel («Lv.60»); a su lado, un botón pequeño de cambiar arma |
| Esquivar / correr | ~97 %, ~83 % | icono de persona corriendo |
| Mano (interactuar) | ~87 %, ~73 % | aparece cerca de algo con lo que interactuar (ver A10) |
| Ranuras rápidas | 82–99 %, ~92 % | 4 consumibles con contador |
| Mochila / inventario | ~76 %, ~93 % | botón de bolsa |
| Vida del jugador | 44–60 %, ~96 % | barra roja con «actual/máx» («1 710/3 204») |
| Nivel | ~41 %, ~94 % | escudo con el número |
| Chat | ~36 %, ~93 % | burbuja; los mensajes salen encima de la barra de vida |
| Joystick | ~16 %, ~80 % | flotante, mitad izquierda (ya medido en `../campamento-rutas.md`) |
| PvP | ~6 %, ~80 % | icono «PVP» con espadas cruzadas, junto al joystick, solo en algunas localizaciones [inferido] |

Otros estados vistos [fuente: mismas capturas]:

- **Borde rojo en toda la pantalla** con la vida baja. [inferido] Es una
  buena señal de «cúrate» que se mide con el color medio del borde.
- **Círculos rojos concéntricos en el suelo**: el aviso de un ataque de área
  del enemigo («telegraph»). [inferido]
- **Números de daño** naranjas sobre el objetivo («2910»). [fuente]
- **Botón «Fast party play»** (partida rápida en grupo) con un contador de
  jugadores, bajo el minimapa. [fuente] `img/appstore-es-hud-minimapa-botin.jpg`.
  En dos capturas rusas hay un botón igual en el mismo sitio, con el texto
  ilegible. [inferido]

**HUD antiguo o de marketing (Play, 2024)**: `img/play-hud-exploracion-bosque.jpg`,
`img/play-combate-grupo-zombis.jpg`, `img/play-combate-jefe-smaher.jpg`,
`img/play-new-city-hub.jpg`. [fuente] Sin minimapa; dos habilidades naranjas,
el arma grande, un botón de herramienta (hacha y pico) para recolectar, un
botón de ajustes (engranaje), barra de XP «911/1000» con el nivel en un
hexágono, y 4 ranuras abajo a la derecha. **No usar para plantillas**: el HUD
cambió. [inferido]

**Cómo reconocer el HUD:** el arma grande con «Lv.N» abajo a la derecha y la
barra de vida abajo en el centro están siempre. [inferido]

### A3. Minimapa

- **Dónde:** arriba a la izquierda, ~12 % del ancho. [fuente] `img/tg-hud-*`,
  `img/appstore-es-hud-minimapa-botin.jpg`
- **Qué enseña:** el jugador como flecha blanca en el centro; **enemigos como
  manchas o calaveras rojas**; recursos como iconos verdes (árboles, plantas);
  cofres como iconos amarillos; aliados y NPC; un ✕ rojo donde hay un enemigo
  élite muerto con loot. [fuente: capturas; los ✕ de élite los cuenta una
  reseña rusa de Play]
- En la captura de marketing de App Store el minimapa está **girado 45°**
  (rombo). En las capturas de jugadores es un cuadrado sin girar. Ya se midió
  en el Campamento que no rota y va a ~1:12 (`../campamento-minimapa.md`).
- **Para automatizar:** contar píxeles rojos en el minimapa es la forma más
  barata de saber si hay enemigos cerca y en qué dirección. [inferido]
  Toca el minimapa para salir de la base («Toca para salir», dato del owner).

### A4. Panel de estación de producción («NOMBRE • NIVEL»)

- **Ejemplo:** «SMOKEHOUSE • I» = el **AHUMADERO** que ve el owner en español.
  Con esto se confirma el nombre inglés. [fuente]
  `img/gop-panel-smokehouse-ahumadero.jpg`
- **Elementos:** título arriba a la izquierda; lista de 4 recetas con tier en
  romanos (I–IV); en cada fila «Available craft: N» o «Machine has to be
  upgraded»; a la derecha la receta con nombre y «Tier • I», **tiempo
  «00:00:30»**, «Amount: 1» con − / barra 1–20 / +, «Required to craft:» con
  «3/3»; botón ancho **«Craft»**; «✕ CLOSE» en vertical arriba a la derecha;
  abajo en el centro **dos pestañas con icono**: producción (máquina) y
  **mejora** (doble chevron). [fuente]
- **Cómo reconocerlo:** el título «NOMBRE • NIVEL». Ya se usa en el repo.
- **Nuevo:** la pestaña de mejora está en el propio panel (doble chevron
  abajo en el centro). [fuente] Las recetas de tier alto piden «Machine has
  to be upgraded». [fuente]
- La misma captura enseña un bocadillo de tutorial («Tap to start production»)
  y una línea de diálogo del personaje sobre el mundo. [fuente]

### A5. Panel de receta de arma (forja)

- «REINFORCED TWO-HANDED SWORD • III» con el icono en rejilla, estadísticas
  (daño 159, velocidad 1,37, alcance 2), 5 materiales «tengo/necesito» con
  tier en romanos (7/7, 24/4, 12/2…) y el botón **«CRAFT»**. [fuente]
  `img/play-es-forja-craft.jpg`
- Junto a la forja se ven un yunque, un banco de trabajo y una caja metálica
  (almacén). [fuente] Es una estación del Campamento como las del vídeo del
  owner. [inferido]
- Según la pantalla de carga, «Crafting section is in the sidebar menu»: hay
  una sección de crafteo en el **menú lateral**, aparte de las estaciones.
  [fuente] `img/gop-pantalla-carga-new-city.jpg`. Si fabrica a distancia, no
  hace falta caminar hasta cada estación. [suposición]

### A6. Reparar o construir una estructura

- Panel flotante junto al edificio con 4 materiales (20/20, 10/10, 10/10,
  10/10) y el botón **«REPAIR»**. El personaje está dentro de un anillo azul.
  [fuente] `img/play-refugio-reparar.jpg`
- La captura rusa «Построй свой лагерь» enseña una casa con paredes, puertas y
  muebles rodeada de un **anillo dorado** (zona de construcción) y alrededor
  piezas del Campamento: generador rojo, valla «ZOMBIES / WARNING DANGER».
  [fuente] `img/play-ru-campamento-construir.jpg`. No se ve el menú de
  construcción.

### A7. Inventario y personaje

- **Actual (ruso):** rejilla de 5 columnas dividida en **«карман» (bolsillo)**
  arriba y **«рюкзак» (mochila)** abajo; monedas arriba (5 contadores);
  muñeco en el centro con nivel y vida («3 425/3 425»); botón «i» y
  estadísticas arriba; espacios de equipo a la derecha (6, con «Lv.N»);
  botón **«Магазин»** (Tienda) con carrito abajo; botón ⋮⋮⋮ de ordenar;
  botón de camiseta (aspecto); **«✕ ЗАКРЫТЬ»** en vertical arriba a la
  derecha. [fuente] `img/tg-inventario-ru-2026.jpg`
- **Marketing (inglés):** igual con «STORE» y «CLOSE». [fuente]
  `img/play-inventario-personaje.jpg`
- **Cómo reconocerlo:** «✕ CERRAR» en vertical arriba a la derecha y el muñeco
  en el centro. [inferido]
- **Para automatizar:** las reseñas cuentan que la mochila se llena cada 5–10
  minutos y hay que volver al Campamento a vaciarla. [fuente: reseña de Play]
  El almacén del Campamento tiene «Disponer todo» (vídeo del owner).

### A8. Diálogo con un NPC

- Retrato grande a la izquierda, caja de texto abajo con el **nombre en una
  pestaña** («BEATRICE»), el texto y una flecha ▼ para seguir; botón **SKIP**
  arriba a la derecha. [fuente] `img/yt-dialogo-npc-beatrice.jpg` (fotograma
  del tráiler oficial)
- Beatrice da la primera misión. [fuente: reseña rusa de Play, «Беатрис
  (миссия первая)»]
- **Para automatizar:** tocar ▼ o SKIP hasta que se cierre. [inferido]

### A9. Mapa del mundo (selector de localización)

- Mapa ilustrado con ríos y biomas: **nieve al norte, bosque en el centro,
  desierto al sur**. [fuente] `img/play-es-mapa-mundo.jpg`,
  `img/web-mapa-global-arte.jpg`
- **Nodos:** escudos con miniatura de la localización. Lo que se ve en ellos
  [fuente: la imagen; el significado es inferido]:
  - romano **I–IV** arriba a la izquierda = tier de la localización;
  - glifo abajo: **pico** (localización de recursos o «farm»), **calavera**
    (combate o raid), **casa** (Campamento), **mano** (¿interacción o
    búsqueda?), **puerta o rejilla** (¿mazmorra?);
  - **«20» + candado rojo** = bloqueada hasta nivel 20 [inferido];
  - borde **dorado brillante con «!»** = hay una misión ahí [inferido];
  - escudos grandes = las 4 bases: **NEW CITY**, **PHOENIX**, un **árbol
    verde** (Life Tree) y una **torre** (¿Scorpion?) [inferido, por el número de
    facciones].
- Los nodos están unidos por **caminos de puntos**. [fuente] Es probable que
  se viaje tocando un nodo y no caminando. [suposición]
- **Cómo se abre:** «Map» está en el menú lateral [fuente: GamingonPhone]; en
  la base, tocando el minimapa («Toca para salir», dato del owner). [inferido]
- Es la imagen más útil para el atlas de mapas, pero es de marketing: el
  número y la posición de los nodos pueden haber cambiado. [inferido]

### A10. Iconos de interacción en el mundo

- Sobre un montón de chatarra sale un **bocadillo con un pico**, y sobre una
  caja o vehículo, un **bocadillo con una mano**. El personaje está dentro de
  un **anillo azul** a los pies del objeto. [fuente]
  `img/appstore-ru-recolectar-iconos-interaccion.jpg`
- Sobre un cristal se ve un bocadillo con el icono del recurso. [fuente]
  `img/appstore-es-hud-minimapa-botin.jpg`
- Botones que cambian según el objeto: **cruz verde** (curar) y **escudo con
  rayo** (¿escudo de energía?). [fuente] Su significado exacto es [suposición].
- **Para automatizar:** el bocadillo flota en el mundo 3D y se mueve con la
  cámara. Es mejor buscar el botón de mano fijo del HUD, que ya está medido.
  [inferido]

### A11. Talentos y bonificaciones de clase (multiclase)

- Cartas con icono, nombre y dos bonificaciones en %: «Несокрушимый танк»
  (tanque), «Стрелок мастер», «Неуловимый трикстер», «Легендарный маг»,
  «Непобедимый воин», «Берсерк», «Концентрация», «Грубая сила»… Naranjas y
  moradas (rareza). [fuente] `img/tg-talentos-multiclase.jpg`
- Lo añadió la 1.19: «Multiclass system: new talents and combined bonuses
  from two classes». [fuente] App Store, historial. No es una pantalla que se
  vaya a automatizar.

### A12. Tabla de experiencia (no es pantalla del juego)

- Tabla de un jugador con la XP por nivel del 1 al 99 (1–40: 158 860 xp;
  41–80: 21 461 200; 81–99: 288 573 300; total 310 193 360). [fuente]
  `img/tg-tabla-xp-niveles.jpg`. Nivel máximo **99** según esa tabla; en
  otras reseñas hay jugadores de nivel 120–130 [fuente: reseña de Play]. El
  máximo real es un hueco.

### Pantallas que existen pero de las que no hay imagen

| Pantalla | Qué se sabe | Fuente |
| --- | --- | --- |
| **Menú lateral (≡)** | Craft, Map, Classes, Inventory, Diary, Friends, Storage, Store, soporte y buzón | [fuente] GamingonPhone |
| **Diario del superviviente / de facción** | tareas por facción (4 facciones con reputación, p. ej. «25, 20, 20, 20»); desde la 1.34 se pueden saltar con oro | [fuente] App Store 1.34, reseña de Play |
| **Pase de batalla** | Common y Elite; niveles con recompensas | [fuente] App Store, compras |
| **Clanes** | crear o unirse, clasificación, rangos, bonificaciones (1.31) | [fuente] App Store |
| **Tienda** | ofertas con temporizador, monedas, paquetes | [fuente] icono % en el HUD, compras |
| **Muerte / revivir** | revivir con oro, con un anuncio o con un temporizador (en el Laberinto) | [fuente] App Store 1.32, reseñas |
| **Cofre final de la localización** | se abre con llaves; un anuncio duplica la recompensa | [fuente] reseñas de Play |

Ya en el repo (vídeos del owner): ALMACÉN, menú de **Kyoko** (Tienda de la
Arena, Intercambiar, Mejorar, Reparar), MEJORA DE ARMA, FUNDICIÓN, BANCO DE
CARPINTERO, MESA DE COSTURA. Ver `../campamento-video.md`.

---

## (b) Mapas, localizaciones y mazmorras

### Estructura del mundo

- Tres **biomas**: **Forest** (bosque), **North** (nieve) y **South**
  (desierto), más una zona **Neutral**. Cada bioma tiene su versión de los
  mismos enemigos: zombi, mutante con máscara de gas y tanque, **oso mutante**
  y un **cristal** como recurso (verde, azul, rosa). [fuente] web oficial,
  `img/web-biomas-enemigos-bosque-norte-sur.jpg`,
  `img/web-localizaciones-bosque-neutral-norte-sur.jpg`
- **Cuatro facciones** con base propia: **Neutral**, **Phoenix**, **Scorpion**
  y **Life Tree** (Árbol de la Vida). [fuente] nombres de fichero de la web
  oficial (`Faction_Neutral`, `Faction_Phoenix`, `Faction_Scorpion`,
  `Faction_Life_Tree`), `img/web-facciones-arbolvida-neutral-phoenix-scorpion.jpg`
- Emparejamiento probable de facción, bioma y base [inferido, por los colores y
  los decorados]: Neutral = **New City** (andamios, centro del mapa); Phoenix =
  **Norte** (nieve, silo de cohete, uniforme militar azul); Life Tree =
  **Bosque**; Scorpion = **Sur** (desierto, foso).
- **Tiers T1–T4** de localización y de equipo. T3 «hard mode» para
  localizaciones T1 y T2 (1.10); cambios de distribución de las T3 (1.33);
  mejoras de mochila y cinturón T3 y T4 (1.29). [fuente] App Store. T4 de
  localizaciones no estaba publicado cuando lo dijo el estudio; los recursos
  T4 se compran en los **puntos de intercambio de New City**. [fuente:
  respuesta del desarrollador a una reseña de Play en inglés]
- **Tipos de localización** según las reseñas: **farm** (recursos y misiones
  cíclicas, 1.15), **raid**, **campaña**, **arena** y **pacíficas**.
  [fuente: reseñas de Play («Raid, Farm, Exchange, Build Reputation»,
  «фарм локации», «рейд локации», «компания», «локации арены»)] Unas 27
  localizaciones, 4 pacíficas y 1 base [fuente: `../dead-impact-juego.md`].

### Localizaciones con nombre

| Nombre | Qué es | Cómo se llega | Qué hay | Etiqueta |
| --- | --- | --- | --- | --- |
| **New City** | Asentamiento neutral, el hub social; el primer mapa | Desde el mapa del mundo; se entra cruzando un puente de madera | jugadores, NPC, **puntos de intercambio** (recursos T4), herrero | [fuente] GamingonPhone, pantalla de carga, `img/play-new-city-hub.jpg`, respuesta del dev |
| **Campamento / Camp** | Base del jugador | Nodo con casa en el mapa | estaciones, almacén, Kyoko, refugio | [fuente] ya documentado en el repo |
| **Phoenix Base** | Base de la facción Phoenix | Hay que desbloquearla | — | [fuente] GamingonPhone |
| **Scorpion Base** | Base de la facción Scorpion, con farm y raid propios en T3 («scorpion tier 3 farm and raid») | Hay que desbloquearla | — | [fuente] GamingonPhone, reseña de Play |
| **Life Tree Base** | Base de la facción Life Tree | Hay que desbloquearla | — | [fuente] GamingonPhone |
| **Dark Valley** | Localización donde un jugador no podía matar ni minar | — | — | [fuente] pregunta en AppGamer, vista solo en un resultado de búsqueda (la página da 403) |
| **Плавильня (Fundición)** | Localización de combate (un jugador murió allí) | — | — | [fuente] reseña rusa de Play |
| **Пещеры (Cuevas)** | Localización de la campaña (capítulo 6) | misión de capítulo | — | [fuente] reseña rusa de Play |

Paisajes de localización sin nombre [fuente: web oficial,
`img/web-panoramas-localizaciones.jpg`]: campamento nevado con un avión
estrellado, un interior en llamas con jaulas, un depósito de trenes con
zombis verdes, una **granja** con un espantapájaros de calabaza (una
localización de farm, [inferido]) y un bosque nocturno con un cristal azul.

### Mazmorras y modos

| Nombre | Qué es | Entrada | Dentro | Etiqueta |
| --- | --- | --- | --- | --- |
| **Катакомбы / «Убежище» (Catacumbas / Refugio)** | Mazmorra por niveles: «Катакомбы убежище 3, обычный режим» | misión o nodo del mapa | enemigos, un jefe al final, cofre final con llaves; se repite para farmear («Фарм в убежке») | [fuente] reseñas rusas, canal de Telegram; la descripción oficial habla de «underground catacombs» con loot raro |
| **«Глубь» / Depths (Profundidades)** | Mazmorra con **rangos** (la 1.11 subió la XP de los rangos 8 y 9) y **salas** que se abren («комнаты ур. 1 зол. звезды») | — | monstruos y cofres; a veces se genera vacía (bug) | [fuente] App Store 1.11, Telegram post 2, reseña de Play |
| **Astral Labyrinth (Laberinto Astral)** | Modo por temporadas con clasificación (1.15, temporadas desde la 1.24) | — | élite «Astral Shelly» (1.24); botín y fichas astrales (1.10); revivir con anuncio o temporizador da protección temporal (1.32) | [fuente] App Store |
| **Astral Tide (Marea Astral)** | Evento con horario (1.24, horario cambiado en la 1.29) | — | — | [fuente] App Store |
| **PvPvE** | Modo nuevo de la 1.33 | — | — | [fuente] App Store |
| **Arena** | Localizaciones de arena (PvP), con tienda propia de Kyoko | entrada libre a todas tras una actualización | jugadores de nivel 120–130 en las más débiles | [fuente] reseña rusa, vídeo del owner |

- **Estrellas de dificultad:** las mazmorras tienen 1–3 estrellas, y abrir
  las de 2 y 3 pide **reputación de facción**. [fuente: reseña rusa de Play]
- **Grupos:** hasta 3 jugadores; en solitario sale un compañero NPC en las
  raids. [fuente: descripción de Play y reseña rusa]
- **Altar of Desires (Altar de los Deseos)**, 1.15. [fuente] Qué hace, no se
  sabe.

---

## (c) Mecánicas que importan para automatizar

### Energía, llaves y temporizadores

- **No hay energía para entrar en las localizaciones.** [fuente: varias reseñas]
  La energía real son las **llaves**: un cofre pide **10 llaves**, cada llave
  tarda **24 min** y el tope es **60** («хватает на 6 походов», da para 6
  salidas). [fuente: reseñas de Play en inglés y ruso] Probablemente también
  se compran con oro (la reseña que lo dice está cortada). [inferido]
- El **cofre final** de la localización se abre con llaves; un anuncio duplica
  la recompensa (y las reseñas dicen que a veces falla y pierdes el botín).
  [fuente: reseñas]
- La producción en las estaciones lleva temporizador (filete común: 30 s).
  [fuente] `img/gop-panel-smokehouse-ahumadero.jpg`
- Eventos con cuenta atrás en el HUD («6h 2m», «5д 15ч»). [fuente]
- Desde la 1.33 hay **notificaciones push**. [fuente: App Store]

### Botín y durabilidad

- El equipo solo pierde durabilidad **al morir**; se repara en el herrero o
  con Kyoko. [fuente: GamingonPhone y reseñas]
- La mochila se llena rápido; hay mochila y cinturón de pago y mejoras T3 y T4.
  [fuente: reseñas, App Store]
- Los enemigos élite de las localizaciones de farm dejan cadáveres que se
  lootean; en el minimapa se marcan con un ✕. [fuente: reseña rusa]

### Cadenas de crafteo

- Materia prima → material refinado → objeto: los lingotes (Fundición), las
  tablas (Banco de carpintero) y las telas (Mesa de costura) del vídeo del owner
  alimentan las recetas de la forja, que piden materiales de tier I–IV.
  [inferido: `img/play-es-forja-craft.jpg` pide 5 materiales con romanos]
- Materiales citados: brotes, cuero, tubos, papel, cartón, troncos,
  rodamientos y menas. [fuente: GamingonPhone]
- Las recetas de tier alto piden **mejorar la máquina** (pestaña de mejora en
  el mismo panel). [fuente]

### Combate

- **Controles:** joystick flotante a la izquierda; a la derecha, el botón grande
  del arma (ataque), 4 habilidades en arco, esquivar o correr, mano
  (interactuar) y 4 consumibles. [fuente: A2]
- **Auto-ataque:** «геймплей это просто фарм и авто атака» y el personaje
  rodea los recursos solo con su propia búsqueda de camino. [fuente: reseñas
  rusas] [inferido] Mantener pulsado el ataque probablemente apunta solo al
  enemigo más cercano. **Si es así, el combate automático es mucho más fácil
  de lo que asume el plan (A6).** Hay que medirlo.
- **Cómo aparecen los enemigos:**
  - en pantalla: modelos 3D sin barra encima salvo el que está fijado; los
    **aliados** llevan nombre y barra verde, y los **jugadores** nivel en un
    escudo [fuente: `img/play-combate-grupo-zombis.jpg`, `img/play-new-city-hub.jpg`];
  - el objetivo fijado o el jefe salen **arriba en el centro**, con nombre,
    «Ур. N» y barra roja [fuente: `img/tg-hud-combate-jefe-snezhny-volk.jpg`];
  - en el minimapa, como **manchas rojas** [fuente: mismas capturas].
- **Daño de área enemigo:** círculos rojos en el suelo. [fuente]
- **Vida baja:** viñeta roja en toda la pantalla. [inferido]
- **Curarse:** ranuras rápidas con filetes y pociones; un botón de cruz verde
  en algunas capturas. [fuente]
- **Clases:** Rogue, Engineer, Alchemist, Trap Master y Pyromancer (5), que se
  cambian en el juego; multiclase desde la 1.19. [fuente: Play, App Store]
- **PvP:** botón junto al joystick; el plan dice «nunca PvP».

### Riesgos que cuentan las reseñas

- Desconexiones («disconnected from the location», «код 4000») al cambiar de
  localización o al ver un anuncio. Un flujo largo tiene que detectarlas y
  parar. [fuente: reseñas de Play]
- Misiones que no se marcan como hechas y te dejan atascado. [fuente: reseñas]

---

## (d) Huecos: lo que ninguna fuente pública enseña

1. **La lista completa de localizaciones con su nombre**, y el mapa del mundo
   actual en el móvil (solo hay la versión de marketing).
2. **Cualquier mazmorra por dentro:** salas, recorrido, dónde está el jefe y
   cómo se sale. No hay ni un vídeo legible (YouTube con captcha).
3. **El menú lateral (≡)** y el **Diario**, la **Tienda**, el **Pase** y los
   **Clanes**: se conocen de nombre, sin imagen.
4. **La pantalla de muerte y de revivir** y la del **cofre final**, que son
   donde un flujo gasta oro o mira anuncios sin querer.
5. **Si el ataque apunta solo** (auto-ataque). Las reseñas lo insinúan; nadie
   lo enseña.
6. **Los rótulos en español** de casi todo: las capturas son en inglés o en
   ruso. Solo «AHUMADERO», «FUNDICIÓN», «BANCO DE CARPINTERO», «MESA DE
   COSTURA», «Crear», «CERRAR» y los de Kyoko vienen del móvil del owner.
7. **El nivel máximo** (99 según una tabla, 120–130 según reseñas).
8. **Cómo se viaja**: si se toca un nodo del mapa o hay que caminar a una
   salida.

## Fuentes que no dieron nada nuevo

- **RuStore:** su HTML solo trae capturas de otras apps; no sirve.
- **Trashbox:** las mismas capturas que App Store en ruso.
- **TapTap:** una reseña de texto sin datos concretos.
- **droidgamers:** repite la descripción oficial.
- **AppGamer:** 403.
- **Canal oficial de YouTube** (`UC95UWSoZVVRV0Kpq6VPRtpg`): el RSS da 15
  shorts de humor con arte cinemático (lista abajo), no capturas del juego.
- **Telegram:** `t.me/community_dead_impact` es un grupo (3 324 miembros) y no
  tiene vista previa pública; `t.me/s/deadimpactgame` está vacío. El útil es
  `t.me/s/dead_Impact`, un canal de jugador con 5 suscriptores.
- **VK:** `vk.com/deadimpact` y `vk.com/dead_impact` piden iniciar sesión.
- **Búsquedas** en inglés, español y ruso («Dead Impact подземелье», «Dead
  Impact локации», «Dead Impact гайд»): solo devuelven otros juegos.
  Invidious, DuckDuckGo y Bing devuelven captcha o resultados vacíos. Dos
  salidas de herramienta las bloqueó el hook del entorno por posible
  inyección de prompt y no se usaron.
- **Reseñas de Play:** 2 250 reseñas leídas por la API pública de Play (900
  en ruso, 900 en inglés, 450 en español) y filtradas por palabras clave. Son
  la fuente de los nombres de §b que no salen en otro sitio. La herramienta
  está en el scratchpad de la sesión; no está en el repo.

Títulos del RSS oficial (cortos, todos con `#deadimpact`): «Apocalypse got
vibes», «Should've picked Engineer», «Become Part of This World», «True Endgame»
(«finished T3 at launch and has been waiting for T4 ever since»), «Turn into
Kitty» («Kyoko's true ability»), «Inattention» («Stay sharp during loading!»)
y otros 9. [fuente]

---

## Imágenes y su fuente

Todas en `img/`, en JPEG. Se taparon el ID de jugador de la pantalla de carga
de GamingonPhone y no hay datos del owner.

| Fichero | Qué muestra | Fuente |
| --- | --- | --- |
| `play-hud-exploracion-bosque.jpg` | HUD antiguo en el bosque: joystick, habilidades, XP 911/1000 | https://play-lh.googleusercontent.com/aZGEGefzie0Dl1-PLbJ4glAQqjD4eFPUWCFKdcv_5bvDO0qnusKLLic__CUyFM3C1Tzvt8jQiSiVXhrKeUHO |
| `play-combate-grupo-zombis.jpg` | combate en grupo; aliados con nombre y barra | https://play-lh.googleusercontent.com/DsDsiGAfWcKWx2W_BT-kJSEHPLRuS9Url_hCJm9I08baFAzqC4jT4sgF5zMeWp19R4OTVlVDlgmiOvYJOqXfmA |
| `play-combate-jefe-smaher.jpg` | combate contra un jefe grande | https://play-lh.googleusercontent.com/Ud59F8kPKz83PWrFQAaLtM_2ycn7XUtqkzhEyACHOrbqyG7AD60btY6GHO9rwImJRYuwANIayvAWt6A3sqJqa7o |
| `play-inventario-personaje.jpg` | inventario y personaje en inglés | https://play-lh.googleusercontent.com/5O2M4OomJCGFB4DMe9vZ-euw2Xgj-fDgF8ckxu-YtOmzTe1bdo7LZgmm7hQQsRT3HJAa9S2eiU9RDTaiHvkH |
| `play-refugio-reparar.jpg` | panel REPAIR del refugio | https://play-lh.googleusercontent.com/HFydsLr_CWOHqf-kyXFjiIQZ-QdvG_8Tr4lSTQxKeFA6pCyB0vSq8t3wJNG6WW8ma8LUdzLpcr_apLZBCUGkfIU |
| `play-new-city-hub.jpg` | New City con jugadores (nivel + nombre) | https://play-lh.googleusercontent.com/V5FpS_N-arHohYHecS3-ZqRpH62NADXlpnwM73PpuHGgjKNmYPiu4F-3rT0wMzBGHcUB0I-viQfIiAwJm35bTRA |
| `play-es-forja-craft.jpg` | receta de la forja con CRAFT | https://play-lh.googleusercontent.com/sIpbqNGJ7hms8nxs-9ovQwciJEjNnPryZQc48MccuuVGgzN0fEPOSpt4BsBuwSu-QhcgEX1ERfeucvysVcXm (Play, gl=ES) |
| `play-es-mapa-mundo.jpg` | mapa del mundo con nodos | https://play-lh.googleusercontent.com/fJ7XvBdMVP4BG-RcX3KL8kA3nU29ITYp-Q1RwyAtCZdMLaAApGtMmVswzkmC-rdfEaigL1_7S3MFmGqY8CQMVnQ (Play, gl=ES) |
| `play-ru-mapa-mundo.jpg` | el mismo mapa (versión rusa) | https://play-lh.googleusercontent.com/kz0mrVaFg5b7pF0rnTcaKC1YNFNg23U9As1jnRVz3PFBYFmjp8Sw2Stj5yaOuDkkvFctBsyy_oVZSuJtwGzxLA (Play, gl=RU) |
| `play-ru-campamento-construir.jpg` | casa del Campamento en construcción | https://play-lh.googleusercontent.com/w5kxuTXx19BfZnVfpRUB2cgkGeR8xulgaCvc0P9YxNNPK-XEA1xiatDwnMGBwX-uJah5OdEDlK4LP2WjNgnv (Play, gl=RU) |
| `play-ru-inventario-arte.jpg` | inventario (arte de marketing) | https://play-lh.googleusercontent.com/a5OU__Ww1dHDMpnAraKmNGQeZCqZqMO8xVcso2mR1TDTeyIy_Nb94-qfIgchbCqSq_x6jDdQl0JtQGaCTvVu (Play, gl=RU) |
| `appstore-es-hud-minimapa-botin.jpg` | minimapa, iconos de arriba a la derecha, «Fast party play», minado | https://is1-ssl.mzstatic.com/image/thumb/PurpleSource221/v4/66/1a/92/661a92c3-ee4d-b8d1-81e5-ffa9b18b6d2e/DI_ASO_5-25_ES_8_2688x1242.png/1400x0w.jpg |
| `appstore-ru-recolectar-iconos-interaccion.jpg` | bocadillos de pico y mano, anillo azul | https://is1-ssl.mzstatic.com/image/thumb/PurpleSource211/v4/7a/e5/90/7ae59065-9357-b29a-6dab-c60263a3bb3e/LI_Screen_007_2688x1242_RU.png/1400x0w.jpg |
| `web-mapa-global-arte.jpg` | mapa global ilustrado (norte, bosque, sur) | https://static.tildacdn.net/tild6438-3030-4239-b735-643833326230/DI_global_map_1920x1.png |
| `web-localizaciones-bosque-neutral-norte-sur.jpg` | 4 vistas de localización (Forest, Neutral, North, South) | https://static.tildacdn.net/tild6233-3933-4734-b765-646161643934/Locations_prews_Fore.png, …/tild6334-6366-4736-a532-393731656639/Locations_prews_Neut.png, …/tild3531-3363-4330-b164-303066643832/Locations_prews_Nort.png, …/tild6435-6134-4035-b339-326361373035/Locations_prews_Sout.png |
| `web-biomas-enemigos-bosque-norte-sur.jpg` | enemigos y recursos de cada bioma | https://static.tildacdn.net/tild3536-3766-4837-a465-363932616135/Forest_biom_prew_opt.png, …/tild6435-3866-4566-a431-666434386332/North_biom_prew_opti.png, …/tild3165-3464-4264-a439-316561323864/South_biom_prew_opti.png |
| `web-facciones-arbolvida-neutral-phoenix-scorpion.jpg` | las 4 facciones (en ese orden) | https://static.tildacdn.net/tild3730-6438-4332-a631-396665386237/Faction_Life_Tree_pr.png, …/tild3963-3737-4432-a563-636539643330/Faction_Neutral_prew.png, …/tild6564-3334-4935-a330-633638393164/Faction_Phoenix_prew.png, …/tild6637-3836-4631-a466-343339323931/Faction_Scorpion_pre.png |
| `web-minar-cazar-lootear.jpg` | minar, cazar y lootear | https://static.tildacdn.net/tild6565-3437-4238-b363-346463316532/Mining_Hunting_Looti.png |
| `web-panoramas-localizaciones.jpg` | 5 paisajes de localización | https://static.tildacdn.net/tild6230-3665-4638-b738-353731653132/location_pano_001_51.png (y _002 a _005, misma carpeta tild*) |
| `gop-pantalla-carga-new-city.jpg` | pantalla de carga de New City (ID de jugador tapado) | https://i0.wp.com/gamingonphone.com/wp-content/uploads/2025/08/IMG_2478-scaled.jpeg |
| `gop-panel-smokehouse-ahumadero.jpg` | panel SMOKEHOUSE • I | https://i0.wp.com/gamingonphone.com/wp-content/uploads/2025/08/IMG_2479-scaled.jpeg |
| `tg-hud-combate-jefe-snezhny-volk.jpg` | HUD actual en combate contra un jefe | https://t.me/dead_Impact/7 |
| `tg-hud-mazmorras-6-capturas.jpg` | 6 miniaturas de HUD (Profundidades, Refugio, hub…) | https://t.me/dead_Impact/2, /3, /4, /6, /8, /9 (miniaturas de vídeo) |
| `tg-inventario-ru-2026.jpg` | inventario actual en ruso | https://t.me/dead_Impact/10 |
| `tg-pantalla-carga-temporada22.jpg` | pantalla de carga de la temporada 22 | https://t.me/dead_Impact/4 |
| `tg-tabla-xp-niveles.jpg` | XP por nivel 1–99 (tabla de un jugador) | https://t.me/dead_Impact/14 |
| `tg-talentos-multiclase.jpg` | cartas de talento | https://t.me/dead_Impact/15 |
| `yt-dialogo-npc-beatrice.jpg` | diálogo con Beatrice | https://i.ytimg.com/vi/7iFXhl0Nfxk/sd1.jpg (tráiler de deadimpact.com) |
| `yt-combate-grupo-marco-equipo.jpg` | combate con el marco del grupo arriba a la izquierda | https://i.ytimg.com/vi/7iFXhl0Nfxk/sd2.jpg |

Páginas de texto citadas:

- Google Play: https://play.google.com/store/apps/details?id=games.synthez.zombie.survival.multiplayer
  (descripción; las capturas cambian con `gl=`: US, ES y RU dan tres juegos
  distintos de imágenes)
- App Store, historial e IAP: https://apps.apple.com/us/app/dead-impact-online-survival/id6444281832
- Web oficial: https://deadimpact.com (vídeos `6olXAMdUVYo` y `7iFXhl0Nfxk`)
- GamingonPhone: https://gamingonphone.com/guides/dead-impact-survival-online-beginners-guide-and-tips/
- RSS de YouTube: https://www.youtube.com/feeds/videos.xml?channel_id=UC95UWSoZVVRV0Kpq6VPRtpg
- Telegram: https://t.me/s/dead_Impact
- Reseñas de Play: la API pública de reseñas de la ficha (`batchexecute`,
  `UsvDTd`), descargadas el 2026-11-27.
