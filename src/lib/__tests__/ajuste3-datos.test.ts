/**
 * Genera los datos del ajuste 3 (solo en el flujo ajuste3.yml; aquí se salta).
 * A partir del fichero de entrenamiento de A2, añade a cada ejemplo de
 * conclusión y de colocación N copias con los hallazgos (y las secciones) en
 * otro orden y la respuesta renumerada, con las mismas funciones que
 * construyeron A2. Los ejemplos de dictado quedan igual. Solo imprime cifras.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import { variarOrdenConclusion, variarColocacion, type EjemploChat } from "../finetune-local-dataset";

const ENT = process.env.AJUSTE3_ENTRADA, SAL = process.env.AJUSTE3_SALIDA, N = Number(process.env.AJUSTE3_COPIAS || 2);

describe.skipIf(!ENT || !SAL)("datos del ajuste 3", () => {
  it("añade copias reordenadas", () => {
    const L: EjemploChat[] = fs.readFileSync(ENT!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
    const vistos = new Set(L.map((x) => JSON.stringify(x.messages)));
    const salida: EjemploChat[] = [...L];
    const cuenta = { conclusion: 0, colocacion: 0, otros: 0, copias_conclusion: 0, copias_colocacion: 0, repetidas: 0, fallos: 0 };
    L.forEach((e, i) => {
      const u = e.messages[1]?.content || "";
      const tipo = u.includes("CONCLUSIÓN:") && u.includes("HALLAZGOS:\n") ? "conclusion" : u.includes("SECCIONES:\n") && u.includes("FRASES:\n") ? "colocacion" : "otros";
      cuenta[tipo]++;
      if (tipo === "otros") return;
      for (let k = 1, hechas = 0; hechas < N && k <= N * 4; k++) {
        let v: EjemploChat | null = null;
        try { v = tipo === "conclusion" ? variarOrdenConclusion(e, 7919 * (i + 1) + 104729 * k) : variarColocacion(e, 7919 * (i + 1) + 104729 * k); } catch { cuenta.fallos++; break; }
        if (!v) break;
        const clave = JSON.stringify(v.messages);
        if (vistos.has(clave)) { cuenta.repetidas++; continue; }
        vistos.add(clave); salida.push(v); hechas++;
        cuenta[tipo === "conclusion" ? "copias_conclusion" : "copias_colocacion"]++;
      }
    });
    // Barajar para que las copias no queden juntas al final.
    let s = 12345; const r = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
    for (let i = salida.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [salida[i], salida[j]] = [salida[j], salida[i]]; }
    fs.writeFileSync(SAL!, salida.map((x) => JSON.stringify(x)).join("\n") + "\n");
    fs.writeFileSync(SAL! + ".cuenta.json", JSON.stringify({ entrada: L.length, salida: salida.length, ...cuenta }));
    expect(salida.length).toBeGreaterThan(L.length);
  });
});
