#!/usr/bin/env bash
# Suite del repo: cero dependencias, solo el runner de Node (v18+; probada en 22).
# Es el success metric de los specs y lo que ejecuta el gate de flywheel.
#
# El glob `test/*.test.js` es deliberado y no debe cambiarse por `node --test
# test/`: esa forma recorre el directorio entero y trata los ficheros de apoyo
# (`test/mocks/*.js`, que no son tests y no registran ninguno) como suites
# vacías que hacen fallar la ejecución — comprobado en Node 22 el 2026-09-08.
#
# Lo que imprime está acotado A PROPOSITO, y esa es la otra mitad del contrato.
# El reporter TAP por defecto son ~4.150 lineas / 140 KB para 669 tests, y una
# sesion de Claude Code no recibe esa salida entera: el harness la persiste a
# fichero y enseña solo los primeros 2 KB — o sea los siete primeros `ok`, y
# NUNCA el `# fail N`, que va al final del todo. El veredicto caia fuera de la
# ventana, asi que saber si la suite habia pasado costaba un segundo comando
# cada vez, y CLAUDE.md exige verde antes de cada push. Con el TAP al fichero y
# el veredicto sintetizado aqui, una ejecucion vuelve a ser un solo paso.
set -euo pipefail
cd "$(dirname "$0")"

# Fuera del repo a proposito: dentro ensuciaria `git status` y acabaria
# commiteado. `DEAD_IMPACT_TAP` lo reubica para quien lo necesite.
TAP="${DEAD_IMPACT_TAP:-${TMPDIR:-/tmp}/dead-impact-suite.tap}"

# El codigo de salida es el veredicto de verdad —lo que lee el gate y
# `/flywheel-verify`—, asi que se captura y se devuelve intacto. La tally solo
# lo narra. `set +e` porque un fallo aqui no debe abortar antes de contarlo.
set +e
node --test --test-reporter=tap --test-reporter-destination="$TAP" test/*.test.js
CODIGO=$?
set -e

# Si node se rompio antes de escribir el TAP (error de sintaxis, modulo que no
# carga) su propio stderr ya lo ha contado y aqui no hay nada que leer: la
# funcion devuelve vacio en vez de abortar el script.
tally() {
  [ -f "$TAP" ] || return 0
  sed -n "s/^# $1 \([0-9]\{1,\}\)\$/\1/p" "$TAP" | tail -1
}
TOTAL="$(tally tests)"
FALLAN="$(tally fail)"

if [ "$CODIGO" -eq 0 ]; then
  echo "SUITE VERDE — ${TOTAL:-?} tests, 0 fallos"
  exit 0
fi

# En rojo importa QUE fallo, no cuanto paso. Los nombres se acotan porque esto
# tambien tiene que caber en la ventana de 2 KB; el TAP entero queda en $TAP.
echo "SUITE ROJA — ${FALLAN:-?} fallos de ${TOTAL:-?}"
grep -E '^ *not ok [0-9]' "$TAP" | head -25 || true
echo "TAP completo: $TAP"
exit "$CODIGO"
