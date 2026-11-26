# Guía: sesión de móvil (PR-0 y la prueba en vivo de PR-2)

Sigue el orden de `docs/plans/campamento-flows.md`. Primero **PR-0**: fijar el
umbral del Ahumadero con datos. Después, la prueba en vivo de **PR-2** (flujos
con ⛓ y parada) **sin pulsar de verdad**. El primer tap real llega en una
segunda sesión, cuando el umbral esté fijado con tu log.

Las capturas que pedía PR-0 ya están cubiertas por los dos vídeos del Campamento
(`docs/research/campamento-video.md`).

Si un paso no sale como se describe, no lo repitas: sigue y pásame el log.

## 1. Tener el proyecto en el móvil

- Consigue el ZIP. El repo es privado, así que el enlace de GitHub da «not found»
  sin sesión iniciada. Pídeselo a Claude en el chat (`dead-impact-movil.zip`).
- Descomprímelo en la carpeta de scripts de AutoJS6. Tiene que quedar
  `scripts/dead-impact/project.json`.
- Lo que grabes en el móvil vive solo en esa carpeta (`data/targets.json` y
  `assets/templates/`). Antes de sustituirla por otro ZIP, pásaselo a Claude
  para subirlo al repo.

## 2. Arrancar (2 min)

1. Abre la app **AutoJS6**.
2. Entra en la carpeta `dead-impact` y ejecuta el proyecto (▶ de AutoJS6).
3. Concede lo que pida: accesibilidad, superposición y captura de pantalla.
   Aparece la **burbuja**.
4. En la consola de AutoJS6 tienen que salir estas dos líneas:
   - `overlay: tecla de parada armada`
   - la resolución del móvil (2316x1080)
5. Con el gestor de archivos, comprueba que existe
   `scripts/dead-impact/logs/dead-impact.log`.

**🛡 se queda encendido toda esta sesión.** Con 🛡 encendido nada se pulsa de
verdad: solo se escribe en el log.

## 3. PR-0: medir el Ahumadero (2 min)

1. En el juego, abre el panel del **Ahumadero**.
2. Pulsa ▶ **en la burbuja**: arranca el bucle que vigila las plantillas.
3. Espera **30 segundos** sin tocar nada.
4. Cierra el panel del Ahumadero y espera **otros 30 segundos** en el Campamento.
5. Pulsa ■ en la burbuja.

En el log quedan las `similarity` con el panel abierto y con el panel cerrado.
Con ellas se fija el `threshold` (paso 10 de `docs/DEVICE-SETUP.md`).

## 4. PR-2: flujo de prueba (2 min)

1. Abre otra vez el panel del Ahumadero.
2. Pulsa ⛓ en la burbuja y elige **«Ahumadero: crear y cerrar»**.
3. En el log tiene que salir, en este orden:
   - `[flujo ahumadero] nodo ahumadero-abierto (paso 1)`
   - `[flujo ahumadero] nodo crear-y-cerrar (paso 2)`
   - dos líneas `[flujo ahumadero] TAP SIMULADO …`
   - `[flujo ahumadero] stop: done …`

## 5. PR-2: parar en seco (2 min)

1. Cierra el panel. Pulsa ⛓ y elige el mismo flujo: se queda esperando el título
   hasta 5 s.
2. Pulsa **bajar volumen**. En el log tiene que salir
   `[flujo ahumadero] stop: killed …`. Si no sale, a los 5 s acaba solo con
   `stop: abort`, y eso también vale como dato.
3. Repite pulsando ■ en vez del volumen.

## 6. Opcional, PR-5: el OCR (3 min)

1. En AutoJS6, abre `tools/sonda-ocr.js` y pon `REGION = [110, 25, 500, 75]`.
2. Ejecútala y, en los 8 s siguientes, vuelve al juego con el panel de la
   **Fundición** abierto.
3. El resultado sale en la consola de AutoJS6, no en el fichero de log. Haz una
   captura de esa pantalla.

## 7. Pasarle el log a Claude

1. Pulsa ■ y cierra el script.
2. Adjunta `scripts/dead-impact/logs/dead-impact.log` en el chat.
3. Si ese fichero no existe, ve a AutoJS6 → menú lateral → Log → compartir.

## Siguiente sesión (después del log)

Claude fija el `threshold` con tus datos y te manda un ZIP nuevo. Entonces se
hace el **primer tap real**: apagar 🛡 y repetir el paso 4. Con eso se cierran
PR-0 y PR-2, y empieza PR-3 (el flujo del Campamento).
