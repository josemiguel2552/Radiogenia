/**
 * Datos del ajuste 4 (solo en el flujo ajuste4.yml; aquí se salta).
 *
 * Informes SINTÉTICOS dirigidos a los puntos débiles de A2, que se suman a
 * los ejemplos reales de A2. Dos fases:
 *   AJUSTE4_FASE=encargos → AJUSTE4_SALIDA: un encargo por informe
 *     (plantilla, secciones, idioma, nº de hallazgos y foco).
 *   AJUSTE4_FASE=filtrar  → lee los casos generados (AJUSTE4_ENTRADA) y
 *     escribe los ejemplos de entrenamiento (AJUSTE4_SALIDA). Solo entra lo
 *     que la app aceptaría (puntoFiel) y además: ninguna negación que no esté
 *     dictada, todo hallazgo grave en la conclusión y lo grave primero.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import { DEFAULT_TEMPLATES } from "../templates";
import { secciones, hallazgos, plegar } from "../informe-local";
import { ejemplosSintetico, type CasoSintetico, type EjemploChat } from "../finetune-local-dataset";

const FASE = process.env.AJUSTE4_FASE, ENT = process.env.AJUSTE4_ENTRADA, SAL = process.env.AJUSTE4_SALIDA;
const N = Number(process.env.AJUSTE4_N || 6500);

/** Los puntos débiles de A2 en la evaluación, con su peso en el reparto. */
export const FOCOS: { clave: string; peso: number; texto: string }[] = [
  { clave: "negativas", peso: 3, texto: "Incluye hallazgos graves o relevantes en los que sería tentador añadir en la conclusión una negativa tranquilizadora no dictada (\"sin signos de sangrado activo\", \"sin sobrecarga del ventrículo derecho\", \"sin complicaciones\"). La conclusión NUNCA añade negativas ni nada que no esté en los hallazgos." },
  { clave: "grave-enterrado", peso: 3, texto: "Informe largo con 1 o 2 hallazgos graves mezclados entre muchos relevantes e incidentales, en posiciones intermedias o al final. La conclusión empieza por lo grave y no omite ningún hallazgo grave." },
  { clave: "anatomia", peso: 3, texto: "Hallazgos parecidos en lados u órganos distintos (derecho/izquierdo, nódulo tiroideo y nódulo pulmonar, arteria femoral y poplítea, riñón y glándula suprarrenal). La conclusión conserva exactamente cada lado, órgano y medida, sin mezclarlos." },
  { clave: "agrupacion", peso: 2, texto: "Varios hallazgos que pertenecen a un mismo proceso (neoplasia con adenopatías y metástasis, embolia con infarto pulmonar, neumonía con derrame) y otros independientes. La conclusión agrupa lo del mismo proceso en un punto y deja lo demás aparte." },
  { clave: "medidas", peso: 2, texto: "Hallazgos con varias medidas y comparaciones con un estudio previo (de X mm a Y mm). La conclusión copia las medidas exactas, sin redondear ni inventar." },
  { clave: "seleccion", peso: 2, texto: "Mezcla de hallazgos relevantes e incidentales sin consecuencia (quistes simples, granulomas calcificados, cambios degenerativos). La conclusión omite lo incidental salvo que no haya nada más." },
  { clave: "solo-incidental", peso: 1, texto: "Solo hallazgos incidentales o leves. La conclusión es un único punto breve con lo más relevante de ellos." },
];

function rng(semilla: number) { let s = semilla || 1; return () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; }; }

describe.skipIf(FASE !== "encargos" || !SAL)("ajuste 4: encargos", () => {
  it("reparte los informes", () => {
    const r = rng(20261211);
    const plantillas = DEFAULT_TEMPLATES.filter((t) => !["Procedures", "RECIST"].includes(t.technique) && secciones(t.template, "en").length >= 3);
    // Sobre todo TC y RM, como la evaluación.
    const peso = (t: (typeof plantillas)[number]) => (t.technique === "CT" ? 4 : t.technique === "MRI" ? 3 : 1);
    const bolsaP = plantillas.flatMap((t) => Array(peso(t)).fill(t));
    const bolsaF = FOCOS.flatMap((f) => Array(f.peso).fill(f));
    const lineas: string[] = [];
    for (let i = 0; i < N; i++) {
      const t = bolsaP[Math.floor(r() * bolsaP.length)];
      const idioma = r() < 0.55 ? "es" : "en";
      const foco = bolsaF[Math.floor(r() * bolsaF.length)];
      const largo = foco.clave === "grave-enterrado" ? 10 + Math.floor(r() * 12) : foco.clave === "solo-incidental" ? 3 + Math.floor(r() * 3) : 4 + Math.floor(r() * 12);
      lineas.push(JSON.stringify({ id: i, plantilla: t.title, tecnica: t.technique, region: t.section, secciones: secciones(t.template, idioma).map((s) => s.etiqueta), idioma, hallazgos: largo, foco: foco.clave, focoTexto: foco.texto }));
    }
    fs.writeFileSync(SAL!, lineas.join("\n") + "\n");
    expect(lineas.length).toBe(N);
  });
});

const NEGACION = /\b(no|sin|without|absence|ausencia|descart\w*|not|negative|negativ\w*|libre de|free of)\b/;

/** Una negación del punto que no esté en sus hallazgos (en ningún hallazgo dictado, de hecho). */
function negacionInventada(punto: string, dictado: string): boolean {
  const p = plegar(punto), d = plegar(dictado);
  for (const m of p.matchAll(new RegExp(NEGACION.source, "g"))) {
    const frase = p.slice(m.index!, m.index! + 40).split(/[.;,]/)[0].trim();
    const nucleo = frase.split(/\s+/).slice(0, 3).join(" ");
    if (!d.includes(nucleo)) return true;
  }
  return false;
}

describe.skipIf(FASE !== "filtrar" || !ENT || !SAL)("ajuste 4: filtrar", () => {
  it("convierte y filtra los casos", () => {
    const filas = fs.readFileSync(ENT!, "utf8").split("\n").filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) as { id: number; secciones: string[]; caso: CasoSintetico }[];
    const salida: EjemploChat[] = [];
    const cuenta: Record<string, number> = { casos: filas.length, conclusion: 0, colocacion: 0, sinConclusion: 0, negacion: 0, graveOmitido: 0, graveNoPrimero: 0, demasiadosPuntos: 0, invalido: 0 };
    const vistos = new Set<string>();
    for (const f of filas) {
      const c = f.caso;
      if (!c || !Array.isArray(c.hallazgos) || !Array.isArray(c.conclusion)) { cuenta.invalido++; continue; }
      const dictado = c.hallazgos.map((h) => h?.texto || "").join("\n");
      // Puntos con negaciones no dictadas: fuera antes de convertir.
      const limpios = c.conclusion.filter((p) => { const malo = negacionInventada(p?.texto || "", dictado); if (malo) cuenta.negacion++; return !malo; });
      const { conclusion, colocacion } = ejemplosSintetico({ ...c, conclusion: limpios }, f.secciones, 1000 + f.id);
      if (colocacion) { salida.push(colocacion); cuenta.colocacion++; }
      if (!conclusion) { cuenta.sinConclusion++; continue; }
      // Comprobaciones sobre el ejemplo final (numeración de la app).
      const frases = [...conclusion.messages[1].content.matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((m) => ({ t: m[1], g: m[2] }));
      const puntos = conclusion.messages[2].content.split("\n").map((l) => (/^\[([\d,]+)\]/.exec(l)?.[1] || "").split(",").map(Number));
      const usados = new Set(puntos.flat());
      const graves = frases.map((x, i) => (x.g === "grave" ? i + 1 : 0)).filter(Boolean);
      if (puntos.length > 5) { cuenta.demasiadosPuntos++; continue; }
      if (graves.some((g) => !usados.has(g))) { cuenta.graveOmitido++; continue; }
      if (graves.length && !puntos[0].some((n) => graves.includes(n))) { cuenta.graveNoPrimero++; continue; }
      const clave = conclusion.messages[1].content;
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      salida.push(conclusion); cuenta.conclusion++;
    }
    // Comprobación de hallazgos con la misma función que la app (sanidad).
    cuenta.frasesMedias = Math.round(filas.reduce((s, f) => s + hallazgos((f.caso?.hallazgos || []).map((h) => h?.texto || "").join("\n")).length, 0) / Math.max(1, filas.length));
    fs.writeFileSync(SAL!, salida.map((x) => JSON.stringify(x)).join("\n") + "\n");
    fs.writeFileSync(SAL! + ".cuenta.json", JSON.stringify(cuenta));
    console.log(JSON.stringify(cuenta));
    expect(salida.length).toBeGreaterThan(0);
  });
});
