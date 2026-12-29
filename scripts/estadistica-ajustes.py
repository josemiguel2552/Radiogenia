#!/usr/bin/env python3
"""Estadística de la comparación de modelos locales.

Lee resultado-<config>.jsonl (una fila numérica por caso, sin texto) de las
cuatro configuraciones y escribe:
  - resumen.md: tablas para el artículo (también al resumen del flujo);
  - resumen.json: todas las cifras.

Sin dependencias: corre en cualquier runner.
  * Media e IC 95 % por bootstrap (10.000 réplicas, semilla fija).
  * Comparaciones emparejadas por caso entre cada par de configuraciones:
    diferencia media e IC 95 % por bootstrap; p por bootstrap (continuas) o
    McNemar exacto (binarias); tamaño del efecto (dz de Cohen o razón de
    discordantes); corrección de Holm por familia (principales/secundarias).
"""
import json, math, random, sys, glob, os
from itertools import combinations

ORDEN = ["base", "base-compacto", "ajuste1", "ajuste2", "base-27b", "base-compacto-27b", "ajuste1-27b", "ajuste-27b", "ajuste2-puntuado", "ajuste3", "ajuste3r", "ajuste2-canonico", "medgemma2-e", "medgemma2-c", "medgemma2-a2", "medgemma2-a2-2ep", "ajuste4", "referencia", "reglas", "revision", "dirigida", "etiquetas", "estricta", "filtrada", "breve"]
CONFIGS = ORDEN[:4]  # se ajusta en main() a las configuraciones presentes
PRINCIPALES = [("conclusion", "exhaustividadPonderada"), ("conclusion", "casoConAlucinacion"),
               ("conclusion", "alucinacionFinal"), ("colocacion", "colocacionAcierto")]
SECUNDARIAS = [("conclusion", m) for m in [
    "formato", "seleccionF1", "precision", "exhaustividad", "coincidenciaExacta", "inclusionIncidentales",
    "omisionTasa", "omisionGrave", "omisionGraveCorregida", "exhaustividadPonderada521", "agrupacionF1", "ari", "primerPuntoCorrecto", "kendallTau",
    "falloCompuesto", "puntosModelo", "diferenciaPuntos", "palabrasPorPunto", "rougeL", "chrF", "puntosFieles", "alucinacionPuntos",
    "alucinacionMedida", "alucinacionInterpretacion", "indiceInvalido", "intervencionSalvaguardas",
    "consistencia", "distractorIncluido", "segundos", "tokens"]] + [("colocacion", m) for m in [
    "colocacionSinRespuesta", "errorRegionVecina", "errorRegionLejana", "segundos", "tokens"]]
BINARIAS = {"falloCompuesto", "formato", "coincidenciaExacta", "omisionGrave", "omisionGraveCorregida", "primerPuntoCorrecto", "casoConAlucinacion",
            "alucinacionMedida", "alucinacionInterpretacion", "indiceInvalido", "alucinacionFinal",
            "intervencionSalvaguardas", "consistencia", "distractorIncluido"}
# Para el sentido de "mejor": en estas, menos es mejor.
MENOS_ES_MEJOR = {"falloCompuesto", "inclusionIncidentales", "omisionTasa", "omisionGrave", "omisionGraveCorregida", "alucinacionPuntos", "casoConAlucinacion",
                  "alucinacionMedida", "alucinacionInterpretacion", "indiceInvalido", "alucinacionFinal",
                  "intervencionSalvaguardas", "distractorIncluido", "colocacionSinRespuesta", "errorRegionVecina",
                  "errorRegionLejana", "segundos", "tokens"}
B = 10000

def media_ic(xs, semilla=1):
    xs = [x for x in xs if x is not None]
    if not xs: return None
    rnd = random.Random(semilla)
    m = sum(xs) / len(xs)
    medias = sorted(sum(xs[rnd.randrange(len(xs))] for _ in xs) / len(xs) for _ in range(B))
    return {"media": m, "ic95": [medias[int(0.025 * B)], medias[int(0.975 * B) - 1]], "n": len(xs)}

def mcnemar(a, b):
    """p exacta (binomial) de McNemar sobre pares binarios."""
    b10 = sum(1 for x, y in zip(a, b) if x == 1 and y == 0)
    b01 = sum(1 for x, y in zip(a, b) if x == 0 and y == 1)
    n = b10 + b01
    if n == 0: return 1.0, b10, b01
    k = min(b10, b01)
    p = 2 * sum(math.comb(n, i) for i in range(k + 1)) / 2 ** n
    return min(1.0, p), b10, b01

def emparejada(a, b, binaria, semilla=7):
    d = [y - x for x, y in zip(a, b)]
    if not d: return None
    rnd = random.Random(semilla)
    md = sum(d) / len(d)
    boots = sorted(sum(d[rnd.randrange(len(d))] for _ in d) / len(d) for _ in range(B))
    ic = [boots[int(0.025 * B)], boots[int(0.975 * B) - 1]]
    if binaria:
        p, b10, b01 = mcnemar(a, b)
        efecto = {"discordantes_a_mejor": b10, "discordantes_b_mejor": b01,
                  "razon_discordantes": (b01 / b10) if b10 else None}
    else:
        frac = sum(1 for x in boots if (x <= 0 if md > 0 else x >= 0)) / B
        p = min(1.0, 2 * frac) if md != 0 else 1.0
        sd = math.sqrt(sum((x - md) ** 2 for x in d) / (len(d) - 1)) if len(d) > 1 else 0
        efecto = {"dz_cohen": (md / sd) if sd else None}
    return {"diferencia": md, "ic95": ic, "p": p, "n": len(d), **efecto}

def holm(pruebas):
    orden = sorted(range(len(pruebas)), key=lambda i: pruebas[i]["p"])
    m, maximo = len(pruebas), 0
    for rango, i in enumerate(orden):
        maximo = max(maximo, min(1.0, (m - rango) * pruebas[i]["p"]))
        pruebas[i]["p_holm"] = maximo

def main(carpeta):
    filas = []
    for f in glob.glob(os.path.join(carpeta, "resultado-*.jsonl")):
        filas += [json.loads(l) for l in open(f) if l.strip()]
    # Fallo compuesto: sin conclusión válida o con contenido no dictado en el
    # informe final. Un caso sin salida no cuenta como éxito de seguridad.
    for r in filas:
        if r["tarea"] == "conclusion" and r.get("formato") is not None:
            r["falloCompuesto"] = 1 if r["formato"] == 0 or r.get("alucinacionFinal") == 1 else 0
    # Casos reales de evaluación casi idénticos a uno de entrenamiento
    # (≥80 % de frases iguales): análisis de sensibilidad sin ellos.
    dup_f = os.path.join(carpeta, "casi-duplicados.json")
    dups = set(json.load(open(dup_f))) if os.path.exists(dup_f) else set()
    global CONFIGS
    presentes = {r["config"] for r in filas}
    CONFIGS = [c for c in ORDEN if c in presentes] + sorted(presentes - set(ORDEN))
    por = {(r["config"], r["tarea"], r["linea"]): r for r in filas}
    subgrupos = {
        "todos": lambda r: True, "reales": lambda r: r["real"], "sinteticos": lambda r: not r["real"],
        "espanol": lambda r: r.get("idioma") == "es", "ingles": lambda r: r.get("idioma") == "en",
        "complejidad 1-4": lambda r: r.get("complejidad") == "1-4", "complejidad 5-8": lambda r: r.get("complejidad") == "5-8",
        "complejidad 9+": lambda r: r.get("complejidad") == "9+",
        "reales espanol": lambda r: r["real"] and r.get("idioma") == "es",
        "reales ingles": lambda r: r["real"] and r.get("idioma") == "en",
        "reales sin casi duplicados": lambda r: r["real"] and r["linea"] not in dups,
        "variacion orden": lambda r: r.get("tipoVariacion") == "orden",
        "variacion distractores": lambda r: r.get("tipoVariacion") == "distractores",
    }
    salida = {"metricas": {}, "comparaciones": {}, "regiones": {}}
    for tarea, metrica in PRINCIPALES + SECUNDARIAS:
        for c in CONFIGS:
            for sg, f in subgrupos.items():
                xs = [r.get(metrica) for r in filas if r["config"] == c and r["tarea"] == tarea and f(r)]
                salida["metricas"].setdefault(f"{tarea}.{metrica}", {}).setdefault(c, {})[sg] = media_ic(xs)
    # Colocación por región (aciertos/total agregados)
    for c in CONFIGS:
        reg = {}
        for r in filas:
            if r["config"] == c and r["tarea"] == "colocacion":
                for k, (ok, n) in r.get("porRegion", {}).items():
                    reg.setdefault(k, [0, 0]); reg[k][0] += ok; reg[k][1] += n
        # IC por bootstrap de informes (las frases de un informe no son independientes).
        casos = [r.get("porRegion", {}) for r in filas if r["config"] == c and r["tarea"] == "colocacion"]
        rnd = random.Random(3)
        ics = {}
        for k in reg:
            vals = [(pr[k][0], pr[k][1]) for pr in casos if k in pr]
            bs = []
            for _ in range(2000):
                m = [vals[rnd.randrange(len(vals))] for _ in vals]
                t = sum(x[1] for x in m); bs.append(sum(x[0] for x in m) / t if t else 0)
            bs.sort(); ics[k] = [bs[50], bs[1949]], len(vals)
        salida["regiones"][c] = {k: {"acierto": ok / n if n else None, "frases": n, "ic95": ics[k][0], "informes": ics[k][1]} for k, (ok, n) in sorted(reg.items())}
    # Comparaciones emparejadas (casos reales y todos)
    for familia, lista in (("principales", PRINCIPALES), ("secundarias", SECUNDARIAS)):
        for sg in ("reales", "todos") + (("reales sin casi duplicados",) if familia == "principales" else ()):
            pruebas = []
            for tarea, metrica in lista:
                for a, b in combinations(CONFIGS, 2):
                    lineas = sorted({k[2] for k in por if k[0] == a and k[1] == tarea} & {k[2] for k in por if k[0] == b and k[1] == tarea})
                    pares = [(por[(a, tarea, l)].get(metrica), por[(b, tarea, l)].get(metrica)) for l in lineas
                             if subgrupos[sg](por[(a, tarea, l)])]
                    pares = [(x, y) for x, y in pares if x is not None and y is not None]
                    if not pares: continue
                    res = emparejada([x for x, _ in pares], [y for _, y in pares], metrica in BINARIAS)
                    res.update({"metrica": f"{tarea}.{metrica}", "a": a, "b": b})
                    pruebas.append(res)
            holm(pruebas) if pruebas else None
            salida["comparaciones"][f"{familia}.{sg}"] = pruebas
    json.dump(salida, open(os.path.join(carpeta, "resumen.json"), "w"), ensure_ascii=False, indent=1)

    def fmt(x, pct=False):
        if not x: return "–"
        m, (lo, hi) = x["media"], x["ic95"]
        return f"{m*100:.1f} % ({lo*100:.1f}–{hi*100:.1f})" if pct else f"{m:.2f} ({lo:.2f}–{hi:.2f})"
    pct = lambda m: m in BINARIAS or m in {"omisionTasa", "colocacionAcierto", "colocacionSinRespuesta", "errorRegionVecina", "errorRegionLejana", "inclusionIncidentales", "alucinacionPuntos", "puntosFieles"}
    md = ["# Comparación de modelos locales", ""]
    for titulo, lista in (("Métricas principales", PRINCIPALES), ("Métricas secundarias", SECUNDARIAS)):
        for sg in ("reales", "sinteticos", "todos"):
            md += [f"## {titulo} — casos {sg}", "", "| métrica | " + " | ".join(CONFIGS) + " |", "|---" * (len(CONFIGS) + 1) + "|"]
            for tarea, m in lista:
                vals = salida["metricas"][f"{tarea}.{m}"]
                md.append(f"| {tarea}.{m}{' ↓' if m in MENOS_ES_MEJOR else ''} | " + " | ".join(fmt(vals[c][sg], pct(m)) for c in CONFIGS) + " |")
            md.append("")
    md += ["## Subgrupos (métricas principales)", ""]
    for tarea, m in PRINCIPALES:
        md += [f"### {tarea}.{m}", "", "| subgrupo | " + " | ".join(CONFIGS) + " |", "|---" * (len(CONFIGS) + 1) + "|"]
        for sg in subgrupos:
            md.append(f"| {sg} | " + " | ".join(fmt(salida["metricas"][f"{tarea}.{m}"][c][sg], pct(m)) for c in CONFIGS) + " |")
        md.append("")
    md += ["## Colocación por región anatómica (acierto, casos todos)", "", "| región | " + " | ".join(CONFIGS) + " |", "|---" * (len(CONFIGS) + 1) + "|"]
    regiones = sorted({k for c in CONFIGS for k in salida["regiones"].get(c, {})})
    for rg in regiones:
        md.append(f"| {rg} | " + " | ".join(
            (f"{salida['regiones'][c][rg]['acierto']*100:.1f} % (n={salida['regiones'][c][rg]['frases']})" if rg in salida["regiones"].get(c, {}) and salida["regiones"][c][rg]["acierto"] is not None else "–") for c in CONFIGS) + " |")
    md.append("")
    for clave in ("principales.reales", "secundarias.reales"):
        md += [f"## Comparaciones emparejadas — {clave}", "", "| métrica | a | b | diferencia (b−a) | IC 95 % | p | p Holm | efecto |", "|---|---|---|---|---|---|---|---|"]
        for t in salida["comparaciones"].get(clave, []):
            ef = f"dz={t['dz_cohen']:.2f}" if t.get("dz_cohen") is not None else (f"discordantes {t.get('discordantes_a_mejor')}/{t.get('discordantes_b_mejor')}" if "discordantes_a_mejor" in t else "–")
            md.append(f"| {t['metrica']} | {t['a']} | {t['b']} | {t['diferencia']:+.3f} | {t['ic95'][0]:+.3f} a {t['ic95'][1]:+.3f} | {t['p']:.4f} | {t['p_holm']:.4f} | {ef} |")
        md.append("")
    open(os.path.join(carpeta, "resumen.md"), "w").write("\n".join(md))

if __name__ == "__main__":
    main(sys.argv[1] if len(sys.argv) > 1 else ".")
