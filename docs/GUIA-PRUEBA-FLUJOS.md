# Guía: probar los flujos en el móvil y pasar el log

Unos 15 minutos. Comprueba en el móvil lo que hoy solo está probado en Node: el
selector de flujos ⛓, la parada con bajar volumen y el log en fichero. Para cada
paso dice qué debes ver. Si ves otra cosa, apúntalo y sigue: el log lo cuenta
todo.

## 0. Guardar lo grabado (1 min)

Sustituir la carpeta del script **borra** lo que hayas grabado en el móvil.
Antes de nada, copia a otro sitio estas dos cosas de la carpeta actual:

- `data/targets.json`
- `assets/templates/` (las plantillas grabadas)

## 1. Poner la versión nueva en el móvil (3 min)

1. Consigue el ZIP. El repositorio es privado, así que el enlace de GitHub da
   «not found» si el navegador del móvil no tiene tu sesión iniciada. Hay dos
   formas:
   - Pedírselo a Claude en el chat: lo genera y te lo manda como
     `dead-impact-movil.zip`.
   - Iniciar sesión en github.com en el navegador del móvil y abrir
     `https://github.com/arazvan-ec/dead-impact/archive/refs/heads/<rama>.zip`.
2. Descomprímelo **dentro de la carpeta de scripts de AutoJS6**. Sale una carpeta
   con `project.json` dentro: esa es la buena (detalle en
   `docs/DEVICE-SETUP.md` §5).
3. Si guardaste cosas en el paso 0, vuelve a copiarlas a la carpeta nueva.

## 2. Arrancar y comprobar el log (2 min)

1. En AutoJS6, abre la carpeta y pulsa ▶ (ejecutar proyecto).
2. Concede lo que pida (captura de pantalla). Sale la burbuja.
3. En la consola de AutoJS6 tienen que salir estas dos líneas:
   - `overlay: tecla de parada armada`. Si sale `sin tecla de parada`, sigue
     igualmente: ■ también para.
   - La resolución del móvil (2316x1080).
4. Con el gestor de archivos, entra en la carpeta del script. Tiene que existir
   `logs/dead-impact.log`. **Si no existe, avísame**: el plan B es la pantalla de
   Log de AutoJS6 (menú lateral → Log → compartir).

## 3. Flujo de prueba sin pulsar nada (3 min)

1. En el juego, ve al **Ahumadero** y abre su panel.
2. Deja 🛡 encendido. Mientras esté encendido no se pulsa nada de verdad.
3. Pulsa ⛓ en la burbuja y elige **«Ahumadero: crear y cerrar»**.
4. Lo que debes ver en el log, en este orden:
   - `[flujo ahumadero] nodo ahumadero-abierto (paso 1)`
   - `[flujo ahumadero] nodo crear-y-cerrar (paso 2)`
   - dos líneas `[flujo ahumadero] TAP SIMULADO …`
   - `[flujo ahumadero] stop: done …`

   En la burbuja: `Ahumadero: crear y cerrar · parada: done en crear-y-cerrar`.

## 4. El mismo flujo pulsando de verdad (2 min)

1. Apaga 🛡.
2. Vuelve a abrir el panel del Ahumadero, pulsa ⛓ y elige el mismo flujo.
3. Debe pulsar «Crear» y cerrar el panel. Si pulsa en otro sitio, enciende 🛡 y
   apúntalo.

## 5. Parar en seco (2 min)

1. Con el panel del Ahumadero **cerrado**, pulsa ⛓ y elige el flujo. Se queda
   esperando el título hasta 5 s.
2. Pulsa **bajar volumen**. En el log: `[flujo ahumadero] stop: killed …` en
   menos de 1 s. Si no pasa nada, el título del Ahumadero no se reconoció y el
   flujo acaba solo a los 5 s con `stop: abort`: también vale como dato.
3. Repite pulsando ■ en vez del volumen. Mismo resultado.

## 6. Opcional: el OCR (3 min)

1. En AutoJS6, abre `tools/sonda-ocr.js` y edita `REGION` arriba del todo para
   que cubra el título de un panel. Para un panel de estación vale
   `[110, 25, 500, 75]`.
2. Ejecuta la sonda desde AutoJS6, acepta el permiso de captura y en los 8 s
   siguientes vuelve al juego con el panel de una estación abierto (por ejemplo
   la Fundición). Tiene que leer `FUNDICIÓN • VII` y decir cuántos ms tarda.
3. La sonda no escribe en `logs/dead-impact.log`: su resultado sale en la
   consola de AutoJS6. Haz una captura de esa pantalla o copia el texto.

## 7. Pasarme el log

1. Pulsa ■ en la burbuja para parar el script.
2. Con el gestor de archivos, ve a `<carpeta del script>/logs/dead-impact.log`.
3. Adjúntalo en el chat igual que hiciste con el vídeo. Si hay ficheros
   `dead-impact.log.1`, `.2`…, son logs más antiguos: no hacen falta.

Si algo se cuelga o la burbuja desaparece sin decir nada, `docs/DEVICE-SETUP.md`
§12 explica qué mirar. Pásame igualmente el log.
