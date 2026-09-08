#!/usr/bin/env bash
# Suite del repo: cero dependencias, solo el runner de Node (v18+; probada en 22).
# Es el success metric de los specs y lo que ejecuta el gate de flywheel.
#
# El glob `test/*.test.js` es deliberado y no debe cambiarse por `node --test
# test/`: esa forma recorre el directorio entero y trata los ficheros de apoyo
# (`test/mocks/*.js`, que no son tests y no registran ninguno) como suites
# vacías que hacen fallar la ejecución — comprobado en Node 22 el 2026-09-08.
set -euo pipefail
cd "$(dirname "$0")"
exec node --test test/*.test.js
