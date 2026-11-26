# Dead Impact: lo que se sabe del juego sin preguntar al owner

Investigación web del 2026-11-26 para responder a las «Preguntas abiertas» de
`docs/plans/campamento-flows.md`. Cada afirmación lleva una etiqueta:

- **[fuente]**: está en la URL citada.
- **[inferido]**: sale de razonar sobre una fuente, sobre todo sobre las capturas
  oficiales de Google Play, que vi una a una.
- **[suposición]**: no tiene apoyo directo. Hay que confirmarla en el móvil.

Conclusión corta: **la web casi no documenta el juego**. No hay wiki, ni fandom,
ni subreddit, ni guías de edificios en inglés, español o ruso. Lo útil sale de
tres sitios: las fichas de las tiendas con su historial de versiones, las 24
capturas oficiales de Google Play y las normas y la EULA de `deadimpact.com`.
La lista de edificios del Campamento **no está publicada en ninguna parte**.
Esa respuesta solo puede salir del móvil.

## 1. Identidad y versión

| Dato | Valor | Etiqueta |
|---|---|---|
| Paquete | `games.synthez.zombie.survival.multiplayer` | [fuente] [Play](https://play.google.com/store/apps/details?id=games.synthez.zombie.survival.multiplayer) |
| Título en inglés | «Dead Impact: Survival Online» (Play) y «Dead Impact: Online Survival» (App Store) | [fuente] Play, [App Store](https://apps.apple.com/gb/app/id6444281832) |
| Título en español | «Dead Impact: Supervivencia RPG» | [fuente] [Play hl=es](https://play.google.com/store/apps/details?id=games.synthez.zombie.survival.multiplayer&hl=es) |
| Título en ruso | «Dead Impact: Выживание Онлайн» | [fuente] [RuStore](https://www.rustore.ru/catalog/app/games.synthez.zombie.survival.multiplayer) |
| Editor | SYNTHEZ GAMES LTD, Pafos (Chipre). El contacto del desarrollador es `@react-games.studio`. El estudio tiene probablemente origen CIS, porque la ficha rusa está en RuStore y las respuestas a reseñas rusas son nativas. | [fuente] Play («About the developer»), [synthez.games](https://synthez.games/). El origen CIS es [inferido]. |
| Web oficial | https://deadimpact.com (Tilda) con Discord `discord.gg/dead-impact`, Telegram `t.me/community_dead_impact`, YouTube y Facebook | [fuente] HTML de deadimpact.com |
| Versión Android actual | **0.2.300622**, actualizada el 19 y 20 de noviembre de 2026 | [fuente] [Trashbox](https://trashbox.ru/link/dead-impact-android), RuStore («Версия 0.2.300622», 24 nov 2026), Play («Updated on Nov 19, 2026») |
| Versión iOS | 1.34 (21 nov 2026) | [fuente] App Store, historial de versiones |
| Motor | Unity. Pasó a Unity 6 en la 1.26 (mayo de 2026). | [fuente] App Store, notas de la 1.26 |
| Descargas y nota | 1M+ en Play, 4,5★ con unas 30 700 reseñas | [fuente] Play |
| Lanzamiento Android | 26 de marzo de 2024 (ficha de terceros) | [fuente] [chaptercheats](https://www.chaptercheats.com/cheats/android/725039/dead-impact-survival-online-cheat-codes) |

Novedades de la versión actual: mejor emparejamiento PvP, anti-cheat reforzado
en clanes, arreglos de XP de clan y misiones, y la opción de saltar misiones
del «Diario del superviviente» pagando oro [fuente: Play y App Store]. La 1.33
(6 nov 2026) añadió **notificaciones push** y **sincronización de progreso entre
dispositivos por código** [fuente: App Store].

## 2. Edificios y estaciones del Campamento

### Lo que está publicado

- Hay **varios bancos de trabajo** para tareas distintas: coser ropa, crear
  objetos, carpintería «y más». Se pueden **mejorar** para trabajar más rápido.
  [fuente] [GamingonPhone, 1 sep 2025](https://gamingonphone.com/guides/dead-impact-survival-online-beginners-guide-and-tips/).
  La guía no da nombres oficiales y es poco fiable: dice «tres clases» cuando
  hay cinco.
- **Cocina**: «Common / Delicious / Excellent / Healing Steak». Un filete común
  tarda **30 s** y consume **3 de carne cruda**. [fuente] la misma guía. Esto
  prueba que **la fabricación lleva temporizador**.
- **Refugio reparable**: la captura oficial «CONSTRUYE Y MEJORA» muestra un
  panel con 4 materiales (20/20, 10/10, 10/10, 10/10) y un botón «REPAIR» junto
  al refugio. [fuente] capturas de Play.
- **Forja o yunque**: la captura «FABRICA OBJETOS Y ARMAS PODEROSAS» muestra el
  panel «REINFORCED TWO-HANDED SWORD • III» con la receta y un botón «CRAFT».
  [fuente] capturas de Play. El formato «NOMBRE • NIVEL» es el mismo que el
  owner ve en «AHUMADERO • III». [inferido] El «• III» es el **nivel de la
  estación** o de la receta, y cambia al mejorar. Eso confirma que la plantilla
  del título debe recortar solo el nombre, como ya hace `targets.js`.
- **Herrero** en los asentamientos, que restaura la durabilidad. [fuente]
  GamingonPhone.
- **Almacén** («Storage») como botón del HUD. [fuente] GamingonPhone.
- **Llaves de cofre**: un cofre pide 10 llaves y cada llave tarda **24 min** en
  generarse. [fuente] reseña de Play del 14 nov 2026.
- **Altar de los Deseos** (1.15), **Laberinto Astral** (1.24), «misiones
  cíclicas en localizaciones de granja» (1.15). [fuente] App Store, historial.
- Mapa: unas 27 localizaciones, de ellas **4 pacíficas y 1 base**. [fuente]
  reseña rusa en Play del 7 oct 2026 («27 локаций, 4 мирных и 1 база»).

### Lo que NO encontré

- La lista completa de edificios del Campamento, ni en inglés ni en español.
  No aparece «ahumadero», «smokehouse» ni «коптильня» asociados a Dead Impact
  en ninguna fuente.
- Qué consume y qué produce cada estación, salvo la cocina.
- Si la producción **sigue mientras el panel está cerrado o el jugador se va**
  (cola en segundo plano), o si hay que quedarse delante. [suposición] Sigue en
  segundo plano, como en otros juegos del género con colas por estación. Las
  push de la 1.33 lo apoyan, pero no lo prueban.
- Si hay que **recoger** el producto a mano o va solo al almacén.

### Nombres en español

Solo conozco «AHUMADERO» (lo vio el owner) y los rótulos de marketing de Play.
Los rótulos dentro del juego en las capturas están en **inglés** («CRAFT»,
«REPAIR», «STORE», «CLOSE»). El owner ve «Crear» y «✕ CERRAR», así que el
juego **sí** se localiza al español y las plantillas tienen que salir de su
móvil, no de capturas de la web. [inferido]

## 3. Cómo es el Campamento: mundo 3D con joystick, no un menú

Es **la conclusión que más pesa para el plan**, y es mala noticia para la
pregunta abierta 1.

- El juego es un **ARPG 3D en vista cenital con joystick virtual** a la
  izquierda y botones de ataque y habilidad a la derecha. [fuente] Todas las
  capturas de juego de Play muestran el joystick en la esquina inferior
  izquierda. GamingonPhone: «a PvP button right next to the joystick button».
- La base es **una localización del mundo** por la que se camina, no una
  pantalla de gestión. [fuente] la reseña rusa la cuenta como una de las 27
  localizaciones. Las capturas del refugio y de la forja muestran al personaje
  de pie junto a la estación, en el mundo 3D. [inferido] Fiabilidad alta.
- El panel de una estación **se abre por cercanía**, cuando el personaje entra
  en un anillo azul a su lado, o tras tocar un botón de interacción que aparece
  al acercarse. [inferido] En la captura del refugio el personaje está dentro
  de un círculo azul y el panel ya está abierto. El panel de la forja no tiene
  botón de cerrar visible. **No sé** cuál de las dos variantes usa el juego hoy.
  El panel del ahumadero que ve el owner sí tiene «✕ CERRAR».
- **Indicadores de «listo» sobre los edificios**: no encontré ninguna prueba,
  ni a favor ni en contra. [suposición] Si existen, serán iconos flotantes en
  el mundo 3D: se mueven con la cámara y cambian de escala, así que una
  plantilla fija los encuentra peor que un botón del HUD.

### Qué significa para la automatización [inferido]

1. Ir de un edificio al siguiente **no es un tap**: hay que mover al personaje.
   Con AutoJS6 eso es un **gesto mantenido sobre el joystick**
   (`gesture(ms, [x0,y0], [x1,y1])` desde el centro del joystick en la
   dirección deseada durante N ms). La acción `swipe` del plan **deja de ser
   opcional**, y además necesita una duración larga, no un deslizamiento corto.
2. Moverse a ciegas por tiempo acumula error: latencia, colisiones, la cámara.
   Hay dos salidas baratas:
   - **Anclar cada tramo a una referencia visual**: andar hasta que aparezca el
     panel del edificio (el reconocedor del nodo es su título) y reintentar con
     otro empujón si no aparece. Encaja con el `next` ordenado y el `timeoutMs`
     del plan.
   - **Volver a un punto fijo antes de cada tramo**, por ejemplo saliendo y
     entrando en la localización para reaparecer en el spawn, y repetir siempre
     la misma ruta desde ahí. [suposición] Hay que comprobar si el spawn de la
     base es fijo.
3. Si el panel se abre por cercanía, **el reconocedor «estoy en el edificio X»
   es gratis**: es el título del panel, que ya es la técnica de
   `craft-and-close-smoker`.
4. La alternativa que evita caminar: **atajos de HUD**. Si el botón «Craft» del
   HUD abre una lista global de recetas, o «Storage» un almacén remoto, una
   parte de la ronda puede hacerse sin moverse. [suposición] Las capturas no
   muestran si «Craft» del HUD fabrica en las estaciones o solo a mano.

## 4. Otros bucles repetitivos, por valor y dificultad

Valor: cuánto tiempo de taps quita. Dificultad: con plantillas y taps en
AutoJS6. Todo **[inferido]** salvo donde lo indico.

| # | Bucle | Valor | Dificultad | Notas |
|---|---|---|---|---|
| 1 | **Cerrar paneles tras una acción** (bolsa de loot, «Crear»+cerrar). Ya existe. | Alto | Baja | Reactivo, en HUD fijo. Ampliarlo a cada estación por su título. |
| 2 | **Abrir cofres** cuando hay 10 llaves | Medio | Baja | Botón de menú fijo. Llaves cada 24 min [fuente: reseña de Play]. |
| 3 | **Tareas diarias de facción y Diario del superviviente**: reclamar recompensas | Medio | Baja-media | En menús («triple bar → faction tab») [fuente: GamingonPhone]. Reclamar se puede automatizar; cumplir la tarea, no. |
| 4 | **Pase de batalla**: reclamar niveles | Bajo-medio | Baja | Menú fijo [fuente: Play]. |
| 5 | **Correo** y recompensas de clan | Bajo | Baja | Buzón en el HUD [fuente: GamingonPhone]. Recompensa de unirse a clan en la 1.33 [fuente]. |
| 6 | **Limpiar inventario** (tirar basura) | Medio | Media | Se llena rápido [fuente: GamingonPhone y reseña de Play]. Los iconos llevan nivel en números romanos y contador: las plantillas por objeto son frágiles. |
| 7 | **Ronda del Campamento** (este plan) | Alto | **Alta** | Exige caminar con el joystick (sección 3). Conviene empezar con una o dos estaciones cercanas al spawn. |
| 8 | **Farmear localizaciones** (combate, loot) | Alto | Muy alta | Combate en tiempo real con PvP en zonas compartidas. Es lo que las normas persiguen (sección 5). **No recomendado.** |

## 5. Normas, anti-cheat y baneos

- La **EULA** (vigente desde el 7 abr 2025), §6.2.4, prohíbe «cheats, exploits,
  **automation software, bots**, hacks, mods or any unauthorized third-party
  software designed to modify or interfere with the Game». La sanción va de la
  revocación de la licencia al bloqueo permanente de la cuenta, sin reembolso
  (§6.1, §6.3, §9.5, §13.2). [fuente]
  [deadimpact.com/di_license](https://deadimpact.com/di_license)
- Las **Normas del juego** (vigentes desde el 10 oct 2025), §1.1, prohíben
  sacar ventaja con software de terceros y «any type of suspicious activity
  connected with the innumerate raising of Game activity per a short period of
  time». El ban puede ser temporal o permanente, sin plazos fijados y a
  discreción de la empresa (§3.1, §3.4, §3.5). [fuente]
  [deadimpact.com/di_rules](https://deadimpact.com/di_rules)
- **Anti-cheat activo**: la 1.34 «Strengthened anti-cheat measures in clans»;
  la 1.10 añadió el sistema de reportes de jugadores. [fuente] historial del
  App Store. Una reseña de iOS se queja de tramposos que venden cheats en el
  Discord. [fuente] App Store.
- **No encontré** ningún caso público de baneo por auto-clicker en este juego,
  ni ninguna mención a AutoJS, macros o emuladores.

Riesgo [inferido]: el texto de la EULA **cubre** lo que hace este repo
(«automation software»). En la práctica, un cliente Unity sin root no ve el
servicio de accesibilidad de AutoJS6, así que el riesgo realista viene de
patrones del lado del servidor: actividad sostenida sin pausas, ritmo
inhumanamente regular y volumen anómalo en poco tiempo (la frase de §1.1).
Mitigaciones baratas: jitter en tiempos y coordenadas, límites de
`maxRuntimeMs` y `maxSteps` (ya están en el plan), sin bucles de farmeo
nocturnos y sin automatizar PvP. Esto reduce el riesgo pero no lo elimina. La
decisión es del owner.

## 6. Respuestas a las «Preguntas abiertas» del plan

1. **¿Pantalla fija o desplazamiento?** Ninguna de las dos: es un **mundo 3D
   por el que se camina con joystick** [inferido, fiabilidad alta]. Hace falta
   una acción de **mantener pulsado y arrastrar el joystick N ms**, no un
   `swipe` corto. Queda por confirmar si la cámara sigue al personaje (casi
   seguro) y si el spawn en la base es fijo.
2. **Lista de edificios y qué es «disponible»**: **no publicado**. Se sabe que
   hay cocina o ahumadero (con temporizador), forja, costura, carpintería y el
   refugio reparable, y que las estaciones se mejoran. No hay pruebas de
   iconos de «listo» sobre los edificios.
3. **Qué botón usar y cómo cerrar**: el patrón es un panel con el título
   «NOMBRE • NIVEL», la receta con materiales «tengo/necesito» y un botón
   ancho de acción («Crear», «Reparar»). [fuente: capturas] Cerrar: «✕ CERRAR»
   arriba a la derecha (dato del owner), o quizá alejarse si el panel es por
   cercanía [suposición].
4. **Capturas**: sigue siendo imprescindible. Ver la lista de abajo.

## Capturas que tiene que hacer el owner (sin anotar, a 2316x1080)

1. El Campamento **al entrar**, sin tocar nada: para ver el spawn, la cámara y
   si hay iconos sobre los edificios.
2. El mismo Campamento **tras mover el joystick** un par de segundos: para
   saber si la cámara sigue al personaje.
3. **Cada estación** con el personaje al lado: cómo se abre el panel (solo, o
   con un botón de interacción, y cuál) y su título.
4. Cada panel en tres estados: **con algo que crear** (materiales en verde),
   **sin materiales** y **con producción en curso o terminada** (temporizador,
   botón «Recoger» si existe).
5. Si hay temporizador: la pantalla **cuando termina** (icono sobre el edificio,
   notificación o nada).
6. El **HUD completo** de la base, incluidos los botones Craft, Storage y Map,
   y qué abre cada uno, para valorar atajos sin caminar.
7. El menú de **tareas diarias, cofres y llaves, pase de batalla y correo**,
   para los bucles 2 a 5 de la sección 4.

## Fuentes consultadas sin resultado

- YouTube: canal oficial `@Dead-Impact` y guías de MR J («Beginner's Survival
  Guide») y SNIPER in GAME («Гайд для новичков»). Saqué los títulos con
  oEmbed, pero las páginas y los subtítulos devuelven captcha desde este
  entorno.
- Discord y Telegram oficiales: no tienen contenido público legible.
- Uptodown (410), AppGamer (403), MiniReview (vacío) y TapTap (sin reseñas).
- Búsquedas en ruso («коптильня», «верстак», «лагерь») y en español
  («campamento», «ahumadero»): nada sobre este juego. Un resultado de búsqueda
  lo bloqueó un hook por posible inyección de prompt y no se usó.
