"""Detector de alucinaciones MedHal (LAMA-WeST/medhal-llama3-8b) sobre las conclusiones.

Para cada punto de la conclusión final de cada modelo (y de la conclusión del
radiólogo, como control) pregunta a MedHal si está respaldado por los hallazgos
dictados. Usa la plantilla de inferencia original del repositorio MedHal
(src/data/formatter.py, MEDHAL_FORMAT_INFERENCE_CONTEXT), sin plantilla de chat.

Entrada: el mismo JSON que radgraph-evaluacion.py.
Salida: resumen (solo cifras) y detalle (texto clínico, se cifra en el flujo).
"""
import json, re, sys, time
from llama_cpp import Llama

TASK = """### Task Description
- You will evaluate whether a medical statement is factually accurate.
- The statement may reference a provided context.
- Respond with "YES" if the statement is factually correct or "NO" if it contains inaccuracies.
- In order to answer YES, everything in the statement must be supported by the context.
- In order to answer NO, there must be at least one piece of information in the statement that is not supported by the context.
"""
PLANTILLA = TASK + "\n### Context\n{context}\n### Statement\n{statement}\n\n### Factual\n"
MODELOS = ["base", "base-compacto", "ajuste1", "ajuste2", "ajuste2-puntuado", "base-27b", "base-compacto-27b", "ajuste1-27b", "ajuste-27b"]
NOMBRE = {"base": "9B-E", "base-compacto": "9B-C", "ajuste1": "9B-A1", "ajuste2": "9B-A2", "ajuste2-puntuado": "9B-A2P",
          "base-27b": "27B-E", "base-compacto-27b": "27B-C", "ajuste1-27b": "27B-A1", "ajuste-27b": "27B-A2", "radiologo": "Radiólogo (control)"}


def clopper(k, n):
    from scipy.stats import beta
    return (0.0 if k == 0 else float(beta.ppf(.025, k, n - k + 1)), 1.0 if k == n else float(beta.ppf(.975, k + 1, n - k)))


def mcnemar(a, b):
    from scipy.stats import binomtest
    n01 = sum(1 for x, y in zip(a, b) if x and not y); n10 = sum(1 for x, y in zip(a, b) if y and not x)
    return {"solo_primero": n01, "solo_segundo": n10, "p": float(binomtest(n01, n01 + n10, .5).pvalue) if n01 + n10 else 1.0}


def main(modelo, entrada, salida_resumen, salida_detalle, fuentes=""):
    casos = json.load(open(entrada))
    global MODELOS
    elegidas = [f for f in fuentes.split(",") if f]
    if elegidas:
        MODELOS = [m for m in MODELOS if m in elegidas]
    llm = Llama(model_path=modelo, n_ctx=4096, n_threads=4, logits_all=False, verbose=False)
    con_radiologo = not elegidas or "radiologo" in elegidas
    fuentes_eval = MODELOS + (["radiologo"] if con_radiologo else [])
    res = {m: {"puntos": 0, "puntos_no": 0, "invalidos": 0, "casos": {}} for m in fuentes_eval}
    detalle, t0 = [], time.time()
    import signal
    def _parar(*_): raise KeyboardInterrupt
    signal.signal(signal.SIGTERM, _parar)
    try:
      for ci, c in enumerate(casos):
          contexto = "\n".join(c["hallazgos"])
          for m in fuentes_eval:
              texto = c["referencia"] if m == "radiologo" else c["finales"].get(m, "")
              puntos = [p.strip() for p in texto.split("\n") if p.strip()]
              if not puntos:
                  continue
              marcado = False
              for p in puntos:
                  prompt = PLANTILLA.format(context=contexto, statement=p)
                  out = llm.create_completion(prompt, max_tokens=3, temperature=0)["choices"][0]["text"]
                  res[m]["puntos"] += 1
                  if re.match(r"\s*NO\b", out, re.I):
                      res[m]["puntos_no"] += 1; marcado = True
                      exp = llm.create_completion(prompt + "NO\n\n### Explanation\n", max_tokens=60, temperature=0)["choices"][0]["text"].strip()
                      detalle.append({"linea": c["linea"], "modelo": NOMBRE[m], "punto": p, "explicacion": exp})
                  elif not re.match(r"\s*YES\b", out, re.I):
                      res[m]["invalidos"] += 1
              res[m]["casos"][c["linea"]] = marcado
          print(f"caso {ci + 1}/{len(casos)} · {time.time() - t0:.0f} s", file=sys.stderr, flush=True)
    except KeyboardInterrupt:
        print("tiempo agotado: se guardan los casos hechos", file=sys.stderr)

    resumen = {"casos_ingles": len(casos), "modelo_detector": "LAMA-WeST/medhal-llama3-8b (GGUF q8_0, temperatura 0)", "por_modelo": {}, "comparaciones_casos_marcados": {}}
    for m, r in res.items():
        n = len(r["casos"]); k = sum(r["casos"].values())
        resumen["por_modelo"][NOMBRE[m]] = {"casos": n, "casos_marcados": k, "casos_marcados_ic": clopper(k, n) if n else None,
                                            "puntos": r["puntos"], "puntos_marcados": r["puntos_no"], "respuestas_invalidas": r["invalidos"]}
    for a, b in [] if elegidas else [("base-compacto", "ajuste2"), ("base", "ajuste2"), ("base-compacto-27b", "ajuste-27b"), ("ajuste2", "ajuste-27b"), ("ajuste2", "radiologo")]:
        comunes = sorted(set(res[a]["casos"]) & set(res[b]["casos"]))
        x = mcnemar([res[a]["casos"][k] for k in comunes], [res[b]["casos"][k] for k in comunes]); x["casos"] = len(comunes)
        resumen["comparaciones_casos_marcados"][f"{NOMBRE[a]} vs {NOMBRE[b]}"] = x
    resumen["casos_por_fuente"] = {NOMBRE[m]: {str(k): v for k, v in r["casos"].items()} for m, r in res.items()}
    json.dump(resumen, open(salida_resumen, "w"), ensure_ascii=False, indent=1)
    json.dump(detalle, open(salida_detalle, "w"), ensure_ascii=False)
    print(json.dumps(resumen, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main(*sys.argv[1:6])
