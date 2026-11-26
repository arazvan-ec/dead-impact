# Rutas a pie por el Campamento, medidas en el vídeo del owner (2026-11-26)

Continúa `campamento-video.md` (léelo antes). Aquí está **cómo se camina** de
una estación a otra: dirección del joystick, duración y qué se toca al llegar.

Fuentes: vídeo 1 (ronda del campamento, 24 s) y vídeo 2 (entrada en la base,
5,7 s), ambos a 1030x480 con «Mostrar toques». Coordenadas en **px de vídeo**
salvo que diga «móvil» (móvil = vídeo × 2,25).

## Método y qué es medido

- Fotogramas a 10 fps. El movimiento del jugador se mide por el **desplazamiento
  de la cámara** (la cámara sigue al jugador y no gira): correlación de fase
  entre fotogramas seguidos, en dos zonas del suelo a la altura del personaje.
  Da un vector por cada 0,1 s.
- La bola del joystick se detecta como el disco gris claro grande de la mitad
  izquierda. El toque («Mostrar toques») es el punto blanco pequeño.
- Los toques sobre la mano y sobre ✕ se detectan porque el punto del toque tapa
  el icono blanco (cae el número de píxeles blancos en ese fotograma).
- Resolución: ±50 ms en cada borde de tramo y unos ±5° en la dirección.

Etiquetas: **medido** = sale de los números o de un fotograma concreto.
**Inferido** = deducido de lo medido. **Suposición** = sin prueba directa.

## El joystick

- **Medido.** Centro en reposo: (163, 345) vídeo = **(367, 776) móvil**. Coincide
  con (367, 781) de la nota anterior.
- **Medido.** En los cinco tramos el owner empieza el gesto en el centro de reposo
  o muy cerca. Este vídeo no deja ver si el joystick flota (nunca se apoya lejos).
  Para el flujo da igual: empezar el gesto en (367, 776).
- **Medido.** La dirección de la bola respecto al centro de reposo coincide con la
  dirección en que se mueve el jugador en pantalla, con 3–5° de diferencia (tramos
  1, 3 y 4) y unos 10–15° en el tramo 5. Mover el dedo en la dirección (dx, dy) de
  pantalla hace que el jugador se mueva en esa misma dirección de pantalla. No
  hace falta corregir la perspectiva.
- **Medido.** El owner separa el dedo 50–95 px de vídeo (110–210 px de móvil) del
  centro, más que el radio (~130 móvil). Para `walk`, desplazar el dedo
  **140 px de móvil** en la dirección deseada y mantenerlo.
- **Medido.** Velocidad a ritmo fijo: 190–200 px de vídeo/s en pantalla, es decir
  **~430–450 px de móvil/s**. Arranca a media velocidad el primer 0,1 s.

## Dónde se aparece y dónde empieza el vídeo 1

- **Medido (vídeo 2).** Se aparece quieto junto a la caseta de calabazas y la
  bruja (izquierda) con la camioneta roja a la derecha. El jugador no se mueve en
  los 5,7 s.
- **Medido.** El vídeo 1 **no empieza en el punto de aparición**. En su primer
  fotograma el jugador ya camina (bola empujada hacia arriba) y el escenario está
  ~70 px de vídeo a la izquierda respecto al vídeo 2. **Inferido:** el jugador
  está ~70 px de vídeo (~160 px de móvil) a la derecha del punto de aparición,
  unos 0,3–0,4 s de paseo. No se sabe con qué dirección empezó.

## Línea de tiempo del vídeo 1

Direcciones como vector unitario (dx, dy) de pantalla, y hacia abajo.
«Desplazamiento» es lo que se movió la cámara, en px de vídeo.

| # | Inicio–fin (s) | ms | Dirección (dx, dy), por fases | Desplazamiento | Llega a |
| --- | --- | --- | --- | --- | --- |
| 1 | <0,0–4,15 | ≥4150 | 0,0–0,35: (0,34, −0,94) · 0,35–1,25: (−0,47, −0,88) · 1,25–4,15: (−0,84, −0,54) | (−510, −494) | Fundición |
| 2 | 6,85–7,65 | 800 | 6,85–7,25: (0,67, −0,74) · 7,25–7,65: (−0,03, −1,00) | (42, −106) | Banco de carpintero |
| 3 | 12,15–12,75 | 600 | (0,75, −0,66) | (70, −61) | Mesa de costura |
| 4 | 15,25–18,65 | 3400 | 15,25–16,55: (0,79, 0,62) · 16,55–17,75: giro continuo de 27° a −12°, media (0,99, 0,14) · 17,85–18,65: (0,42, −0,91) | (520, 74) | Almacén (cofre) |
| 5 | 20,55–21,35 | 800 | 20,55–21,05: (0,57, 0,82) · 21,05–21,35: (0,87, 0,50) | (86, 93) | Kyoko (NPC) |

Todas las direcciones y duraciones son **medidas**. El owner gira el dedo poco a
poco, así que las fases son una aproximación por tramos rectos de una curva.

### Toques, botón de mano y paneles

| t (s) | Qué pasa | Medido en |
| --- | --- | --- |
| 0,0–2,7 | Sin botón de mano (campo abierto) | píxeles del botón |
| 2,8 | **Aparece la mano** mientras aún camina. Sigue andando 1,3 s más | ídem |
| 4,3 | Toque en la mano | punto sobre la mano |
| 4,4 | Panel **FUNDICIÓN • VII** | título |
| 6,5 | Toque en ✕ (cerrar) | punto sobre ✕ |
| 6,6–9,0 | Mano visible todo el rato (la Fundición y el Banco están pegados) | píxeles del botón |
| 7,9 | Toque en la mano: **recoge la producción** del banco. La insignia pasa de «18/20» a «0/10» y sale «+10 (10)» en 8,1. No abre panel | fotogramas 7,9–8,1 |
| 8,7 | Segundo toque en la mano | punto sobre la mano |
| 9,1 | Panel **BANCO DE CARPINTERO • VII** | título |
| 11,8 | Toque en ✕ | |
| 12,7 | Toque en la mano | |
| 12,8 | Panel **MESA DE COSTURA • VII** | título |
| 14,9 | Toque en ✕ | |
| 15,0–18,7 | Mano visible **todo el camino** hasta el cofre | píxeles del botón |
| 18,7 | Toque en la mano | |
| 18,8 | Panel del **Almacén** (inventario con «Tomar todo» / «Disponer todo»; sin título arriba a la izquierda) | fotograma |
| 20,1 | Toque en ✕ | |
| 20,2–21,3 | Mano visible; al acercarse a Kyoko el icono cambia a un **bocadillo de diálogo** en el mismo sitio | fotogramas 21,0–21,4 |
| 21,4 | Toque en el bocadillo | |
| 21,5 | Diálogo de Kyoko (Tienda de la Arena, Intercambiar, Mejorar, Reparar) | fotograma |
| 22,5 | Toque en «Mejorar» → **MEJORA DE ARMA** | título |

- Botón de mano: centro (767, 360) vídeo = **(1726, 810) móvil**.
- ✕: (1003, 28) vídeo = (2257, 63) móvil, coherente con (2251, 61).
- Tras cerrar con ✕, el owner tarda 0,3–0,4 s en volver a mover el joystick.

**Corrige la nota anterior.** La producción terminada **no se recoge sola al
llegar**: se recogió con el primer toque en la mano (7,9 s), y el panel se abrió
con el segundo (8,7 s). Es un solo caso, pero los fotogramas lo enseñan claro.
Consecuencia para el flujo: tocar la mano y, si no aparece el título de un panel
en ~0,5 s, volver a tocarla.

## Rutas propuestas como acciones `walk(dir, ms)`

Los puntos de llegada se acumulan desde el desplazamiento medido. Son
posiciones en px de vídeo respecto al punto de aparición, en pantalla:

| Punto | Posición (vídeo) | Qué es |
| --- | --- | --- |
| Aparición | (0, 0) | |
| Inicio del vídeo 1 | (~70, ~0) | inferido |
| Fundición | (−440, −494) | |
| Banco de carpintero | (−398, −600) | |
| Mesa de costura | (−328, −661) | |
| Almacén | (192, −587) | |
| Kyoko | (278, −494) | |

Rutas. Cada paso es `walk((dx, dy), ms)` con el dedo a 140 px de móvil de
(367, 776):

1. **Aparición → Fundición** (inferida a partir del tramo 1):
   `[(1,0) 350]` (suposición: cubre el trozo previo al vídeo) ·
   `[(0,34, −0,94) 350]` · `[(−0,47, −0,88) 900]` · `[(−0,84, −0,54) 2900]`.
   Total ~4,5 s. El owner no va en línea recta: primero sube y luego tuerce a la
   izquierda, seguramente para rodear la caseta de calabazas. La línea recta
   (−0,67, −0,75) durante ~3,4 s es más corta pero puede chocar con la caseta.
   No está probada.
2. **Fundición → Banco de carpintero**: `[(0,67, −0,74) 400]` ·
   `[(0, −1) 400]`. Medida.
3. **Banco → Mesa de costura**: `[(0,75, −0,66) 600]`. Medida.
4. **Mesa → Almacén**: `[(0,79, 0,62) 1300]` · `[(0,99, 0,14) 1200]` ·
   `[(0,42, −0,91) 800]`. Medida. El giro del medio es suave en el vídeo.

Comprobación de las rutas (medido): simulé cada ruta a velocidad fija de
195 px de vídeo/s y comparé el punto final con el desplazamiento medido. La
diferencia es de 33 px en la ruta 4, 45 px en la 1, 30 px en la 2 y 25 px en la
3. Las rutas cortas salen largas porque el jugador va más lento en ellas
(arranque y frenada pesan más). Si el título del panel falla en la 2 o la 3,
lo primero es acortarlas un 15–20 %.
5. **Almacén → Kyoko**: `[(0,57, 0,82) 500]` · `[(0,87, 0,50) 300]`. Medida.

## Error esperado (caminar por tiempo, sin realimentación)

- Arranque: el primer 0,1 s va a media velocidad, unos −10 px de vídeo por
  gesto. Las duraciones de arriba ya lo incluyen, porque son las del owner. Si
  el flujo parte una ruta en más gestos de los que hizo él, cada corte añade
  ese retraso.
- Precisión de `gesture()` en AutoJS6: suposición de ±50 ms por tramo, es decir
  ±10 px de vídeo (±22 de móvil).
- Dirección: ±5° de medida más la diferencia bola/movimiento (3–15°). En la
  ruta 1 (~700 px de vídeo) eso es **±60–120 px de lateral**. En las rutas cortas
  (2, 3, 5) es ±10–30 px.
- El error **se acumula** si se encadenan rutas sin corregir. Choques con
  obstáculos (deslizar o pararse) no se pueden predecir desde el vídeo.
- Distancia entre estaciones vecinas: Fundición–Banco ~115 px de vídeo,
  Banco–Mesa ~95 px. Un error de ±60 px puede **abrir la estación de al lado**.

Conclusión: las rutas cortas (2, 3, 5) deberían funcionar a ciegas. La 1 y la 4
necesitan comprobar a qué se llegó.

## Preguntas del encargo

**¿La mano solo aparece cerca de una estación?** Aparece cerca de **cualquier
cosa con la que se interactúa** (estaciones, cofre, NPC). No sale en el campo
abierto del principio (0–2,7 s). Pero entre la Fundición, el Banco y la Mesa, y en
todo el camino de la Mesa al cofre, **no desaparece nunca** (medido). Salió 1,3 s
antes de que el owner se parase en la Fundición, así que su alcance es amplio.
Por tanto «caminar hasta que salga la mano» **no sirve** como condición de
llegada dentro del campamento, salvo en el primer tramo. Lo que sí sirve:
caminar por tiempo, tocar la mano y **leer el título del panel**. Si no es la
estación esperada, cerrar con ✕ y corregir con un paso corto. Cerca de un NPC el
icono es un bocadillo, no una mano, así que la plantilla tiene que aceptar los
dos o reconocer el círculo de fondo del botón.

**¿Se puede abrir una estación tocándola en el mundo?** No hay ninguna prueba.
Los cinco paneles se abrieron con un toque en el botón de mano o de bocadillo, y
no hay ningún toque sobre el escenario en todo el vídeo. Es posible que exista,
pero el vídeo no lo prueba ni lo descarta. Se prueba en el móvil con un toque
sobre la estación desde lejos.

**¿Hay atajos en la interfaz?** No he visto ninguno.
- El **minimapa** enseña los iconos de las estaciones (horno, cofres, balanza de
  Kyoko…), pero tocarlo es «Toca para salir» de la base. No es un teletransporte.
- Los botones azules de la derecha son de combate y objetos: armas, munición,
  habilidades, mochila y consumibles. Ninguno es de fabricación.
- Arriba: eventos, pase, trofeos, tienda y libro. Ninguno lleva a una estación.

## Lo que bloquea o falta para escribir el flujo

1. **El inicio de la ruta 1 no está medido.** El vídeo 1 empieza ~0,3–0,4 s
   después de aparecer. Hace falta una grabación desde la aparición, o calibrar
   la ruta 1 en el móvil con `dryRun` y capturas.
2. **No sé si al entrar en la base se aparece siempre en el mismo punto exacto.**
   Los dos vídeos coinciden a simple vista, pero solo son dos muestras.
3. **Que la producción se recoja con un toque** sale de un solo caso. El flujo
   tiene que aguantar los dos comportamientos (1 o 2 toques).
4. El Ahumadero (ya conocido) **no sale** en esta ronda. No tengo su ruta.
5. Se puede calibrar sin vídeo: caminar un tramo de 1000 ms en el móvil y medir el
   desplazamiento de la cámara con la misma correlación de fase entre dos
   `captureScreen()`. Así se pasa a lazo cerrado y se mide la velocidad real.
