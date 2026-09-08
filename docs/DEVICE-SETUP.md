# Puesta en marcha en el móvil

Todo lo que hay en este repo se prueba en Node con globals falsos. El móvil es
el único sitio donde el código toca AutoJS6 de verdad, así que este documento
va en orden y **no** se salta pasos: cada uno deja algo comprobado antes de
que el siguiente pueda fallar por dos motivos a la vez.

Regla que atraviesa toda la guía: **el primer arranque siempre es en
`dryRun`**. En `dryRun` el runner calcula el tap y lo escribe en el log pero no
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

## 4. Copiar el proyecto al móvil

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

## 5. Primer arranque en `dryRun`

`dryRun: true` es el default de `src/config/settings.js`. Antes de tocar nada,
**confirma que sigue en `true`**.

1. Abre el juego y ponte en la pantalla donde vive el elemento a automatizar
   (para `close-loot-bag`: con la bolsa de loot abierta).
2. Lanza el script.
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
tap — revisa el paso 6 antes de seguir.

## 6. Fijar el `threshold` leyendo el log de `similarity`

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

## 7. Primer tap real, **fuera del juego**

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

## 8. Cuando algo va mal

| Síntoma | Causa habitual |
| --- | --- |
| El script se queda colgado nada más arrancar | Accesibilidad sin conceder: `auto.waitFor()` está esperando. |
| Toast «Sin permiso de captura» y fin | Permiso denegado; relanza y concédelo (no reintenta a propósito). |
| «plantilla ausente: …» | El PNG no está en el móvil o la ruta del target no coincide. |
| Nunca aparece `similarity` en el log | El mejor candidato queda por debajo del suelo 0.5: plantilla reescalada o de otra resolución. |
| Tap desplazado respecto al elemento | Coordenadas de `fallback`/`region` escritas en otra `baseResolution`, o plantilla de otra resolución. |
| El fallback nunca verifica («no-baseline») | Aún no hay muestras de ruido suficientes; deja correr más frames antes de juzgarlo. |
| Todo verifica siempre 0 de diff | Ver la nota de Rhino más abajo: el buffer de `getPixels` no es un `int[]` real. |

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
