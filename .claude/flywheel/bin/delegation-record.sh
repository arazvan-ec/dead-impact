#!/usr/bin/env bash
# flywheel — PostToolUse: anota el hijo que SÍ se creó.
#
# La mitad escritora de `delegation-guard.sh`. Va en PostToolUse y no en
# PreToolUse a propósito: en Pre el hijo todavía puede no crearse —el usuario
# deniega, la llamada falla— y un contador que cuenta intenciones acusaría de
# duplicado a un trabajo que nunca existió.
#
# El estado vive en el directorio temporal, por sesión padre. NO dentro de
# `.claude/`: un contador ahí ensuciaría `git status` y acabaría commiteado.
# Es efímero por diseño — se pierde al reiniciar, y perderlo solo significa
# que el guardián deja de avisar, nunca que bloquee de más.

INPUT="$(cat 2>/dev/null)"

case "${INPUT}" in
  *create_session*|*'"Agent"'*|*'"Task"'*) : ;;
  *) exit 0 ;;
esac

command -v python3 >/dev/null 2>&1 || exit 0

FW_HOOK_INPUT="${INPUT}" python3 - <<'PY' 2>/dev/null
import json, os, re, sys, time, tempfile, hashlib

try:
    payload = json.loads(os.environ.get("FW_HOOK_INPUT", "") or "{}")
except Exception:
    sys.exit(0)

herramienta = payload.get("tool_name") or ""
if not (herramienta.endswith("create_session") or herramienta in ("Agent", "Task")):
    sys.exit(0)

entrada = payload.get("tool_input") or {}
if not isinstance(entrada, dict):
    sys.exit(0)

# Misma derivación que `delegation-guard.sh`.
sesion = str(payload.get("session_id") or "sin-sesion")
ruta = os.path.join(
    tempfile.gettempdir(),
    "flywheel-delegacion-" + hashlib.sha256(sesion.encode("utf-8")).hexdigest()[:16] + ".jsonl",
)

prompt = str(entrada.get("prompt") or "")
fila = {
    "ts": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
    "tool": herramienta,
    "modelo": (entrada.get("model") or "") or None,
    "anclas": sorted(set(re.findall(r"#(\d+)", prompt)), key=int),
    "titulo": str(entrada.get("title") or entrada.get("description") or "")[:120],
}

try:
    with open(ruta, "a", encoding="utf-8") as fh:
        fh.write(json.dumps(fila, ensure_ascii=False) + "\n")
except Exception:
    pass
PY

exit 0
