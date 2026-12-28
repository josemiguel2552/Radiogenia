/**
 * Qué hallazgos pone el radiólogo en la conclusión según su etiqueta, en los
 * datos de ENTRENAMIENTO de A2 (nunca en los de evaluación). Solo en el flujo
 * etiquetas-gravedad.yml. Imprime recuentos por raíz de palabra con al menos
 * MIN hallazgos distintos: ninguna frase, ningún caso.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { gravedad, plegar } from "../informe-local";

const DATOS = process.env.ETIQUETAS_DATOS, MIN = 25;

describe.skipIf(!DATOS)("etiquetas frente a la selección del radiólogo", () => {
  it("recuento", () => {
    const vistos = new Set<string>();
    const total = [0, 0, 0], dentro = [0, 0, 0], primero = [0, 0, 0];
    const raiz: Record<string, { n: number; si: number; pri: number }>[] = [{}, {}, {}];
    let casos = 0;
    for (const l of readFileSync(DATOS!, "utf8").split("\n").filter(Boolean)) {
      const m = JSON.parse(l).messages as { content: string }[];
      if (!m[1]?.content.includes("HALLAZGOS:\n") || !m[2]) continue;
      const fs = [...m[1].content.matchAll(/^\d+\. (.*) \[(?:grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
      const clave = [...fs].sort().join("|");
      if (fs.length < 3 || vistos.has(clave)) continue;   // sin las copias reordenadas
      vistos.add(clave); casos++;
      const grupos = [...m[2].content.matchAll(/^\[([\d,\s]+)\]/gm)].map((x) => x[1].split(",").map((n) => Number(n) - 1));
      const en = new Set(grupos.flat()), pri = new Set(grupos[0] ?? []);
      fs.forEach((f, i) => {
        const g = gravedad(f);
        total[g]++; if (en.has(i)) dentro[g]++; if (pri.has(i)) primero[g]++;
        for (const w of new Set(plegar(f).split(/[^a-z]+/).filter((x) => x.length >= 5).map((x) => x.slice(0, 8)))) {
          const r = (raiz[g][w] ||= { n: 0, si: 0, pri: 0 }); r.n++; if (en.has(i)) r.si++; if (pri.has(i)) r.pri++;
        }
      });
    }
    const pct = (a: number, b: number) => Math.round((100 * a) / Math.max(1, b));
    console.log(`CASOS ${casos}`);
    ["grave", "relevante", "incidental"].forEach((n, g) => console.log(`TOTAL ${n}: ${total[g]} · en conclusión ${pct(dentro[g], total[g])} % · primer punto ${pct(primero[g], total[g])} %`));
    raiz.forEach((r, g) => {
      const xs = Object.entries(r).filter(([, v]) => v.n >= MIN);
      const fila = (ys: typeof xs) => ys.map(([w, v]) => `${w}(${v.n}:${pct(v.si, v.n)}/${pct(v.pri, v.n)})`).join(" ");
      xs.sort((a, b) => b[1].si / b[1].n - a[1].si / a[1].n);
      console.log(`G${g} MAS ${fila(xs.slice(0, 70))}`);
      console.log(`G${g} MENOS ${fila(xs.slice(-60).reverse())}`);
    });
    expect(casos).toBeGreaterThan(0);
  });
});
