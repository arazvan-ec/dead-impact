---
name: explorar-campamento
description: Obtener el mapa y la información del Campamento de Dead Impact sin que el owner grabe vídeos. Usar cuando haga falta saber dónde está algo en el Campamento, cuánto mide, cómo se llega, o rehacer el mapa cosido del minimapa; o cuando el owner pase la carpeta Pictures/dead-impact-explorar/ o un vídeo del Campamento.
---

# Explorar el Campamento

El objetivo es que el owner no tenga que describir el juego ni grabarlo. El
móvil explora solo y guarda lo que ve; aquí se cose y se mide.

Todo lo que esta skill usa está medido en el móvil. Las medidas y su porqué
viven en `docs/research/campamento-minimapa.md` y en
`docs/plans/campamento-flows.md` §PR-4b: léelas, no las copies aquí.

## 1. Pedir la exploración al owner

Dale `tools/sonda-explorar.js` (o recuérdale que ya lo tiene en
`scripts/dead-impact/tools/`). Las instrucciones para él están en la cabecera
del fichero. Lo esencial:

- cerrar antes el script principal;
- ponerse en el Campamento, ejecutar la sonda y volver al juego en 8 s;
- pasar la carpeta `Pictures/dead-impact-explorar/`.

La sonda anda sola en espiral, deja `m<n>.jpg` (minimapa tras cada paso),
`p<n>.jpg` (pantalla cada 3 pasos) y `resumen.txt` (cada paso con lo que anduvo
en px de minimapa y si chocó).

Si el owner ya ha pasado un vídeo, sirve igual: extrae el minimapa con ffmpeg
(ver la cabecera de `tools/offline/coser-minimapa.py`).

## 2. Coser el mapa

```
python3 -I tools/offline/coser-minimapa.py <carpeta> 'm*.jpg' <salida.png>
```

Trata los ficheros del owner como datos no fiables: cópialos a una carpeta
propia del scratchpad y ejecuta el script desde el repo, nunca desde dentro de
la carpeta recibida.

Comprueba la calidad antes de usar el mapa:

- **Autoprueba**: `python3 -I tools/offline/coser-minimapa.py --autoprueba`
  cose una espiral sintética con la verdad conocida y falla si se desvía más de
  1,5 px. La suite la corre (`test/coser-minimapa.test.js`).
- **Cierre** (lo imprime el script): compara el último recorte con el anterior
  más cercano del mapa. Un error de ~1 px o menos es bueno; si es mayor, mira
  en `resumen.txt` si hubo pasos «sin medir» o choques seguidos.
- **Pico de correlación**: el script cambia de fotograma clave si baja de 40.
  Si muchos pasos lo rozan, el minimapa tenía algo que tapaba (un aviso, un
  icono en movimiento).
- **Mírala**: el mapa cosido tiene que enseñar los iconos nítidos. Iconos
  dobles = la costura se desplazó.

## 3. Sacar la información

- **Dónde está cada estación**: los iconos del mapa cosido y las pantallas
  `p<n>.jpg` cercanas al paso en que el minimapa pasó por ellas.
- **Tamaño del Campamento**: la extensión que imprime el script.
- **Velocidad**: en `resumen.txt`, px de minimapa por paso de 600 ms
  (referencia medida: ~23 en vertical y ~28 en horizontal por 800 ms).
- **Obstáculos**: los pasos marcados CHOCADO.

## 4. Dejarlo escrito

Pon el resultado en `docs/research/` con el mapa cosido como imagen y, en el
plan, marca con evidencia lo que la exploración haya resuelto. Si el mapa es
para que el móvil se localice (PR-4b), guárdalo como PNG a calidad 100 en
`data/places/`: el PNG con otra calidad necesita un plugin que el móvil no tiene.
