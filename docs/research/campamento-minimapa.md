# El minimapa como mapa del Campamento (2026-11-27)

Pregunta: ¿se puede saber dónde está el personaje en cualquier punto del
Campamento, para ir a un sitio desde donde esté (PR-4b)?

## Lo medido

1. **El minimapa está centrado en el personaje** y su contenido se desplaza al
   revés de lo que anda, a escala ~1:12, sin rotar. Medido en las fotos de
   `tools/sonda-caminar.js` (250 px de mundo → 21 px de minimapa).
2. **En el móvil se localiza** buscando trozos del minimapa actual en uno de
   referencia (`tools/sonda-minimapa.js`, cuadrado de 4 × 800 ms): signo
   correcto, los dos trozos coinciden al píxel en 3 de 4 tramos, ~30–35 ms de
   joystick por px de minimapa, el cuadrado cierra a ~4 px.
3. **Los minimapas se cosen en un mapa completo** (vídeo del owner de 18 s, una
   vuelta por el Campamento): 178 recortes, error acumulado 0,3–0,5 px de vídeo
   (~1 px de minimapa del móvil). Resultado en
   `campamento-minimapa/mosaico-video.jpg`, con la vuelta en magenta (inicio
   verde, fin rojo). Herramienta: `tools/offline/coser-minimapa.py`.
4. **El Campamento no cabe en un minimapa.** El mapa cosido mide ~450×455 px de
   minimapa del móvil; desde un único minimapa de referencia solo se localiza a
   unos ±90 px de su centro. La referencia tiene que ser el mapa cosido.

## Lo que falta

- El mapa definitivo, a resolución nativa del móvil: el vídeo llega a
  1030×480 y su minimapa tiene menos de la mitad de píxeles. Una sonda que
  guarde recortes del minimapa mientras el owner da una vuelta, y el mismo
  método de costura aquí.
- Comprobar en el móvil que `findImage` encuentra los trozos dentro de un mapa
  de ~450×455 px igual de bien que dentro de un minimapa.
