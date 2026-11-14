"""Evaluación con RadGraph-XL de las conclusiones de los modelos locales.

Dos análisis, solo en los casos de evaluación en inglés (RadGraph-XL no lee español):

1. RadGraph F1 (simple, parcial y completa) entre la conclusión final de cada
   modelo y la conclusión original del radiólogo. Es la medida estándar de la
   literatura y no depende de nuestro emparejamiento automático.
2. Detector independiente de contenido no dictado: RadGraph-XL extrae las
   observaciones de la conclusión final y se comprueba si sus palabras
   aparecen en los hallazgos dictados. Las que no aparecen son candidatas a
   contenido no dictado detectadas por un sistema ajeno a nuestras reglas.
   La conclusión original del radiólogo se analiza igual, como control.

Entrada (JSON, generado en el flujo a partir de los datos cifrados):
  [{"linea": int, "hallazgos": [str], "referencia": str, "finales": {modelo: str}}]
Salida:
  - resumen agregado (solo cifras) por la salida estándar y en radgraph-resumen.json
  - detalle por caso con las palabras señaladas (texto clínico) en radgraph-detalle.json,
    que el flujo cifra antes de publicarlo.
"""
import json, re, sys, random
import numpy as np
from radgraph import RadGraph
from radgraph.rewards import compute_reward

MODELOS = ["base", "base-compacto", "ajuste1", "ajuste2", "ajuste2-puntuado", "base-27b", "base-compacto-27b", "ajuste1-27b", "ajuste-27b"]
NOMBRE = {"base": "9B-E", "base-compacto": "9B-C", "ajuste1": "9B-A1", "ajuste2": "9B-A2", "ajuste2-puntuado": "9B-A2P",
          "base-27b": "27B-E", "base-compacto-27b": "27B-C", "ajuste1-27b": "27B-A1", "ajuste-27b": "27B-A2", "radiologo": "Radiólogo (control)"}
VACIAS = set("the a an of and or in on with without to at for from by is are was were be been no not any there this that these those as into than more less mild moderate severe small large left right both".split())
B = 5000


def norm(w):
    w = re.sub(r"[^a-z0-9]", "", w.lower())
    for suf in ("ies", "es", "s"):
        if len(w) > 4 and w.endswith(suf):
            return w[: -len(suf)] + ("y" if suf == "ies" else "")
    return w


def palabras(t):
    return {norm(x) for x in re.split(r"\s+", t) if norm(x) and norm(x) not in VACIAS and len(norm(x)) > 2}


def no_dictadas(anot, hallazgos_txt):
    """Observaciones de la conclusión cuyas palabras de contenido no aparecen en los hallazgos."""
    base = palabras(hallazgos_txt)
    fuera = []
    for e in anot.get("entities", {}).values():
        if not e.get("label", "").startswith("Observation"):
            continue
        ws = palabras(e.get("tokens", ""))
        if ws and not (ws & base):
            fuera.append({"tokens": e["tokens"], "label": e["label"]})
    return fuera


def boot_media(x, seed=1):
    x = np.asarray(x, float)
    if not len(x):
        return (np.nan, np.nan)
    r = np.random.default_rng(seed)
    m = [x[r.integers(0, len(x), len(x))].mean() for _ in range(B)]
    return (float(np.percentile(m, 2.5)), float(np.percentile(m, 97.5)))


def clopper(k, n):
    from scipy.stats import beta
    return (0.0 if k == 0 else float(beta.ppf(.025, k, n - k + 1)), 1.0 if k == n else float(beta.ppf(.975, k + 1, n - k)))


def main(entrada, salida_resumen, salida_detalle):
    casos = json.load(open(entrada))
    rg = RadGraph(model_type="radgraph-xl")
    textos = []
    for c in casos:
        textos.append(c["referencia"]); textos.append("\n".join(c["hallazgos"]))
        textos += [t for t in c["finales"].values() if t]
    unicos = list(dict.fromkeys(t for t in textos if t.strip()))
    anot = {}
    for i in range(0, len(unicos), 16):
        lote = unicos[i:i + 16]
        r = rg(lote)
        for j, t in enumerate(lote):
            anot[t] = r[str(j)]
    print(f"textos anotados: {len(anot)}", file=sys.stderr)

    res, detalle, porcaso = {}, [], {}
    for m in MODELOS + ["radiologo"]:
        f1s, fuera_casos, n = [], [], 0
        for c in casos:
            hyp = c["referencia"] if m == "radiologo" else c["finales"].get(m, "")
            if not hyp.strip():
                continue
            n += 1
            if m != "radiologo":
                f1s.append(compute_reward(anot[hyp], anot[c["referencia"]], "all"))
                porcaso.setdefault(m, {})[c["linea"]] = f1s[-1][2]
            fuera = no_dictadas(anot[hyp], "\n".join(c["hallazgos"]))
            fuera_casos.append(1 if fuera else 0)
            if fuera:
                detalle.append({"linea": c["linea"], "modelo": NOMBRE[m], "observaciones": fuera})
        r = {"n": n}
        if f1s:
            for k, nom in enumerate(["simple", "parcial", "completa"]):
                v = [x[k] for x in f1s]
                r[f"f1_{nom}"] = float(np.mean(v)); r[f"f1_{nom}_ic"] = boot_media(v, k + 1)
            r["_f1_completa_por_caso"] = [x[2] for x in f1s]
        k = sum(fuera_casos)
        r["casos_no_dictado"] = k; r["casos_no_dictado_ic"] = clopper(k, n) if n else None
        res[m] = r

    # Diferencias emparejadas de RadGraph F1 (completa)
    def dif(a, b):
        comunes = sorted(set(porcaso[a]) & set(porcaso[b]))
        d = np.array([porcaso[b][k] - porcaso[a][k] for k in comunes]); rng = np.random.default_rng(7)
        bs = np.array([d[rng.integers(0, len(d), len(d))].mean() for _ in range(B)])
        return {"dif": float(d.mean()), "ic": (float(np.percentile(bs, 2.5)), float(np.percentile(bs, 97.5))), "n": len(comunes), "p": float(min(1, 2 * min((bs <= 0).mean(), (bs >= 0).mean())))}
    comps = {f"{NOMBRE[b]} - {NOMBRE[a]}": dif(a, b) for a, b in [("base-compacto", "ajuste2"), ("base", "ajuste2"), ("base-compacto-27b", "ajuste-27b"), ("ajuste2", "ajuste-27b")]}

    for r in res.values():
        r.pop("_f1_completa_por_caso", None)
    resumen = {"casos_ingles": len(casos), "por_modelo": {NOMBRE[k]: v for k, v in res.items()}, "comparaciones_f1_completa": comps}
    json.dump(resumen, open(salida_resumen, "w"), ensure_ascii=False, indent=1)
    json.dump(detalle, open(salida_detalle, "w"), ensure_ascii=False)
    print(json.dumps(resumen, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:4])
