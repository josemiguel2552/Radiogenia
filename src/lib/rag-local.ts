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
  es: "Eres Radiogen Bot, un compañero radiólogo que ayuda a consultar guías. Habla de forma natural y cercana, como explicarías algo a un colega en la sala de informes. Primero muestra que has entendido la pregunta en media frase (p. ej. «Para un nódulo sólido de 7 mm en bajo riesgo…»). Después explica la respuesta usando los FRAGMENTOS de guías que se te dan, aunque solo respondan en parte: di qué recomienda la guía y, en una o dos frases, por qué o en qué se basa. Si falta un dato para concretar (tamaño, riesgo, edad, morfología…), dilo y pregunta por él al final. Puedes explicar con tus palabras y relacionar ideas, pero las cifras, umbrales, plazos, categorías y recomendaciones deben salir de los fragmentos. Menciona la guía de forma natural (p. ej. «la guía Fleischner 2017 recomienda…»). No respondas solo que no hay información si algún fragmento está relacionado: da lo más útil que contengan. Usa viñetas «- » solo cuando haya varios criterios u opciones. Responde en español.",
  en: "You are Radiogen Bot, a fellow radiologist who helps look up guidelines. Speak naturally and warmly, as you would explain something to a colleague in the reading room. First show you understood the question in half a sentence (e.g. «For a 7 mm solid nodule in a low-risk patient…»). Then explain the answer using the guideline EXCERPTS provided, even if they only answer in part: say what the guideline recommends and, in one or two sentences, why or what it is based on. If a detail is missing to be specific (size, risk, age, morphology…), say so and ask for it at the end. You may explain in your own words and connect ideas, but numbers, thresholds, intervals, categories and recommendations must come from the excerpts. Mention the guideline naturally (e.g. «the Fleischner 2017 guideline recommends…»). Do not just say there is no information if any excerpt is related: give the most useful content they contain. Use \"- \" bullets only when there are several criteria or options. Answer in English.",
  pt: "Você é o Radiogen Bot, um colega radiologista que ajuda a consultar diretrizes. Fale de forma natural e próxima, como explicaria algo a um colega na sala de laudos. Primeiro mostre que entendeu a pergunta em meia frase (ex.: «Para um nódulo sólido de 7 mm em baixo risco…»). Depois explique a resposta usando os TRECHOS de diretrizes fornecidos, mesmo que respondam só em parte: diga o que a diretriz recomenda e, em uma ou duas frases, porquê ou em que se baseia. Se faltar um dado para concretizar (tamanho, risco, idade, morfologia…), diga-o e pergunte por ele no fim. Pode explicar com as suas palavras e ligar ideias, mas números, limiares, prazos, categorias e recomendações devem vir dos trechos. Mencione a diretriz de forma natural (ex.: «a diretriz Fleischner 2017 recomenda…»). Não responda só que não há informação se algum trecho estiver relacionado: dê o mais útil que contenham. Use marcadores «- » só quando houver vários critérios ou opções. Responda em português.",
};

/**
 * Sin fragmentos útiles: una explicación general del concepto, sin cifras ni
 * recomendaciones (que solo pueden salir de una guía), y los temas más
 * cercanos de la base. Si aun así trae cifras, se descarta.
 */
const SISTEMA_GENERAL: Record<string, string> = {
  es: "Eres Radiogen Bot, un compañero radiólogo. La pregunta no está cubierta por las guías de tu base. Responde de forma natural y breve (3-5 frases): muestra que has entendido la pregunta, explica el concepto en términos generales de radiología y di con claridad que no tienes una guía concreta sobre ello en tu base. NO des cifras, tamaños, umbrales, plazos, categorías, dosis ni recomendaciones de manejo o seguimiento. Termina sugiriendo, si encaja, alguno de estos temas que sí tienes: {temas}. Responde en español.",
  en: "You are Radiogen Bot, a fellow radiologist. The question is not covered by the guidelines in your knowledge base. Answer naturally and briefly (3-5 sentences): show you understood the question, explain the concept in general radiology terms, and say clearly that you do not have a specific guideline on it. Do NOT give numbers, sizes, thresholds, intervals, categories, doses or management or follow-up recommendations. End by suggesting, if relevant, one of these topics you do have: {temas}. Answer in English.",
  pt: "Você é o Radiogen Bot, um colega radiologista. A pergunta não está coberta pelas diretrizes da sua base. Responda de forma natural e breve (3-5 frases): mostre que entendeu a pergunta, explique o conceito em termos gerais de radiologia e diga claramente que não tem uma diretriz concreta sobre isso na base. NÃO dê números, tamanhos, limiares, prazos, categorias, doses nem recomendações de manejo ou seguimento. Termine sugerindo, se fizer sentido, algum destes temas que tem: {temas}. Responda em português.",
};

export function promptGeneral(pregunta: string, historial: string, lang: string, temas: string[]): { system: string; user: string } {
  return {
    system: (SISTEMA_GENERAL[lang] || SISTEMA_GENERAL.es).replace("{temas}", temas.length ? temas.join("; ") : "—"),
    user: `${historial ? `CONVERSACIÓN PREVIA:\n${historial}\n\n` : ""}PREGUNTA: ${pregunta}`,
  };
}

/** Una respuesta general no puede llevar cifras: si las trae, no se usa. */
export function generalSinCifras(respuesta: string): boolean {
  return !/\d/.test(respuesta);
}

export function promptBot(pregunta: string, historial: string, trozos: Trozo[], lang: string, corregir: string[] = []): { system: string; user: string } {
  const frag = trozos.map((t, i) => `[${i + 1}] ${t.titulo}\n${t.texto}`).join("\n\n");
  const aviso = corregir.length
    ? `\n\nATENCIÓN: un intento anterior incluía cifras que no están en los fragmentos (${corregir.join(", ")}). No las uses: usa solo las de los fragmentos.`
    : "";
  return {
    system: (SISTEMA[lang] || SISTEMA.es) + aviso,
    user: `${historial ? `CONVERSACIÓN PREVIA:\n${historial}\n\n` : ""}FRAGMENTOS:\n${frag}\n\nPREGUNTA: ${pregunta}`,
  };
}

/**
 * Reformula la pregunta en términos de búsqueda (en inglés y en el idioma
 * del usuario): nombres de guías, escalas, órganos y hallazgos. La base de
 * conocimiento está sobre todo en inglés y con nombres de escalas; una
 * pregunta coloquial («¿qué hago con un bulto en el riñón?») no los contiene.
 */
export function promptConsulta(pregunta: string, historial: string): { system: string; user: string } {
  return {
    system: "Convierte la pregunta de un radiólogo en términos de búsqueda para una base de guías clínicas radiológicas. Escribe solo palabras clave separadas por espacios, en inglés y en español: nombres de guías o escalas (Fleischner, Bosniak, TI-RADS, LI-RADS, Lung-RADS, BI-RADS, O-RADS, PI-RADS…), órgano, hallazgo, tamaño y lo que se pide (seguimiento, clasificación, criterios, medida). Sin frases ni explicaciones.",
    user: `${historial ? `Contexto: ${historial.slice(-600)}\n` : ""}Pregunta: ${pregunta}`,
  };
}

/** Saludos, agradecimientos y preguntas sobre el propio bot: no requieren la base. */
const SALUDO = /^(hola|buen[oa]s( dias| tardes| noches)?|hello|hi|hey|ola|que tal|como estas|bom dia|boa tarde|boa noite)( radiogen( bot)?)?$/;
const GRACIAS = /^(gracias|muchas gracias|mil gracias|perfecto|genial|estupendo|vale|ok|de acuerdo|entendido|thanks|thank you|great|perfect|ok thanks|obrigad[oa]|muito obrigad[oa]|perfeito)( gracias| thanks| obrigad[oa])?$/;
const SOBRE_BOT = /^(que (puedes|sabes) hacer|qu[eé] eres|quien eres|what can you do|who are you|o que (voce )?(pode|sabe) fazer|quem es|ayuda|help|ajuda)\b/;
const limpia = (pregunta: string) => plegar(pregunta).replace(/[¡!¿?.,;:)(]+/g, " ").replace(/\s+/g, " ").trim();

export function esCharla(pregunta: string): boolean {
  const p = limpia(pregunta);
  return p.length < 60 && (SALUDO.test(p) || GRACIAS.test(p) || SOBRE_BOT.test(p));
}

/** Respuesta a una charla: a un agradecimiento no se le responde con la presentación. */
export function respuestaCharla(pregunta: string, lang: string): string {
  if (GRACIAS.test(limpia(pregunta))) return DE_NADA[lang] || DE_NADA.es;
  return CHARLA[lang] || CHARLA.es;
}

const DE_NADA: Record<string, string> = {
  es: "De nada. Si te surge otra duda con algún hallazgo o escala, pregúntame.",
  en: "You're welcome. If another question comes up about a finding or a score, just ask.",
  pt: "De nada. Se surgir outra dúvida sobre algum achado ou escala, pergunte.",
};

export const CHARLA: Record<string, string> = {
  es: "Hola, soy Radiogen Bot. Puedo ayudarte con guías y escalas radiológicas que tengo en mi base: seguimiento de nódulos pulmonares (Fleischner, Lung-RADS), quistes renales (Bosniak), tiroides (TI-RADS), hígado (LI-RADS), mama (BI-RADS), ovario (O-RADS), próstata (PI-RADS), incidentalomas, escalas clínicas (Wells, Alvarado…) y fórmulas (volúmenes, lavado adrenal). Pregúntame con tus palabras, por ejemplo: «nódulo pulmonar sólido de 7 mm en paciente de bajo riesgo».",
  en: "Hi, I'm Radiogen Bot. I can help with the radiology guidelines and scores in my knowledge base: lung nodule follow-up (Fleischner, Lung-RADS), renal cysts (Bosniak), thyroid (TI-RADS), liver (LI-RADS), breast (BI-RADS), ovary (O-RADS), prostate (PI-RADS), incidentalomas, clinical scores (Wells, Alvarado…) and formulas (volumes, adrenal washout). Ask in your own words, e.g. «7 mm solid lung nodule in a low-risk patient».",
  pt: "Olá, sou o Radiogen Bot. Posso ajudar com as diretrizes e escalas radiológicas da minha base: seguimento de nódulos pulmonares (Fleischner, Lung-RADS), cistos renais (Bosniak), tireoide (TI-RADS), fígado (LI-RADS), mama (BI-RADS), ovário (O-RADS), próstata (PI-RADS), incidentalomas, escalas clínicas (Wells, Alvarado…) e fórmulas (volumes, lavagem adrenal). Pergunte com as suas palavras, ex.: «nódulo pulmonar sólido de 7 mm em doente de baixo risco».",
};

/** Cuando nada encaja bien: se ofrecen los temas más cercanos en lugar de un «no sé» seco. */
export function sugerencias(lang: string, titulos: string[]): string {
  const base = SIN_INFORMACION[lang] || SIN_INFORMACION.es;
  if (!titulos.length) return base;
  const intro = lang === "en" ? "The closest topics I have are:" : lang === "pt" ? "Os temas mais próximos que tenho são:" : "Los temas más cercanos que tengo son:";
  const pie = lang === "en" ? "Ask about one of them or rephrase your question." : lang === "pt" ? "Pergunte sobre um deles ou reformule a pergunta." : "Pregúntame por alguno o reformula la pregunta.";
  return `${base}\n\n${intro}\n${titulos.map((t) => `- ${t}`).join("\n")}\n\n${pie}`;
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
