/**
 * Trazabilidad dictado ↔ informe en la versión descargable, sin modelo.
 *
 * En la nube la hace un modelo porque allí el informe se redacta de nuevo.
 * Aquí las frases del dictado van casi literales a su sección, así que
 * basta con compararlas: milisegundos, sin memoria y sin hacer esperar a
 * la conclusión.
 */
import { esNormalidad, medidas, nucleo, partirFrases, plegar } from "./informe-local";

export interface Traza {
  mappings: { dictation_fragment: string; section: string; matched: boolean }[];
  unmatched: { dictation_fragment: string; reason: string }[];
  hallucinations: { findings_fragment: string; section: string; reason: string }[];
}

const MOTIVOS = {
  es: ["no aparece en los hallazgos", "no está en el dictado"],
  en: ["not in the findings", "not in the dictation"],
  pt: ["não aparece nos achados", "não está no ditado"],
};

const palabras = (t: string) => new Set(plegar(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 || /\d/.test(w)).map((w) => w.slice(0, 7)));
const llano = (t: string) => plegar(t).replace(/[^a-z0-9]+/g, " ").trim();
/** Qué parte de las palabras de `a` está en `b`. */
const parte = (a: Set<string>, b: Set<string>) => (a.size ? [...a].filter((w) => b.has(w)).length / a.size : 0);

export function trazaLocal(dictado: string, informe: string, lang = "es"): Traza {
  const [falta, sobra] = MOTIVOS[lang.slice(0, 2) as keyof typeof MOTIVOS] ?? MOTIVOS.es;
  // Las líneas del informe: "Hígado: …"; una línea que solo es título da nombre a las siguientes.
  let seccion = "";
  const frases = informe.split("\n").flatMap((l) => {
    const m = /^\s*\**([^:.\n]{2,60}?)\**:\**\s*(.*)$/.exec(l);
    if (m) seccion = m[1].trim();
    return partirFrases(m ? m[2] : l).map((texto) => ({ texto, seccion, llano: ` ${llano(texto)} `, pal: palabras(texto), med: medidas(texto) }));
  });
  const dictadas = partirFrases(dictado)
    .map((t) => t.replace(/^[^:.\n]{2,60}:\s*/, "") || t)
    .filter((t) => llano(t).length > 2)
    .map((texto) => ({ texto, pal: palabras(texto), med: medidas(texto), llano: llano(texto) }));

  const traza: Traza = { mappings: [], unmatched: [], hallucinations: [] };
  const usadas = new Set<number>();
  for (const d of dictadas) {
    let mejor = -1, nota = 0;
    frases.forEach((f, i) => {
      const n = f.llano.includes(` ${d.llano} `) ? 2 : d.med.every((m) => f.med.includes(m)) ? parte(d.pal, f.pal) : 0;
      if (n > nota) { nota = n; mejor = i; }
    });
    if (mejor >= 0 && nota >= 0.6) {
      usadas.add(mejor);
      traza.mappings.push({ dictation_fragment: d.texto, section: frases[mejor].seccion, matched: true });
    } else traza.unmatched.push({ dictation_fragment: d.texto, reason: falta });
  }
  // Lo que el informe dice y nadie dictó: solo lo patológico o con medida;
  // las frases de normalidad de la plantilla son lo esperado.
  const todo = palabras(dictado), medidasDictadas = medidas(dictado);
  frases.forEach((f, i) => {
    if (usadas.has(i)) return;
    const medidaNueva = f.med.some((m) => !medidasDictadas.includes(m));
    if (medidaNueva || (!esNormalidad(f.texto) && nucleo(f.texto) && parte(f.pal, todo) < 0.6)) {
      traza.hallucinations.push({ findings_fragment: f.texto, section: f.seccion, reason: sobra });
    }
  });
  return traza;
}
