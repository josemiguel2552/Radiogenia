"""Junta los resúmenes de MedHal de cada fuente y calcula las comparaciones (McNemar exacto)."""
import json, glob, sys
from scipy.stats import binomtest

partes = [json.load(open(f)) for f in sorted(glob.glob(sys.argv[1] + "/medhal-resumen-*.json"))]
por, casos = {}, {}
for p in partes:
    por.update(p["por_modelo"]); casos.update(p.get("casos_por_fuente", {}))
out = {"casos_ingles": partes[0]["casos_ingles"] if partes else 0, "modelo_detector": partes[0]["modelo_detector"] if partes else "",
       "por_modelo": por, "comparaciones_casos_marcados": {}}
for a, b in [("9B-C", "9B-A2"), ("9B-E", "9B-A2"), ("27B-C", "27B-A2"), ("9B-A2", "27B-A2"), ("9B-A2", "Radiólogo (control)")]:
    if a not in casos or b not in casos: continue
    comunes = sorted(set(casos[a]) & set(casos[b]))
    n01 = sum(1 for k in comunes if casos[a][k] and not casos[b][k]); n10 = sum(1 for k in comunes if casos[b][k] and not casos[a][k])
    out["comparaciones_casos_marcados"][f"{a} vs {b}"] = {"casos": len(comunes), "solo_primero": n01, "solo_segundo": n10,
                                                          "p": float(binomtest(n01, n01 + n10, .5).pvalue) if n01 + n10 else 1.0}
json.dump(out, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
print(json.dumps(out, ensure_ascii=False, indent=1))
