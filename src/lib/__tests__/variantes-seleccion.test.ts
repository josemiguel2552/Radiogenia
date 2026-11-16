/**
 * Variantes de selección para la conclusión, sin volver a preguntar al modelo
 * (solo en el flujo variantes-seleccion.yml; aquí se salta). Parte de las
 * respuestas guardadas de 9B-A2 con el orden original y con el orden canónico
 * y combina sus selecciones o aplica reglas. Solo escribe cifras.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import { leerConclusion, ordenCanonico, deshacerOrden } from "../informe-ia-local";
import { gravedad } from "../informe-local";

const DATOS = process.env.VAR_DATOS, ORIG = process.env.VAR_ORIG, CANON = process.env.VAR_CANON, SAL = process.env.VAR_SALIDA;
const REALES = Number(process.env.VAR_REALES || 183);

type Sel = Set<number>;
const leer = (f: string) => new Map(fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => { const x = JSON.parse(l); return [x.linea as number, x.respuesta as string]; }));

describe.skipIf(!DATOS || !ORIG || !CANON || !SAL)("variantes de selección", () => {
  it("calcula las métricas de cada variante", () => {
    const todos = fs.readFileSync(DATOS!, "utf8").split("\n").filter(Boolean).map((l, i) => ({ ...(JSON.parse(l) as { messages: { content: string }[] }), linea: i }));
    const conc = todos.filter((e) => e.messages[1].content.includes("CONCLUSIÓN:"));
    const rO = leer(ORIG!), rC = leer(CANON!);
    const frasesConc = (u: string) => [...u.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
    const clave = (xs: string[]) => [...xs].sort().join("\u0001");
    const reales = conc.filter((e) => e.linea < REALES).map((e) => ({ linea: e.linea, frases: frasesConc(e.messages[1].content) }));
    const parejaDe = (fr: string[]) => {
      const k = clave(fr);
      for (const r of reales) {
        if (clave(r.frases) === k) return r.linea;
        if (r.frases.length < fr.length && r.frases.every((f) => fr.includes(f))) return r.linea;
      }
      return null;
    };
    const VARIANTES: Record<string, (o: Sel, c: Sel, g: number[]) => Sel> = {
      "Original (9B-A2 del artículo)": (o) => o,
      "Canónico (app actual)": (_, c) => c,
      "Unión original+canónico": (o, c) => new Set([...o, ...c]),
      "Intersección + graves": (o, c, g) => new Set([...[...o].filter((i) => c.has(i)), ...g.flatMap((x, i) => (x === 0 ? [i] : []))]),
      "Canónico + graves": (_, c, g) => new Set([...c, ...g.flatMap((x, i) => (x === 0 ? [i] : []))]),
      "Canónico − incidentales": (_, c, g) => { const no = [...c].filter((i) => g[i] !== 2); return new Set(no.length ? no : [...c]); },
      "Canónico + graves − incidentales": (_, c, g) => { const s = new Set([...c, ...g.flatMap((x, i) => (x === 0 ? [i] : []))]); const no = [...s].filter((i) => g[i] !== 2); return new Set(no.length ? no : [...s]); },
      "Unión + graves − incidentales": (o, c, g) => { const s = new Set([...o, ...c, ...g.flatMap((x, i) => (x === 0 ? [i] : []))]); const no = [...s].filter((i) => g[i] !== 2); return new Set(no.length ? no : [...s]); },
    };
    const porCaso: Record<string, Record<string, number | null>[]> = {};
    const seleccion: Record<string, Map<number, Set<string>>> = {};
    for (const v of Object.keys(VARIANTES)) { porCaso[v] = []; seleccion[v] = new Map(); }
    const frasesDe = new Map<number, string[]>();
    const variaciones: { linea: number; pareja: number }[] = [];
    let sinRespuesta = 0;
    for (const e of conc) {
      if (!rO.has(e.linea) || !rC.has(e.linea)) { sinRespuesta++; continue; }
      const frases = frasesConc(e.messages[1].content);
      const etiqueta = [...e.messages[1].content.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. .* \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
      const g = frases.map((f) => gravedad(f));
      const o = new Set(leerConclusion(rO.get(e.linea)!, frases.length).flatMap((p) => p.grupo));
      const orden = ordenCanonico(frases);
      const c = new Set(deshacerOrden(leerConclusion(rC.get(e.linea)!, frases.length), orden).flatMap((p) => p.grupo));
      const oro = new Set(leerConclusion(e.messages[2].content, frases.length).flatMap((p) => p.grupo));
      const peso = (i: number) => (etiqueta[i] === "grave" ? 3 : etiqueta[i] === "relevante" ? 2 : 1);
      frasesDe.set(e.linea, frases);
      const real = e.linea < REALES;
      if (!real) { const p = parejaDe(frases); if (p !== null) variaciones.push({ linea: e.linea, pareja: p }); }
      for (const [v, fn] of Object.entries(VARIANTES)) {
        const P = fn(o, c, g);
        seleccion[v].set(e.linea, new Set([...P].map((i) => frases[i])));
        if (!real) continue;
        const inter = [...P].filter((i) => oro.has(i)).length;
        const prec = P.size ? inter / P.size : (oro.size ? 0 : 1), rec = oro.size ? inter / oro.size : 1;
        const pesoO = [...oro].reduce((s, i) => s + peso(i), 0);
        const graveOro = [...oro].filter((i) => etiqueta[i] === "grave");
        const incNoOro = frases.map((_, i) => i).filter((i) => etiqueta[i] === "incidental" && !oro.has(i));
        porCaso[v].push({
          linea: e.linea,
          seleccionF1: prec + rec ? (2 * prec * rec) / (prec + rec) : 0, precision: prec, exhaustividad: rec,
          exhaustividadPonderada: pesoO ? [...oro].filter((i) => P.has(i)).reduce((s, i) => s + peso(i), 0) / pesoO : 1,
          omisionGrave: graveOro.length ? (graveOro.some((i) => !P.has(i)) ? 1 : 0) : null,
          incidentalesIncluidos: incNoOro.length ? incNoOro.filter((i) => P.has(i)).length / incNoOro.length : null,
          puntos: P.size,
        });
      }
    }
    for (const v of Object.keys(VARIANTES)) {
      for (const { linea, pareja } of variaciones) {
        const orig = seleccion[v].get(pareja), varia = seleccion[v].get(linea);
        if (!orig || !varia) continue;
        const textos = new Set(frasesDe.get(pareja) || []);
        porCaso[v].push({ linea, consistencia: clave([...varia].filter((t) => textos.has(t))) === clave([...orig]) ? 1 : 0 });
      }
    }
    fs.writeFileSync(SAL!, JSON.stringify({ sinRespuesta, variaciones: variaciones.length, porCaso }));
    expect(Object.keys(porCaso).length).toBeGreaterThan(0);
  });
});
