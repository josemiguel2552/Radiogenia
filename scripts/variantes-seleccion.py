"""Resumen de las variantes de selección frente a «Canónico (app actual)»: media, IC y diferencia emparejada."""
import json, sys, random
d = json.load(open(sys.argv[1])); pc = d["porCaso"]; REF = "Canónico (app actual)"; B = 5000
MET = [("seleccionF1", "Selección F1 ↑", 1), ("precision", "Precisión ↑", 1), ("exhaustividad", "Exhaustividad ↑", 1),
       ("exhaustividadPonderada", "Exhaustividad ponderada ↑", 1), ("omisionGrave", "Omisión grave ↓", 100),
       ("incidentalesIncluidos", "Incidentales incluidos ↓", 100), ("puntos", "Hallazgos por conclusión", 1), ("consistencia", "Misma selección ante variaciones ↑", 100)]
def vals(v, m): return {r["linea"]: r[m] for r in pc[v] if r.get(m) is not None}
def boot(xs, seed):
    r = random.Random(seed); n = len(xs); ms = sorted(sum(xs[r.randrange(n)] for _ in range(n)) / n for _ in range(B)); return ms[int(.025 * B)], ms[int(.975 * B)]
print(f"Casos sin respuesta en alguna versión: {d['sinRespuesta']} · variaciones emparejadas: {d['variaciones']}\n")
for m, nombre, k in MET:
    print(f"### {nombre}\n\n| Variante | Media (IC 95 %) | Diferencia frente a canónico (IC 95 %) | p |\n|---|---|---|---|")
    ref = vals(REF, m)
    for v in pc:
        a = vals(v, m); xs = list(a.values())
        if not xs: continue
        lo, hi = boot(xs, 1); med = sum(xs) / len(xs)
        comunes = sorted(set(a) & set(ref)); dif = [a[i] - ref[i] for i in comunes]
        if v == REF or not any(dif): txt, p = "—", "—"
        else:
            dl, dh = boot(dif, 7); r = random.Random(7); n = len(dif)
            bs = [sum(dif[r.randrange(n)] for _ in range(n)) / n for _ in range(B)]
            p = f"{min(1, 2 * min(sum(b <= 0 for b in bs), sum(b >= 0 for b in bs)) / B):.3f}"
            txt = f"{k*sum(dif)/n:+.3f} ({k*dl:+.3f} a {k*dh:+.3f})"
        print(f"| {v} | {k*med:.3f} ({k*lo:.3f}–{k*hi:.3f}) | {txt} | {p} |")
    print()
