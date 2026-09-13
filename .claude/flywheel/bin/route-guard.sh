#!/usr/bin/env bash
# flywheel — PreToolUse hook: no se abre trabajo delegado sin ELEGIR su tier.
#
# El plan de un reparto trae una columna `Route` (<modelo>/<esfuerzo>) por
# tarea, y `route-tiers.txt` es su autoridad. Pero crear una sesión hija o un
# subagente SIN pasar `model` hereda en silencio el de la sesión que llama: si
# esa es Opus, cinco jobs enrutados a Sonnet corren en Opus y nadie se entera
# hasta la factura. Pasó el 2026-09-13 con los Jobs 1-5 de overlay-config-mode.
#
# Contrato: este hook NO decide el tier — lo decide quien lee el plan. Solo
# impide que la elección se SALTE, devolviendo `ask` para que la decisión pase
# por una confirmación en vez de por un default invisible. Nunca `deny`:
# heredar es legítimo cuando es deliberado (un job cuyo paso más arriesgado es
# `opus/high` quiere Opus), y un `deny` obligaría a rodearlo.
#
# Fail-open en todo lo demás: sin python3, con JSON ilegible o con una
# herramienta que no sea de las dos, no imprime nada y sale 0 (flujo normal).

# Drena stdin (la entrada del hook es JSON: {"tool_name":…, "tool_input":{…}}).
INPUT="$(cat 2>/dev/null)"

# Pre-filtro barato: este hook solo mira dos herramientas.
case "${INPUT}" in
  *create_session*|*'"Agent"'*|*'"Task"'*) : ;;
  *) exit 0 ;;
esac

command -v python3 >/dev/null 2>&1 || exit 0

FW_HOOK_INPUT="${INPUT}" python3 - <<'PY' 2>/dev/null
import json, os, sys

try:
    payload = json.loads(os.environ.get("FW_HOOK_INPUT", "") or "{}")
except Exception:
    sys.exit(0)

herramienta = payload.get("tool_name") or ""
entrada = payload.get("tool_input") or {}
if not isinstance(entrada, dict):
    sys.exit(0)

es_sesion = herramienta.endswith("create_session")
es_subagente = herramienta in ("Agent", "Task")
if not (es_sesion or es_subagente):
    sys.exit(0)

# `model` vacío cuenta como ausente: heredaría igual.
modelo = (entrada.get("model") or "").strip()

# El esfuerzo no es un parámetro de ninguna de las dos herramientas: se
# transmite diciéndoselo al hijo (que luego hace `/model <tier> <effort>`).
# Así que se busca en el texto que SÍ viaja. Heurístico a propósito: basta
# nombrar el tier o la columna para que el guardián se aparte.
texto = " ".join(
    str(entrada.get(clave) or "")
    for clave in ("prompt", "append_system_prompt", "description")
).lower()
tiene_esfuerzo = any(p in texto for p in ("effort", "esfuerzo", "route", "/model", "tier"))

faltan = []
if not modelo:
    faltan.append("`model`")
if not tiene_esfuerzo:
    faltan.append("el esfuerzo")

if not faltan:
    sys.exit(0)

que = "una sesión paralela" if es_sesion else "un subagente"
porque = (
    "Sin `model`, el hijo HEREDA el de esta sesión en silencio — que es como "
    "cinco jobs enrutados a sonnet acabaron corriendo en opus. "
    if not modelo else
    "El esfuerzo no es parámetro de esta herramienta: si no se lo dices al "
    "hijo, se queda con el suyo por defecto y la columna `Route` no se cumple. "
)
razon = (
    f"Vas a abrir {que} sin haber elegido {' ni '.join(faltan)}. "
    + porque +
    "Mira la columna `Route` del plan (<modelo>/<esfuerzo>; los tiers los fija "
    "`.claude/flywheel/bin/route-tiers.txt`): `model` va como parámetro y el "
    "esfuerzo, en el prompt del hijo. "
    "Heredar es válido si es deliberado: entonces dilo y sigue."
)

print(json.dumps({
    "hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "ask",
        "permissionDecisionReason": razon,
    }
}))
PY

exit 0
