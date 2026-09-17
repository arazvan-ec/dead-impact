---
name: mejoras
description: Busca en el registro de mejoras del flujo de trabajo (docs/MEJORAS.md) — lista barato, expande una a petición. Úsala para saber qué mejoras hay abiertas, cuál toca, si algo ya se hizo o si ya se desaconsejó (y con qué número).
argument-hint: "[consulta]"
allowed-tools: Bash, Read, Grep
---

# /mejoras — consultar el registro de mejoras del flujo

`docs/MEJORAS.md` registra las mejoras al **flujo de trabajo** de este repo
—herramientas, gates, normas, contexto que gasta una sesión—, no a lo que el
juego automatiza: eso es `docs/BACKLOG.md`.

Consulta: **$ARGUMENTS**

## Cómo responder

El registro se lee **en dos tiempos**, y esa es toda la gracia: volcarlo entero
cuesta contexto en cada consulta y entierra la respuesta. (Es la misma lección
que abrió la entrada `recall-sin-truncar`: un fragmento que acierta y obliga a
un segundo comando es el peor de los dos mundos — así que aquí se listan
títulos completos, nunca cuerpos cortados.)

1. **Siempre empieza listando**, una línea por entrada, con este comando:

   ```bash
   grep -n '^## \|^<!-- fw-mejora:' docs/MEJORAS.md
   ```

   Preséntalo como tabla: `id` · `estado` · `ruta` · título. Ordena las
   `abierta` primero (por `prioridad` si la llevan), luego `hecha`, luego
   `desaconsejada`.

2. **Si hay consulta**, filtra por ella antes de presentar: casa contra el `id`,
   el título y el cuerpo (`grep -i`). Si el filtro deja **una sola** entrada,
   expándela entera con `Read` y preséntala completa — es lo que el usuario
   quería. Si deja varias, lista solo esas y ofrece expandir.

3. **Sin consulta**, lista todas y no expandas ninguna.

## Qué añadir a la lista

- Para una `abierta`, di también **cuál es su siguiente comando**, que sale de
  su `ruta`: `directo` y `spec` ⇒ `/flywheel-run implementar-mejora <id>`;
  `upstream` ⇒ lo mismo, pero advirtiendo que el run parará y derivará al repo
  que la entrada nombra, porque el arreglo no es de aquí.
- Para una `desaconsejada`, di el número que la desaconseja y **qué la
  reabriría**: es la única forma de que la decisión se revise por un dato nuevo
  y no por haberla olvidado.
- Para una `hecha`, di su `commit`.

## Qué no hacer

- No implementes nada desde aquí: esto consulta. Implementar es
  `/flywheel-run implementar-mejora <id>`, que tiene su contrato y sus
  guardarraíles en `.claude/flywheel/processes/implementar-mejora.md`.
- No añadas entradas nuevas desde aquí, y no propongas una mejora sin su
  medición: la regla del registro es que una mejora sin número es una opinión.
- No vuelques `docs/MEJORAS.md` entero salvo que el usuario lo pida.
