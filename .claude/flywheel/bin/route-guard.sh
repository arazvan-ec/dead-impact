#!/usr/bin/env bash
# flywheel — PreToolUse hook: no se abre trabajo delegado a ciegas.
#
# Dos familias de check, porque delegar mal cuesta de dos maneras distintas:
# el TIER equivocado se paga en factura, y el CONTEXTO equivocado se paga en
# que el hijo gasta su ventana averiguando lo que ya se sabía. `CLAUDE.md`
# §Prompts de job lo dice desde el principio —«la sesión gasta su contexto
# implementando, no averiguando cómo está el repo»— y hasta ahora no lo
# comprobaba nada.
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

# --- contexto ---------------------------------------------------------
# Solo tienen sentido si se le manda trabajo: una sesión sin prompt es una
# sesión en blanco que el owner va a dirigir a mano.
prompt = str(entrada.get("prompt") or "")
avisos = []
if prompt.strip():
    # Ancla: algo a lo que agarrarse que sea FUENTE, no parafrasis — un issue,
    # una URL o una ruta. Sin ancla el hijo adivina o pregunta, y preguntar
    # desde una sesion hija lanzada por API no tiene canal de vuelta.
    import re
    tiene_ancla = bool(
        re.search(r"#\d+", prompt)
        or "http" in prompt
        or re.search(r"[\w./-]+\.(md|js|json|sh|py|ts)\b", prompt)
        or re.search(r"\b(src|test|docs|assets)/", prompt)
    )
    if not tiene_ancla:
        avisos.append(
            "no lleva ANCLA (un issue, una URL o una ruta): sin una fuente que "
            "leer, el hijo adivina — y una sesión hija no tiene canal de vuelta "
            "para preguntar"
        )
    # Una copia pegada del contrato diverge en cuanto se edite la fuente. Es la
    # misma regla que el repo aplica a specs, planes y prompts de job.
    if len(prompt) > 8000:
        avisos.append(
            f"son {len(prompt)} caracteres: eso parece el contrato PEGADO, no un "
            "puntero a él — y una copia diverge en cuanto se edite la fuente"
        )

if not faltan and not avisos:
    sys.exit(0)

que = "una sesión paralela" if es_sesion else "un subagente"
partes = [f"Vas a abrir {que} y falta decidir algo."]

if faltan:
    porque = (
        "Sin `model`, el hijo HEREDA el de esta sesión en silencio — que es "
        "como cinco jobs enrutados a sonnet acabaron corriendo en opus. "
        if not modelo else
        "El esfuerzo no es parámetro de esta herramienta: si no se lo dices "
        "al hijo, se queda con el suyo y la columna `Route` no se cumple. "
    )
    partes.append(
        f"TIER — no has elegido {' ni '.join(faltan)}. " + porque +
        "Los tiers los fija `.claude/flywheel/bin/route-tiers.txt`; `model` va "
        "como parámetro y el esfuerzo, en el prompt del hijo."
    )

for aviso in avisos:
    partes.append(f"CONTEXTO — el prompt {aviso}.")

partes.append(
    "Lo que hace que un contexto sea el justo, en este orden: (1) ANCLA, el "
    "puntero a su contrato — nunca una copia; (2) DELTA, lo que ha cambiado "
    "desde que ese contrato se escribió y él no puede saber; (3) COLISIONES, "
    "quién más corre a la vez y qué ficheros no son suyos; (4) TRAMPAS, lo que "
    "el trabajo de aguas arriba ya aprendió y él repetiría. "
    "Todo esto es válido si es deliberado: entonces dilo y sigue."
)
razon = " ".join(partes)

print(json.dumps({
    "hookSpecificOutput": {
        "hookEventName": "PreToolUse",
        "permissionDecision": "ask",
        "permissionDecisionReason": razon,
    }
}))
PY

exit 0
