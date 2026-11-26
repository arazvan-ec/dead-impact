# Puesta en marcha en el móvil

Todo lo que hay en este repo se prueba en Node con globals falsos. El móvil es
el único sitio donde el código toca AutoJS6 de verdad, así que este documento
va en orden y **no** se salta pasos: cada uno deja algo comprobado antes de
que el siguiente pueda fallar por dos motivos a la vez.

Regla que atraviesa toda la guía: **el primer arranque siempre es en
`dryRun`**. En `dryRun` el bucle calcula el tap y lo escribe en el log pero no
lo ejecuta. Un target mal configurado en `dryRun` es una línea de log rara; en
modo real es un dedo fantasma pulsando cosas dentro del juego.

## 1. Instalar AutoJS6

1. Instala AutoJS6 (el APK de [project.autojs6.com](http://project.autojs6.com);
   la app no está en Play Store).
2. Ábrela una vez para que cree su carpeta de scripts.

## 2. Conceder el servicio de accesibilidad

`ensureReady()` llama a `auto.waitFor()`, que **bloquea** hasta que el servicio
está activo (AutoJS6 abre los ajustes por su cuenta la primera vez).

1. Ajustes del sistema → Accesibilidad → AutoJS6 → activar.
2. Si el fabricante mata servicios en segundo plano (Xiaomi, Huawei, Oppo,
   Samsung agresivo…), quita a AutoJS6 de la optimización de batería o el
   servicio se caerá a mitad de sesión y el script se quedará esperando.

Comprobación: al lanzar el script no se queda colgado en el primer paso.

## 3. Conceder el permiso de captura de pantalla

`ensureReady()` pide el permiso con `images.requestScreenCapture()`.

1. Al primer arranque sale el diálogo del sistema. Marca **«No volver a
   mostrar»** / «Permitir siempre» si tu Android lo ofrece.
2. Si lo deniegas, el script avisa por toast («Sin permiso de captura de
   pantalla: no puedo automatizar») y **termina sin reintentar**. Es
   deliberado: reintentar solo repite el diálogo y el parpadeo de pantalla
   negra que advierte la doc de AutoJS6. Vuelve a lanzarlo y concédelo.

Comprobación: el log del arranque incluye la resolución resuelta, del estilo
`env: listo — resolución del dispositivo 1080x2400`.

## 4. Conceder el permiso de superposición (la burbuja)

La interfaz del script **es** una burbuja flotante sobre el juego, así que
Android tiene que dejarla dibujar encima de otras apps.

1. Ajustes del sistema → Aplicaciones → AutoJS6 → **Mostrar sobre otras
   aplicaciones** → permitir. El script también abre esa pantalla por ti la
   primera vez que se lo encuentra denegado.
2. Sin el permiso, el script avisa por toast («Sin permiso de superposición: no
   puedo mostrar la burbuja») y **termina sin reintentar**, igual que con la
   captura: encadenar comprobaciones solo repite el diálogo sin que hayas tenido
   ocasión de conceder nada.

Comprobación: al lanzar el script aparece la burbuja con sus seis controles
—● grabar, ▶ arrancar, ■ parar, 🛡 dryRun, ☰ panel y ✕ salir— y se puede
apartar arrastrando su línea de estado (la franja de texto encima de los
botones): los botones consumen su propio toque, así que ahí es donde hay que
agarrarla.

## 5. Copiar el proyecto al móvil

Copia la carpeta del repo (con `project.json` en la raíz) al almacenamiento del
móvil, dentro de la carpeta de scripts de AutoJS6.

- `project.json` declara `main: "main.js"`: AutoJS6 arranca por ahí.
- Las plantillas viajan en `assets/templates/` con la convención
  `<id>@<WxH>.png` ([detalle aquí](../assets/templates/README.md)).
- `test/` puede viajar también: en el móvil no se ejecuta y es inocuo. No hay
  campo de exclusión de directorios en `project.json` porque la doc de AutoJS6
  no lo documenta.

Vías cómodas para copiar: cable USB, la extensión de VS Code para AutoJS6
([vscext-project.autojs6.com](http://vscext-project.autojs6.com)), o `adb push`.

Comprobación: AutoJS6 lista el proyecto y lo abre sin error de sintaxis.

### Arráncalo como proyecto, no como script suelto

Esto no es un detalle de comodidad: **es la diferencia entre que arranque y que
no**. AutoJS6 ejecuta un `.js` suelto copiándolo a
`cache/tmp-scripts/tmp-<n>.js`, y desde ahí `require('./src/config/settings')`
apunta al directorio temporal, donde no hay ningún `src/`. El error es

```
Can't resolve relative module ID "./src/config/settings"
when require() is used outside of a module
```

y lo delata la **ruta del stack**: si nombra `cache/tmp-scripts/`, no es un bug
del código, es que no se arrancó como proyecto. Abrir `main.js` en el editor y
darle a ▶ es justo eso.

Dos cosas tienen que cumplirse para que AutoJS6 lo trate como proyecto:

1. **`project.json` en la raíz de la carpeta que abres.** El ZIP de GitHub
   descomprime a `dead-impact-main/`, y si se descomprime dentro de otra carpeta
   queda `dead-impact-main/dead-impact-main/` — la de fuera no tiene
   `project.json` y AutoJS6 la ve como una carpeta normal. La buena es la de
   dentro.
2. **Dentro de la carpeta de scripts de AutoJS6**, no en `Download/`. La ruta
   exacta la dice la app; no la adivines.

No hace falta «Nuevo proyecto»: esa pantalla **sobrescribe** el `project.json`
que el repo ya trae. Si una carpeta con su `project.json` no aparece como
proyecto, el problema es la ubicación o el anidamiento, no que falte crearlo.

## 6. Primer arranque en `dryRun`

`dryRun: true` es el default de `src/config/settings.js`. Antes de tocar nada,
**confirma que sigue en `true`**.

El script **no arranca el bucle solo**: pinta la burbuja y espera. Quien lo
arranca es ▶, y ■ lo para en cualquier momento. Es la segunda salvaguarda del
arranque, junto al `dryRun`: lanzar el script nunca pulsa nada por su cuenta.

1. Abre el juego y ponte en la pantalla donde vive el elemento a automatizar
   (para `close-loot-bag`: con la bolsa de loot abierta).
2. Lanza el script y pulsa **▶** en la burbuja.
3. Mira el log. Lo que buscas:
   - `env: listo — resolución del dispositivo <W>x<H>` — coincide con la
     resolución nativa del móvil.
   - `screen: plantilla cargada assets/templates/<id>@<WxH>.png` — una sola
     vez, no una por frame. Si aparece «plantilla ausente», la ruta del target
     no corresponde a ningún fichero copiado.
   - Líneas de frame con la `similarity` del match.
   - La línea del tap que **habría** ejecutado, con su punto y su duración.

Comprobación: el punto que sale en el log cae donde está el elemento en
pantalla. Si cae desplazado, el problema es de escalado o de plantilla, no de
tap — revisa el paso 10 antes de seguir.

## 7. Grabar una automatización sin salir del juego

Esto es lo que evita tener que volver al ordenador para dar de alta cada
elemento que hay que pulsar. La grabación **nunca pulsa nada**: mientras está
abierta, el selector se come todos los toques y el juego no recibe ninguno.

**Antes de entrar al juego, mira el log del arranque.** Grabar captura la
pantalla, y la captura depende de un permiso que Android **solo concede con
AutoJS6 en primer plano**: saca su diálogo desde una Activity, y desde el juego
no hay a quien sacárselo — la petición muere por timeout a los 5 s. Así que la
proyección tiene que estar viva *antes* de salir de AutoJS6:

- `env: captura de prueba OK` → adelante.
- `env: la captura de prueba falla aquí (…)` → la proyección que te concedieron
  ya no sirve. Para **todos** los scripts, relanza uno solo y concede la captura
  otra vez. Con dos instancias a la vez es peor: se pelean por la misma
  proyección y la que pierde se cierra sola.

Si grabas igualmente con la proyección muerta, no se rompe nada —la grabación se
cancela sola y la burbuja vuelve—, pero no habrá plantilla.

Si la burbuja tapa lo que quieres recuadrar, apártala antes de empezar
arrastrando su línea de estado (la franja de texto encima de los botones) a
otro punto de la pantalla. La burbuja nace siempre en el mismo sitio, y lo que
le quede debajo no hay forma de recuadrarlo sin apartarla antes.

1. Pulsa **●** en la burbuja. La pantalla pasa a ser un selector y un aviso
   confirma que la grabación se abrió y qué toca hacer a continuación.
2. **Arrastra un recuadro** sobre el elemento que quieres detectar. Mientras
   arrastras, un marco translúcido sigue el rectángulo sobre la pantalla: es
   la única forma de ver qué estás recuadrando antes de soltar, así que
   ajústalo mirándolo. Un toque suelto no vale: por debajo de 24 px de lado se
   avisa y se vuelve a empezar —un toque no es un arrastre—. Lo que recuadres
   es la plantilla, así que ajústalo al elemento y deja fuera el fondo que
   cambia.
3. Al soltar, la burbuja, el selector y el marco se ocultan y se captura la
   pantalla. Es deliberado y en ese orden: si algo del overlay siguiera
   visible saldría dentro del PNG, y eso no se descubre hasta que el match
   empieza a fallar.
4. La interfaz vuelve y otro aviso confirma que el recuadro quedó tomado y que
   toca elegir el punto de pulsación. **Toca dónde hay que pulsar.** Si tocas
   *dentro* del recuadro, se graba «pulsar el propio disparador» y el tap
   seguirá al elemento allá donde aparezca. Si tocas fuera, se graba ese punto
   fijo. Desde este momento y hasta que termine el self-test (pasos 5-7), un
   cuadrado marca sobre la pantalla el punto elegido —o el recuadro, si
   elegiste pulsar el propio disparador—, para que puedas comprobar que quedó
   donde creías antes de seguir.

   Tras marcar un punto, el grabador pregunta si quieres marcar otro. Si
   respondes que no, termina la secuencia de pulsaciones (una grabación con un
   único punto es una automatización normal, no una secuencia). Si respondes
   que sí, el grabador vuelve a solicitar un punto, pero esta vez **fuera** del
   recuadro — solo el primer punto puede ser el disparador; los siguientes se
   pulsan a ciegas sobre la pantalla sin referencia al elemento detectado. El
   grabador puede aceptar hasta ocho puntos; al llegar a ese límite, te avisa y
   pasa a la verificación sin preguntar más (paso 5). En cada punto marcado, un
   cuadrado señala su posición sobre la pantalla.
5. Responde a **«¿el disparador desaparece al pulsarlo?»**. Un sí graba el
   verify `target-gone` (el propio elemento desapareciendo es la confirmación);
   un no, `none`.
6. Escribe el **nombre**. De ahí sale el id. Un nombre que ya use una
   automatización del repositorio se rechaza —esas se editan en git, no desde el
   móvil— y uno que ya tengas grabado pregunta si lo sustituyes.
7. El script hace un **self-test**: busca la plantilla recién recortada sobre la
   captura de la que salió. Si no se reconoce a sí misma, avisa con la medida y
   vuelve al paso 2 **sin haber escrito nada**. Solo cuando pasa se guardan el
   PNG y la entrada.

Comprobación: aparece el toast «Grabada «<nombre>»» y en el log la línea
`overlay: grabada '<id>' en modo detect`.

## 8. El panel: los dos conmutadores de cada automatización

**☰** abre la lista de automatizaciones —las del repositorio y las grabadas, en
la misma lista— con **dos filas por automatización**:

| Fila | Qué enciende |
| --- | --- |
| Detectar `<nombre>` | El detector: la busca en pantalla y registra lo que ve. |
| `Pulsar automáticamente` | La acción: además, pulsa. |

Los dos conmutadores son un solo estado de tres valores (`off` → `detect` →
`act`) y no se pueden contradecir: apagar el detector apaga la acción, y
encender la acción enciende el detector. Una automatización recién grabada nace
en **`detect`**, siempre — observarla antes de dejarla pulsar es el paso que
hace que un recuadro mal hecho salga barato.

El orden para dar por buena una grabación es este:

1. Con ▶ corriendo y la automatización en `detect`, mira el log: tiene que salir
   su `similarity` cuando el elemento está en pantalla y la línea del tap que
   **habría** dado, con su punto.
2. Si el punto es correcto, enciende la fila 2 desde el panel. El cambio llega
   al bucle **en marcha**: no hace falta parar y volver a arrancar.
3. El tap solo llega a ejecutarse si además el `dryRun` global está apagado
   (🛡). Son dos llaves distintas y las dos tienen que estar abiertas: la burbuja
   se pone **roja** exactamente cuando lo están y hay taps reales posibles.

## 9. Sincronizar `data/targets.json` al repositorio

Lo que grabas vive en el móvil, en `data/targets.json`, y los PNG en
`assets/templates/`. El repo trackea ese fichero (empieza en `{}`) y el sync es
**manual y por git**, a propósito: así cada grabación pasa por un diff que se
puede leer antes de quedarse.

1. Copia del móvil al repo `data/targets.json` y los PNG nuevos de
   `assets/templates/`.
2. `bash run-tests.sh`. La suite valida la **fusión** de las dos capas, así que
   una grabación que no arrancaría en el móvil se ve aquí antes de commitear.
3. Commitea las dos cosas juntas: una entrada sin su PNG no detecta nada.
4. Opcional: promover la automatización a la capa del repositorio
   (`src/config/targets.js` + `src/tasks/`) siguiendo `docs/flywheel-legacy/add-tap-task.md`.
   Solo merece la pena para las que quieras versionar y calibrar en serio; una
   grabación se queda perfectamente en la capa device.

El fichero se escribe **entero y por sustitución atómica** (temporal + move), así
que nunca te vas a encontrar un JSON a medias aunque el móvil se apague
grabando. Y una entrada grabada **no puede** traer `fallback`: el tap a ciegas
por coordenadas solo se habilita desde el repositorio, después de calibrarlo.

## 10. Fijar el `threshold` leyendo el log de `similarity`

`screen.match()` **no** aplica el umbral del target: le pide al motor un suelo
interno bajo (0.5) y devuelve siempre el mejor candidato con su similitud. Eso
es lo que permite ajustar el umbral con datos en vez de a ojo — un umbral alto
dentro del adaptador escondería justo los frames que hay que mirar.

1. Con el elemento **visible** en pantalla, anota la `similarity` de varios
   frames. Es tu suelo de acierto real (por ejemplo, oscila en 0.93–0.97).
2. Con el elemento **ausente**, anota la `similarity` de los mejores falsos
   candidatos. Es tu techo de ruido (por ejemplo, 0.60–0.72).
3. Fija `threshold` del target entre ambos, más cerca del ruido que del
   acierto: en el ejemplo, 0.85. Con margen suficiente para que un frame con
   animación o un cambio de iluminación no lo cruce por abajo.
4. Si no hay hueco entre los dos rangos, el problema es la plantilla: recórtala
   más ajustada al elemento y sin fondo que cambie
   ([cómo recortarla](../assets/templates/README.md)).
5. Si ninguna similitud aparece nunca en el log, el mejor candidato está por
   debajo del suelo interno de 0.5: la plantilla es de otra resolución o está
   reescalada. Recórtala de nuevo desde una captura nativa.

## 11. Primer tap real, **fuera del juego**

Solo cuando el `dryRun` da puntos correctos y el threshold está fijado:

1. Pon `dryRun: false`.
2. **Primero fuera del juego.** Prepara una pantalla inocua donde un tap no
   destruya nada (la propia app de AutoJS6, una nota en blanco, la calculadora)
   y una plantilla/target de prueba que apunte a un botón inofensivo.
3. Comprueba que el tap ocurre donde dice el log, con la duración del log.
4. Solo después, vuelve al juego con el target de verdad, con `maxTaps` bajo
   (5–10) para la primera pasada.

Los stops (`maxRuntimeMs`, `maxTaps`, `maxConsecutiveMisses`) son la red de
seguridad: no los subas hasta que una pasada corta haya salido limpia.

## 12. Cuando algo va mal

| Síntoma | Causa habitual |
| --- | --- |
| El script se queda colgado nada más arrancar | Accesibilidad sin conceder: `auto.waitFor()` está esperando. |
| No aparece la burbuja y sale un toast de superposición | Falta el permiso de «mostrar sobre otras aplicaciones» (paso 4). |
| La burbuja está, pero no pasa nada | El bucle no arranca solo: pulsa ▶. |
| La burbuja aparece y desaparece sola | No la cierra este script salvo con ✕ o un error del bucle, y los dos dejan línea. Mira la **posición** de `overlay: vivo`: si cae fuera de la pantalla, está fuera de cuadro, no cerrada — §12.1. |
| «'<id>' en cuarentena: …» | Esa entrada no pasa la validación y se queda fuera del run; las demás arrancan igual. Mira el motivo en el toast. |
| Toast «Sin permiso de captura» y fin | Permiso denegado; relanza y concédelo (no reintenta a propósito). |
| «plantilla ausente: …» | El PNG no está en el móvil o la ruta del target no coincide. |
| «Start activity to request screen capture timeout (5000ms)» | La proyección de captura se ha perdido y Android no la vuelve a conceder con AutoJS6 en segundo plano. Vuelve a AutoJS6, para el script, relánzalo y concede la captura antes de salir (paso 7). |
| Dos líneas «Ejecutando» seguidas en el log | Hay dos instancias del script peleándose por la proyección de captura; una se cierra sola con «permiso de captura denegado». Para todas y lanza una. |
| `Can't resolve relative module ID "./src/…"` | Se está ejecutando como script suelto desde `cache/tmp-scripts/`, no como proyecto (paso 5). |
| «redeclaración de variable ("const X" existe)» | Dos ficheros declaran `X` en el nivel superior. En AutoJS6 los módulos comparten ámbito; lo vigila `test/rhino-compat.test.js`. |
| Nunca aparece `similarity` en el log | El mejor candidato queda por debajo del suelo 0.5: plantilla reescalada o de otra resolución. |
| Tap desplazado respecto al elemento | Coordenadas de `fallback`/`region` escritas en otra `baseResolution`, o plantilla de otra resolución. |
| El fallback nunca verifica («no-baseline») | Aún no hay muestras de ruido suficientes; deja correr más frames antes de juzgarlo. |
| Todo verifica siempre 0 de diff | Ver la nota de Rhino más abajo: el buffer de `getPixels` no es un `int[]` real. |

### 12.1. La burbuja aparece y desaparece

Este script no cierra la burbuja por su cuenta: solo la cierran ✕ y un error del
bucle, y los dos dejan línea en el log. Si desaparece sin decir nada, hay **tres**
averías distintas que desde la pantalla se ven exactamente igual, y el log las
separa las tres:

- **No se ha ido: está fuera de cuadro.** La ventana existe y el script corre;
  simplemente está en una posición que no cae dentro de la pantalla. Lo dice la
  posición de la línea de vida, y es el caso que se vio el 2026-09-17
  (`burbuja en 0,25200` con la pantalla en 2316x1080, por leer `device.density`
  como factor de escala cuando venía en dpi).
- **Se va la ventana y el script sigue.** El ROM esconde las ventanas flotantes
  mientras el juego está en primer plano (Game Turbo / modo juego de
  Xiaomi-Redmi, «modo inmersivo», y en Android 12+ cualquier app puede pedir que
  se oculten los overlays mientras ella manda).
- **Se va el proceso.** El ROM mata AutoJS6 —memoria, ahorro de batería,
  autoarranque— y con él se va la burbuja.

Para saber cuál es, **lee el log, no la pantalla**. Mientras la burbuja existe el
latido deja una línea al primer segundo y luego una cada 30 s:

```
overlay: vivo 1s · burbuja en 24,360
overlay: vivo 30s · burbuja en 24,360
```

La primera hace doble trabajo: dice que el script llegó a latir y confirma que el
móvil está corriendo esta versión del fichero. Si **no sale ninguna**, no sigas
por aquí — o no se ha copiado el código nuevo, o el script murió antes del primer
latido, y lo que hay que buscar en el log es la línea «terminó en N segundos» de
AutoJS6.

1. Lanza el script y comprueba que sale `overlay: vivo 1s`.
2. **Mira la posición de esa línea antes que nada.** Tiene que caer dentro de la
   resolución que declara `env: listo` unas líneas más arriba. Si no cae, se
   acabó el diagnóstico: la burbuja no se ha ido a ningún sitio, está fuera de
   cuadro, y eso sí es cosa del código.
3. Si cae dentro, abre el juego, deja pasar un par de minutos y vuelve a AutoJS6.
4. Mira la hora de la **última** línea `overlay: vivo`:
   - **Hay líneas posteriores al momento en que la burbuja desapareció** → el
     script está vivo; lo que se ha ido es la ventana. Se arregla en los ajustes
     del móvil: en Game Turbo / Modo juego, permitir las ventanas flotantes (y
     desactivar el bloqueo de notificaciones y flotantes); comprobar que el
     permiso de superposición sigue concedido (paso 4). Si el juego pide ocultar
     los overlays, no hay nada que este script pueda hacer.
   - **Se cortan antes** → el script ha muerto, y la hora de la última línea dice
     cuándo. Si se corta justo al abrir el juego, sospecha del ROM; si se corta
     sin haber abierto nada, el script se está terminando solo y eso sí es cosa
     del código. Para el primer caso, ahí
     hay que quitarle a AutoJS6 las restricciones de batería, dejarlo en
     autoarranque, fijarlo en recientes y activar su servicio en primer plano.
   - **Aparece `overlay: no se pudo repintar (…)` y, al salir del juego,
     `overlay: la ventana vuelve a responder (N repintados perdidos)`** → es el
     primer caso con la prueba escrita y con las dos horas: cuándo te la taparon
     y cuándo te la devolvieron.

El primer caso se arregla en el código; los otros dos, **solo en los ajustes del
móvil**. Por eso el paso 2 va antes: es el único que puede devolver el problema a
este repositorio, y confundirlo con los otros dos manda a buscar la avería al
sitio equivocado — que es exactamente lo que pasó el 2026-09-17.

Mientras la ventana esté tapada, lo que **sigue funcionando es el bucle**: capturar
la pantalla y pulsar no pasan por `floaty`. Lo que se pierde es la interfaz —▶, ■,
●, el panel— mientras el juego está delante. De ahí el orden que hay que seguir
con un ROM así: **pulsa ▶ antes de entrar al juego**, y cuenta con que para parar
tendrás que salir de él (o detener el script desde la notificación de AutoJS6).
Grabar sin salir del juego (paso 7) sí deja de ser posible: el picker es otra
ventana flotante y se la lleva lo mismo.

## 13. La sonda de accesibilidad (`tools/sonda-accesibilidad.js`)

Un script suelto que contesta la pregunta que decide el diseño de todo lo demás:
**¿el juego expone su interfaz al servicio de accesibilidad, o es un lienzo
opaco?** Si la expusiera, detectar y pulsar se haría leyendo la ventana —por el
texto «AHUMADERO», por el botón «Crear»— y sobrarían las plantillas, el
`threshold` y la captura de pantalla entera, que es la pieza que más guerra ha
dado en este repositorio.

No se lanza como proyecto: en AutoJS6, abre `tools/sonda-accesibilidad.js` y
dale a ▶. Tienes 8 segundos para volver al juego y dejar abierta la ventana que
quieras medir. No toca nada: solo lee y escribe en el log.

Los tres veredictos posibles:

| Lo que dice | Qué significa |
| --- | --- |
| `veredicto = HAY INTERFAZ LEGIBLE` | Hay nodos con texto. El diseño cambia: se detecta y se pulsa por texto, sin captura. |
| `veredicto = SOLO IMAGEN` (con árbol, sin texto) | Un lienzo, normalmente `SurfaceView`. Es lo esperado en un juego Unity. |
| `veredicto = SOLO IMAGEN` (sin árbol) | Ni eso. Mismo resultado práctico. |

Con cualquiera de los dos «SOLO IMAGEN» queda **medido**, y no hay que volver a
correrla: la detección de este repositorio va por imagen porque es el único
camino, no por preferencia.

### Medido el 2026-09-20: SOLO IMAGEN

Con el ahumadero abierto, en `games.synthez.zombie.survival.multiplayer`
(`com.unity3d.player.UnityPlayerActivity`): **7 nodos, ninguno con texto, cero
clickables**. Tres clases —`FrameLayout`, `LinearLayout` y un `SurfaceView`—, y
lo único con contenido es la descripción `«Game view»` de esa superficie, que es
un rótulo fijo del reproductor de Unity y no interfaz del juego.

Queda cerrado: la interfaz del ahumadero no existe para el servicio de
accesibilidad. No hay texto que leer, no hay botón que pulsar por su etiqueta, y
**abrir una ventana del juego tampoco es un cambio de ventana para Android** —es
la misma actividad dibujando píxeles distintos—, así que tampoco hay un evento
al que engancharse. Todo lo que este repositorio detecte, lo detecta mirando la
imagen.

## 14. La sonda de captura (`tools/sonda-captura.js`)

La otra pregunta que decide el diseño: **¿se puede capturar la pantalla sin
MediaProjection?**

`images.captureScreen()` depende de una proyección, y una proyección es un
billete de un solo uso: Android entrega un `resultData` al conceder el diálogo,
AutoJS6 lo guarda para no volver a preguntar, y Android 14 rechaza reutilizarlo
(«Don't re-use the resultData…»). Por eso el permiso puede estar «concedido» y
la captura fallar igual: la pregunta que se responde con un sí es «¿tengo
permiso?», no «¿tengo una proyección viva?».

Pero el inventario de la API (`test/autojs-api.txt`) declara `auto.takeScreenshot`
y `auto.captureScreen`, que son del **servicio de accesibilidad**. Si alguna
funciona, no hay proyección, ni diálogo, ni token que caduque — y la
accesibilidad es lo único que en este dispositivo no ha fallado nunca.

La sonda **no pide la proyección a propósito**: si algo devuelve una imagen
igualmente, es que no la necesita. Se lanza suelta desde AutoJS6, como la §13.

| Lo que diga | Qué significa |
| --- | --- |
| `HAY CAPTURA SIN PROYECCIÓN` | Con el número de aciertos y las dimensiones. El bucle puede dejar de depender de MediaProjection. |
| `SOLO MEDIAPROJECTION` | No hay otra vía en esta versión: la proyección hay que concederla fresca, con AutoJS6 delante. |

Mira también los aciertos por candidato: Android limita la captura por
accesibilidad a una cada ~1 s, así que `5/5` y `2/5` piden `scanIntervalMs`
distintos.

### Medido el 2026-09-20: SOLO MEDIAPROJECTION, y una captura por concesión

```
auto.takeScreenshot   → 0/5 · «No se puede encontrar la función takeScreenshot»
auto.captureScreen    → 0/5 · «No se puede encontrar la función captureScreen»
images.captureScreen  → 1/5 · 1080x2316 en 4169 ms, luego «Don't re-use the resultData…»
```

Tres cosas, y las tres importan:

1. **Las dos vías de accesibilidad no existen en el AutoJS6 instalado.** Sí están
   en `test/autojs-api.txt`, que se generó de las declaraciones oficiales: eso
   significa que **la app del móvil es más antigua que la API que este
   repositorio da por buena**. Actualizar AutoJS6 es lo primero que hay que
   probar, y no solo por esto: los errores de MediaProjection de aquí abajo son
   de libro en Android 14 y han tenido arreglos en la propia app.
2. **La captura funciona UNA vez por concesión.** La primera tardó 4,2 s —eso es
   el diálogo— y devolvió imagen; las cuatro siguientes fallaron con «don't take
   multiple captures… on the same instance». No es que el permiso caduque con el
   tiempo: **lo consume cada captura**.
3. Por (2), el bucle de escaneo **no puede funcionar en esta versión**: pide un
   frame por vuelta y solo el primero existe. Y re-pedir la proyección en cada
   frame tampoco vale, porque el diálogo exige AutoJS6 en primer plano y el juego
   está delante.

## 15. La sonda del modo de captura (`tools/sonda-oneshot.js`)

La §14 midió que la captura funciona **una vez por concesión**. El error de
Android que lo dice —«don't take multiple captures by invoking
`MediaProjection#createVirtualDisplay` multiple times on the same instance»— no
prohíbe capturar muchas veces: prohíbe **montar un display nuevo por cada
captura**. Un grabador de pantalla monta uno y lee mil frames de él.

O sea que puede no ser un problema de permiso sino de **modo**, y el inventario
de la API declara justo eso: `images.oneShot` y `images.setOneShot`. Esta sonda
prueba las variantes que pueden cambiarlo y mide cada una con cinco capturas
seguidas:

1. tal cual, sin tocar nada;
2. tras `images.setOneShot(false)`;
3. tras `images.requestScreenCapture({ oneShot: false })`.

Se lanza suelta y **con AutoJS6 delante** —hay que poder conceder el diálogo— y
no hace falta el juego: lo que se mide es cuántas capturas seguidas aguanta, no
qué sale en ellas. De paso informa de la versión de Android y de si el servicio
de accesibilidad crudo (`auto.service`) expone `takeScreenshot`, que sería una
captura sin proyección.

El reparto es el veredicto: **`1/5` es el modo que monta y desmonta; `5/5` es el
que reutiliza el display**. Si alguna variante da `5/5`, el bucle de escaneo
vuelve a ser posible y `screen.js` debe adoptarla.

### Medido el 2026-09-20: `{ oneShot: false }` es la salida

Android 16 (SDK 36), AutoJS6 6.7.0:

```
images.setOneShot          → no existe en esta versión
requestScreenCapture()     → true, y después 0/5 capturas «Don't re-use the resultData…»
requestScreenCapture({oneShot:false}) → true, y después 5/5 · 2316x1080
auto.service.takeScreenshot → function  (vía sin proyección, sin explorar)
```

**Ese parámetro es la diferencia entre que el bucle vea la pantalla o no la
vea.** El modo por defecto monta y desmonta un `VirtualDisplay` por captura, y
Android lo prohíbe a partir de la segunda; con `oneShot: false` se monta uno y se
lee de él, que es lo que hace un grabador de pantalla. Ya está aplicado en los
dos sitios que piden la proyección, `env.js` y la re-petición de `screen.js`.

Y queda apuntada una salida de reserva que no ha hecho falta explorar: el
servicio de accesibilidad crudo **sí** expone `takeScreenshot`, aunque
`auto.takeScreenshot` no exista. Sería captura sin proyección ninguna.

## Notas de dispositivo que no se pueden comprobar en desktop

Estas tres cosas son las únicas que la suite de Node no puede demostrar. Si
algo raro pasa en el móvil, empieza por aquí.

1. **`getBitmap()` sobre ImageWrapper.** `regionDiff` lee los píxeles con
   `img.getBitmap().getPixels(...)`. La página de ImageWrapper de
   docs.autojs6.com está sin completar, así que el método está tomado del plan
   y no de la doc. Si en el móvil diera «no es una función», hay que buscar el
   accesor equivalente de la versión instalada de AutoJS6 — el resto del
   algoritmo (una llamada por imagen, comparación con stride) no cambia.
2. **El buffer tiene que ser un `int[]` de Java.** Se reserva con
   `java.lang.reflect.Array.newInstance(java.lang.Integer.TYPE, n)` a
   propósito: sobre Rhino, pasar un array de JavaScript a un método que espera
   `int[]` convierte una **copia**, así que lo que `getPixels` escriba no
   volvería y el diff saldría siempre 0. Si ves diffs de 0 constantes con
   pantalla claramente cambiante, es esto.
3. **`captureScreen()` puede repetir Image.** La doc avisa de que dos llamadas
   separadas por menos de ~16ms pueden devolver el mismo objeto. `regionDiff`
   lo trata como diff 0 sin gastar llamadas Java. Si el `scanIntervalMs` fuera
   ridículamente bajo, el fallback vería «nada cambia» por este motivo y no por
   el juego.

Y una que sí está documentada y conviene no olvidar: el Image de
`captureScreen()` **no se recicla nunca**; las plantillas de `images.read()`
**sí**, y `screen.release()` lo hace exactamente una vez por plantilla.
