/**
 * Radiogen Bot en la versión instalada: búsqueda + respuesta comprobada.
 *
 * En la nube, el bot recibe la base de conocimiento ENTERA (≈106.000
 * caracteres, ≈30.000 tokens) en cada pregunta. El modelo del ordenador
 * admite 8.192: no cabía, y el bot no funcionaba. Aquí la base se trocea por
 * temas, se buscan los trozos relevantes para la pregunta (BM25 con
 * sinónimos clínicos) y solo esos se le pasan al modelo.
 *
 * Y como un modelo pequeño puede inventar umbrales o plazos, la respuesta se
 * comprueba: si trae una cifra que no está en los trozos recuperados, no se
 * muestra, y en su lugar va el texto de la guía tal cual. Si nada es
 * relevante, se dice que no hay información en vez de improvisar.
 */

import { plegar } from "./informe-local";

export interface Trozo { id: number; titulo: string; texto: string }

/** Trocea la base: bloques separados por línea en blanco y líneas de recomendación. */
export function trocear(base: string, maxChars = 1400): Trozo[] {
  const trozos: Trozo[] = [];
  const bloques = base.split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  for (const bloque of bloques) {
    const lineas = bloque.split("\n");
    // El índice de temas es una lista enorme de nombres: no sirve como respuesta.
    if (/^=== (INDEX|END INDEX|RADIOLOGY CALCULATOR|CLINICAL RECOMMENDATIONS)/.test(lineas[0]) && lineas.length <= 3) continue;
    if (/INDEX OF AVAILABLE TOPICS/.test(bloque)) continue;
    // Las recomendaciones son una por línea: cada una, su trozo.
    const deRecomendacion = lineas.filter((l) => /^\[/.test(l));
    if (deRecomendacion.length >= lineas.length / 2) {
      for (const l of deRecomendacion) {
        const m = /^\[([^\]]+)\]\s*\(([^)]*)\)\s*([^:]+):/.exec(l);
        trozos.push({ id: trozos.length, titulo: m ? `${m[1]} — ${m[3].trim()}` : l.slice(0, 60), texto: l });
      }
      continue;
    }
    const titulo = lineas[0].replace(/[:=]+\s*$/, "").replace(/^=+\s*/, "").trim().slice(0, 100);
    let actual: string[] = [];
    const cerrar = () => { if (actual.length) trozos.push({ id: trozos.length, titulo, texto: actual.join("\n") }); actual = []; };
    for (const l of lineas) {
      if (actual.join("\n").length + l.length > maxChars) { cerrar(); actual.push(`${lineas[0]} (cont.)`); }
      actual.push(l);
    }
    cerrar();
  }
  return trozos;
}

/** Sinónimos clínicos (es/en/pt → términos de la base). Ampliables. */
const SINONIMOS: [RegExp, string][] = [
  [/\b(nodulo|nodule) pulmonar|lung nodule|nodulo pulmonar/, "fleischner lung nodule nodulo pulmonar bts lung-rads"],
  [/subsolid|vidrio|ground.?glass|vidro|part.?solid|semisolid/, "subsolid ground glass part-solid subsolido vidrio deslustrado"],
  [/quiste pancrea|cisto pancrea|pancreatic cyst|ipmn|mucinos|wirsung/, "pancreatic cystic lesion fukuoka worrisome features high-risk stigmata ipmn"],
  [/higad|figado|hepat|liver/, "liver incidentals li-rads hemangioma fnh adenoma hepatic"],
  [/rinon|rim|renal|bosniak|kidney/, "bosniak renal cyst kidney renal incidentals"],
  [/tiroid|thyroid|tireoid/, "ti-rads thyroid incidentals thyroid volume tiroides"],
  [/mama|breast|bi.?rads/, "bi-rads breast density breast screening mama"],
  [/prostat/, "pi-rads prostate volume psa"],
  [/aort|aneurism|disec|dissec/, "aortic diameters aneurysm stanford debakey aorta"],
  [/ovari|anex|adnex|o.?rads/, "o-rads ovarian incidentals adnexal"],
  [/suprarren|adrenal|lavado|washout|lavagem/, "adrenal washout adrenal incidentals apw rpw"],
  [/\btep\b|embolia|embolism|\bpe\b/, "wells pe pulmonary embolism"],
  [/\btvp\b|trombosis venosa|dvt|trombose/, "wells dvt deep vein thrombosis"],
  [/apendic|append/, "alvarado appendicitis"],
  [/colecist|cholecyst|vesicul/, "tokyo cholecystitis gallbladder polyps"],
  [/\btce\b|traumatismo craneal|head (trauma|injury)|trauma cran/, "canadian ct head rule pecarn"],
  [/cervical|c.?spine|nexus/, "canadian c-spine nexus cervical spine"],
  [/sincope|syncope|desmay/, "sf syncope rule chess"],
  [/dolor toracic|chest pain|dor torac|infarto/, "heart score chest pain"],
  [/rodilla|menisc|knee|joelho|cruzado/, "mri knee meniscus ligament"],
  [/hombro|shoulder|ombro|manguito|rotator/, "mri shoulder rotator cuff on-track off-track glenoid"],
  [/ictus|stroke|avc|aspects/, "aspects vascular territories stroke"],
  [/sustancia blanca|fazekas|white matter/, "fazekas white matter"],
  [/estenosis (de )?canal|spinal stenosis|foramin/, "spinal canal stenosis foraminal stenosis"],
  [/coronar|cad.?rads/, "cad-rads coronary"],
  [/cardi|corazon|heart mri|t1 mapping/, "cardiac mri t1 t2 mapping ecv"],
  [/divertic/, "diverticulitis management"],
  [/vertebral fract|fractura vertebral|genant/, "vertebral fractures genant"],
  [/duplica|doubling|vdt/, "nodule doubling time vdt"],
  [/carot|nascet/, "nascet carotid stenosis"],
  [/estadi|staging|tnm/, "tnm staging"],
  [/volumen|volume/, "volume formula ellipsoid"],
];

const VACIAS = new Set("el la los las un una unos unas de del al y o en con sin por para que se es son esta este como cual cuales cuando donde mas menos muy the of and or in on with without for to is are a an what which how when do does qué cómo cuál o a os as um uma de do da dos das em com sem para que é".split(" "));

export function terminos(t: string): string[] {
  return plegar(t).split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !VACIAS.has(w)).map((w) => (w.length > 6 ? w.slice(0, 6) : w));
}

export function expandir(pregunta: string): string {
  const p = plegar(pregunta);
  return [pregunta, ...SINONIMOS.filter(([re]) => re.test(p)).map(([, s]) => s)].join(" ");
}

export interface Indice { trozos: Trozo[]; df: Map<string, number>; tf: Map<string, number>[]; largo: number[]; medio: number }

export function indexar(trozos: Trozo[]): Indice {
  const df = new Map<string, number>();
  const tf = trozos.map((t) => {
    const m = new Map<string, number>();
    for (const w of terminos(`${t.titulo} ${t.titulo} ${t.texto}`)) m.set(w, (m.get(w) || 0) + 1);
    for (const w of m.keys()) df.set(w, (df.get(w) || 0) + 1);
    return m;
  });
  const largo = tf.map((m) => [...m.values()].reduce((a, b) => a + b, 0));
  return { trozos, df, tf, largo, medio: largo.reduce((a, b) => a + b, 0) / (largo.length || 1) };
}

/** BM25 (k1 1,2; b 0,75). */
export function buscar(ix: Indice, pregunta: string, k = 5): { trozo: Trozo; puntos: number }[] {
  const q = [...new Set(terminos(expandir(pregunta)))];
  const N = ix.trozos.length;
  const res = ix.trozos.map((trozo, i) => {
    let s = 0;
    for (const w of q) {
      const f = ix.tf[i].get(w);
      if (!f) continue;
      const idf = Math.log(1 + (N - (ix.df.get(w) || 0) + 0.5) / ((ix.df.get(w) || 0) + 0.5));
      s += idf * ((f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (ix.largo[i] / ix.medio))));
    }
    return { trozo, puntos: s };
  });
  return res.filter((r) => r.puntos > 0).sort((a, b) => b.puntos - a.puntos).slice(0, k);
}

/**
 * Cifras con unidad de la respuesta ("4 meses", "15 mm", "10 %") que no
 * aparecen, con esa misma unidad, en los fragmentos ni en la pregunta. Los
 * rangos cuentan por sus extremos ("6-12 meses" respalda "6" y "12 meses").
 */
const UNIDAD = "(mm|cm|ml|cc|meses|mes|months?|anos|years?|semanas|weeks?|dias|days?|%|uh|hu|ng|gy|puntos|points?)";
function pares(t: string): Set<string> {
  const x = plegar(t).replace(/,/g, ".").replace(/(\d)\s*(?:-|–|a|to)\s*(\d)/g, "$1 $2");
  const out = new Set<string>();
  const re = new RegExp(`(\\d+(?:\\.\\d+)?)((?:\\s+\\d+(?:\\.\\d+)?)*)\\s*${UNIDAD}(?![a-z])`, "g");
  let m: RegExpExecArray | null;
  while ((m = re.exec(x))) {
    const unidad = m[3].replace(/^(mes|months?)$/, "meses").replace(/^(years?|anos)$/, "anos").replace(/^(weeks?|semanas)$/, "semanas").replace(/^(days?|dias)$/, "dias").replace(/^hu$/, "uh").replace(/^cc$/, "ml").replace(/^points?$/, "puntos");
    for (const n of [m[1], ...m[2].trim().split(/\s+/).filter(Boolean)]) out.add(`${Number(n)} ${unidad}`);
  }
  return out;
}
export function cifrasSinRespaldo(respuesta: string, trozos: Trozo[], pregunta = ""): string[] {
  const fuente = pares(trozos.map((t) => t.texto).join(" ") + " " + pregunta);
  return [...pares(respuesta)].filter((p) => !fuente.has(p));
}

const SISTEMA: Record<string, string> = {
  es: "Eres Radiogen Bot, un asistente de consulta para radiólogos. Responde SOLO con la información de los FRAGMENTOS de guías que se te dan, citando la fuente en negrita al principio (p. ej. «**Según Fleischner 2017:**»). No uses conocimiento externo ni inventes cifras, umbrales ni plazos. Si los fragmentos no responden a la pregunta, dilo claramente. Respuesta breve, con viñetas «- » si hay varios criterios. Responde en español.",
  en: "You are Radiogen Bot, a reference assistant for radiologists. Answer ONLY with the information in the guideline EXCERPTS provided, citing the source in bold at the start (e.g. \"**According to Fleischner 2017:**\"). Do not use outside knowledge or invent numbers, thresholds or intervals. If the excerpts do not answer the question, say so clearly. Keep it brief, with \"- \" bullets for several criteria. Answer in English.",
  pt: "Você é o Radiogen Bot, um assistente de consulta para radiologistas. Responda SOMENTE com a informação dos TRECHOS de diretrizes fornecidos, citando a fonte em negrito no início (ex.: «**Segundo Fleischner 2017:**»). Não use conhecimento externo nem invente números, limiares ou prazos. Se os trechos não respondem à pergunta, diga claramente. Resposta breve, com marcadores «- » se houver vários critérios. Responda em português.",
};

export function promptBot(pregunta: string, historial: string, trozos: Trozo[], lang: string): { system: string; user: string } {
  const frag = trozos.map((t, i) => `[${i + 1}] ${t.titulo}\n${t.texto}`).join("\n\n");
  return {
    system: SISTEMA[lang] || SISTEMA.es,
    user: `${historial ? `CONVERSACIÓN PREVIA:\n${historial}\n\n` : ""}FRAGMENTOS:\n${frag}\n\nPREGUNTA: ${pregunta}`,
  };
}

export const SIN_INFORMACION: Record<string, string> = {
  es: "No encuentro información sobre eso en la base de conocimiento de la aplicación. Puedes pegar el texto de tu guía clínica en la sección de Recomendaciones para consultarla.",
  en: "I can't find information about that in the app's knowledge base. You can paste your clinical guideline's text in the Recommendations section to consult it.",
  pt: "Não encontro informação sobre isso na base de conhecimento do aplicativo. Você pode colar o texto da sua diretriz clínica na seção de Recomendações para consultá-la.",
};
export const TEXTO_GUIA: Record<string, string> = {
  es: "Resumen no oficial de la guía (consulta el documento original):",
  en: "Unofficial guideline summary (consult the original document):",
  pt: "Resumo não oficial da diretriz (consulte o documento original):",
};
