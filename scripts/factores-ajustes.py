#!/usr/bin/env python3
"""Efecto de las instrucciones, el ajuste fino y el tamaño del modelo.

Lee resultado-<config>.jsonl (cifras por caso, sin texto) de las 8
configuraciones y estima, en los casos reales, el efecto de cada factor
sobre los desenlaces principales, teniendo en cuenta que todas las
configuraciones responden a los mismos casos:
  * binarios: GEE logística, conglomerado = caso, correlación intercambiable;
  * continuos: modelo lineal mixto con intercepto aleatorio por caso.
Factores: tamaño (9B/27B), ajuste (ninguno/a1/a2, con interacción con el
tamaño) e instrucciones con ejemplos (solo existen en los modelos sin
ajustar). Escribe factores.json.
"""
import json, glob, os, sys, warnings
import numpy as np, pandas as pd
import statsmodels.api as sm, statsmodels.formula.api as smf
warnings.filterwarnings("ignore")

MAPA = {
    "base": ("9B", "ninguno", 1), "base-compacto": ("9B", "ninguno", 0), "ajuste1": ("9B", "a1", 0), "ajuste2": ("9B", "a2", 0),
    "base-27b": ("27B", "ninguno", 1), "base-compacto-27b": ("27B", "ninguno", 0), "ajuste1-27b": ("27B", "a1", 0), "ajuste-27b": ("27B", "a2", 0),
}
DESENLACES = [("conclusion", "casoConAlucinacion", "bin"), ("conclusion", "exhaustividadPonderada", "cont"),
              ("colocacion", "colocacionAcierto", "cont"), ("conclusion", "agrupacionF1", "cont"),
              ("conclusion", "seleccionF1", "cont"), ("conclusion", "alucinacionInterpretacion", "bin")]

def main(carpeta):
    filas = []
    for f in glob.glob(os.path.join(carpeta, "resultado-*.jsonl")):
        for l in open(f):
            r = json.loads(l)
            if r["config"] in MAPA and r.get("real"):
                t, a, e = MAPA[r["config"]]
                filas.append({**r, "tam": t, "ajuste": a, "ejemplos": e})
    df = pd.DataFrame(filas)
    out = {"configs": sorted(df.config.unique().tolist()), "efectos": {}}
    tamanos = df.tam.nunique()
    for tarea, m, tipo in DESENLACES:
        d = df[(df.tarea == tarea) & df[m].notna()].copy()
        if d.empty: continue
        d["y"] = d[m].astype(float); d["caso"] = d.linea.astype(str)
        d["tam"] = pd.Categorical(d.tam, ["9B", "27B"]); d["ajuste"] = pd.Categorical(d.ajuste, ["ninguno", "a1", "a2"])
        formula = "y ~ C(ajuste) + ejemplos" + (" + C(tam) + C(tam):C(ajuste) + C(tam):ejemplos" if tamanos > 1 else "")
        try:
            if tipo == "bin":
                res = smf.gee(formula, "caso", d, family=sm.families.Binomial(), cov_struct=sm.cov_struct.Exchangeable()).fit()
                ef = {k: {"OR": float(np.exp(v)), "ic95": [float(np.exp(a)), float(np.exp(b))], "p": float(res.pvalues[k])}
                      for k, v, (a, b) in zip(res.params.index, res.params, res.conf_int().values) if k != "Intercept"}
            else:
                res = smf.mixedlm(formula, d, groups=d["caso"]).fit(reml=True)
                ef = {k: {"coef": float(v), "ic95": [float(a), float(b)], "p": float(res.pvalues[k])}
                      for k, v, (a, b) in zip(res.params.index, res.params, res.conf_int().values) if k not in ("Intercept", "Group Var")}
            out["efectos"][f"{tarea}.{m}"] = {"tipo": tipo, "formula": formula, "n_obs": int(len(d)), "n_casos": int(d.caso.nunique()), "efectos": ef}
        except Exception as e:
            out["efectos"][f"{tarea}.{m}"] = {"error": str(e)}
    # Holm sobre todos los términos de todos los desenlaces (una sola familia).
    # La interpretación no dictada tiene separación completa (sin eventos en los
    # ajustados): sus estimaciones no son válidas y quedan fuera de la familia.
    pr = [(k, t, e["p"]) for k, v in out["efectos"].items() if k != "conclusion.alucinacionInterpretacion" for t, e in v.get("efectos", {}).items() if e.get("p") is not None and not np.isnan(e["p"])]
    pr.sort(key=lambda x: x[2]); m = len(pr); mx = 0
    for i, (k, t, pv) in enumerate(pr):
        mx = max(mx, min(1.0, (m - i) * pv)); out["efectos"][k]["efectos"][t]["p_holm"] = mx
    out["holm_m"] = m
    json.dump(out, open(os.path.join(carpeta, "factores.json"), "w"), indent=1, ensure_ascii=False)
    for k, v in out["efectos"].items():
        print(k, v.get("error") or {kk: {x: (round(y, 3) if isinstance(y, float) else y) for x, y in vv.items() if x != "ic95"} for kk, vv in v["efectos"].items()})

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
