#!/usr/bin/env bash
# Gate de flywheel: verde = run-tests.sh en verde. Antes de que exista código
# (fase spec/backlog) no hay suite y el gate pasa.
set -euo pipefail
cd "$(dirname "$0")/../.."
[ -f run-tests.sh ] || { echo "gate: sin run-tests.sh todavía (fase spec) — OK"; exit 0; }
exec bash run-tests.sh
