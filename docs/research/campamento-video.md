# El Campamento visto en el vídeo del owner (2026-11-26)

Fuente: grabación de pantalla del owner, 24 s, con «Mostrar toques» activado.
El vídeo llega a 1030x480. Las coordenadas de abajo ya están pasadas a la
resolución del móvil (2316x1080, factor 2,25) y redondeadas. Los fotogramas de
referencia están en `campamento-video/` (`tNN.jpg` = segundo NN). Sirven para
entender la pantalla, no como plantillas: el vídeo comprime, y las plantillas
definitivas se recortan en el móvil.

Comprobación del factor: el ✕ de cerrar sale en (2251, 61). El del ahumadero se
midió sobre una captura nativa en (2255, 59). Cuadra con 4 px de diferencia.

## Lo que confirma y lo que corrige del informe anterior

- **Confirmado:** el Campamento se recorre a pie con joystick (`t01`, `t09`).
- **Nuevo, y simplifica mucho:** el **joystick es flotante**. Aparece donde se
  apoya el dedo en la mitad izquierda: en el vídeo, en (270, 630), (326, 686),
  (326, 780) y (456, 715). Para `walk` basta con fijar un centro dentro de esa
  zona. El placeholder actual de `settings.js` (330, 800) cae dentro.
- **Nuevo:** cerca de una estación aparece un **botón de mano** («interactuar»)
  en (1728, 815). No aparece en terreno abierto (`t01`). **Corregido en
  `campamento-rutas.md`:** aparece junto a cualquier cosa interactuable y no se
  va entre estaciones cercanas, así que no sirve para saber a cuál has llegado.
- **Nuevo:** sobre cada estación hay una **insignia de producción** con
  «hecho/total», por ejemplo «18/20» y «0/10» sobre el banco de carpintero
  (`t09`, `t13`). **Corregido en `campamento-rutas.md`:** no se recoge sola.
  El primer toque de la mano recogió («+10», la insignia pasó de 18/20 a 0/10)
  y el panel se abrió con el segundo. Visto una sola vez.
- **Nuevo:** en cada fila del panel pone **«Se puede crear: N»**. Ese número es
  el indicador de «disponible» que faltaba, y se lee con OCR (PR-5).

## Estaciones vistas

Todas con el mismo panel: lista de 4 recetas a la izquierda, detalle a la
derecha y «CERRAR ✕» arriba a la derecha. Todas a nivel VII.

| Estación (título) | Recetas, en orden | Vista en |
| --- | --- | --- |
| FUNDICIÓN • VII | Lingote de cobre, estaño, hierro, titanio | `t05` |
| BANCO DE CARPINTERO • VII | Tabla de pino, castaño, cedro, roble | `t09`–`t12` del vídeo |
| MESA DE COSTURA • VII | Tela de algodón, lino, cáñamo, ortiga | `t15` |
| AHUMADERO (ya conocido) | — | plantilla del repo |

Además:

- **Almacén** (cofre): inventario con «Tomar todo» y **«Disponer todo»**, que
  deja en el cofre todo lo de la mochila (`t20`).
- **Kyoko** (NPC): Tienda de la Arena, Intercambiar, Mejorar y Reparar (`t23`).
  «Mejorar» abre MEJORA DE ARMA (`t24`).
- **Minimapa** arriba a la izquierda, con «Toca para salir» (salir de la base).

## El panel de una estación (coordenadas del móvil)

| Elemento | Centro | Notas |
| --- | --- | --- |
| Título «NOMBRE • NIVEL» | región [110, 25, 500, 75] | reconocedor de «qué estación es» |
| Fila 1–4 de la lista | (463, 196), (463, 387), (463, 578), (463, 769) | tocar la fila la selecciona |
| «Se puede crear: N» de la fila i | región [280, y_i + 25, 330, 50] | y_i = centro de la fila |
| «−» cantidad | (1487, 490) | |
| «+» cantidad | (2124, 490) | la cantidad va de 1 a 20 |
| Botón «Crear» | (1805, 983) | gris si no hay materiales |
| Botón «Acelerar 💎» | (1805, 983), el mismo sitio que «Crear» | **no pulsar nunca**: gasta gemas |
| CERRAR ✕ | (2251, 61) | |

Cuando una receta está en marcha (`t09`–`t12` del vídeo, banco de carpintero),
el detalle enseña un temporizador «00:09:40», «Cantidad: 0/10» y el botón
amarillo **Acelerar**. Ese botón está en el mismo sitio que «Crear», así que un
flujo que pulse «Crear» a ciegas pulsaría «Acelerar». **Por eso el nodo de
«Crear» se tiene que reconocer por el texto del botón, nunca por posición.**

## La ronda que sale de esto

Para cada estación:

1. Caminar (`walk`) por tiempo. Si hay producción terminada, el primer toque
   de la mano la recoge.
2. Pulsar la mano y esperar el título del panel (por OCR o plantilla).
3. Para cada fila con «Se puede crear: N» > 0: tocar la fila, subir la cantidad
   con «+» y pulsar el botón **solo si dice «Crear»**.
4. Cerrar con ✕ y seguir con la siguiente estación.

Al final, opcional: ir al cofre y pulsar «Disponer todo».

## Lo que el vídeo no enseña

- ~~Desde dónde se aparece al entrar en la base.~~ Resuelto con un segundo
  vídeo de 5 s: se aparece siempre junto a la bruja y las calabazas, con la
  camioneta roja a la derecha (el mismo sitio en los dos vídeos). Al entrar, el
  minimapa enseña durante ~1 s la tarjeta «CAMPAMENTO · Solo»; después queda
  «Toca para salir» bajo el minimapa, que sirve de reconocedor permanente de
  «estoy en la base». El joystick en reposo está en (367, 781), radio ~130.
- Las distancias entre estaciones en tiempo de joystick. Una grabación con
  Shizuku del paseo lo daría directamente.
- Un botón «Crear» activo (en el vídeo todos están grises o en «Acelerar»).
- Si «+» se puede mantener pulsado o hay que tocarlo 19 veces.
