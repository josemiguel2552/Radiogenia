"""Tabla de cada configuración frente a sí misma con orden canónico (solo cifras)."""
import json, glob, os, sys
M = [("consistencia", "todos", "Misma selección ante variaciones"), ("seleccionF1", "reales", "Selección F1"),
     ("exhaustividadPonderada", "reales", "Exhaustividad ponderada"), ("casoConAlucinacion", "reales", "Respuesta no fiel"),
     ("omisionGrave", "reales", "Omisión grave"), ("primerPuntoCorrecto", "reales", "Primer punto correcto"),
     ("agrupacionF1", "reales", "Agrupación F1"), ("alucinacionFinal", "reales", "No dictado tras reglas")]
print("| Configuración | " + " | ".join(n for _, _, n in M) + " |")
print("|---" * (len(M) + 1) + "|")
for f in sorted(glob.glob(os.path.join(sys.argv[1], "canon-resumen-*.json"))):
    cfg = os.path.basename(f)[len("canon-resumen-"):-5]; d = json.load(open(f)); celdas = []
    for m, sg, _ in M:
        v = d["metricas"].get("conclusion." + m, {}); a = (v.get(cfg) or {}).get(sg); b = (v.get(cfg + "-canon") or {}).get(sg)
        comp = [t for k, ts in d["comparaciones"].items() if k.endswith("." + sg) and "sin casi" not in k for t in ts if t["metrica"] == "conclusion." + m]
        p = f"; p={comp[0]['p']:.3f}" if comp else ""
        celdas.append(f"{a['media']:.3f}→{b['media']:.3f}{p}" if a and b else "–")
    print(f"| {cfg} | " + " | ".join(celdas) + " |")
