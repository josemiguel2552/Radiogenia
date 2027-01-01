/**
 * Las herramientas del informe (clasificar, revisar, plantillas, RECIST y RM
 * cardíaca) a la medida del modelo del ordenador.
 *
 * En la nube cada una recibe su base de conocimiento ENTERA: clasificar son
 * ≈22.000 tokens y revisar el informe ≈11.000. El motor local admite 8.192
 * con gráfica y 16.384 sin ella, así que la petición se rechazaba y el botón
 * daba error siempre. Aquí se elige, sin modelo, la parte que hace falta para
 * ESTE informe y solo esa viaja en el prompt. Además de caber, tarda segundos
 * en leerse en vez de minutos.
 */

import { DEFAULT_CHECKLIST_SECTIONS, type ChecklistCondition, type ChecklistSection } from "./clinical-checklist-kb";
import { hallazgos, partirFrases, plegar } from "./informe-local";
import { terminos } from "./rag-local";

export type Lang = "es" | "en" | "pt";

/* ── Clasificar: qué sistemas tienen sentido ─────────────────────────── */

const CEREBRO = /cerebr|encefal|insul|lenticul|caudad|caudate|capsula interna|internal capsule|\bacm\b|\bmca\b/;

const LESION = /lesion|lesao|lesoes|nodul|\bmas[as]s?\b|\bmassas?\b|\bmass(es)?\b|tumor|\bloe\b/;
/** Hay una frase que habla a la vez del órgano y de algo clasificable en él. */
const juntos = (t: string, organo: RegExp, que: RegExp) => partes(t).some((f) => organo.test(f) && que.test(f));

/** Un sistema solo se plantea si el informe describe en su órgano lo que ese sistema clasifica. */
const PROCEDE: Record<string, (t: string) => boolean> = {
  "BI-RADS": (t) => /bi-?rads/.test(t) || juntos(t, /\bmamas?\b|mamari|breast|mamograf|mammogr/, new RegExp(`${LESION.source}|calcific|asimetr|asymm|distors|distort|quist|cyst|cisto`)),
  "Bosniak": (t) => /bosniak/.test(t) || juntos(t, /renal|rinon|\brim\b|\brins\b|kidney/, /quist|cyst|\bcisto/),
  "CAD-RADS": (t) => /cad-?rads/.test(t) || juntos(t, /coronari|coronary|descendente anterior|circunfleja|\blad\b/, /esteno|placa|plaque|calcif|oclu|occlu/),
  "LI-RADS": (t) => /li-?rads/.test(t) || juntos(t, /hepat|higado|figado|\bliver/, LESION),
  "O-RADS": (t) => /o-?rads/.test(t) || juntos(t, /ovari|ovary|anexial|adnexal/, new RegExp(`${LESION.source}|quist|cyst|cisto`)),
  "PI-RADS": (t) => /pi-?rads/.test(t) || juntos(t, /prostat|zona (periferica|transicional|de transicao)|(peripheral|transition) zone/, new RegExp(`${LESION.source}|restric|hipointens|hypointens`)),
  "TI-RADS": (t) => /ti-?rads/.test(t) || juntos(t, /tiroid|thyroid|tireoid/, LESION),
  "TNM": (t) => TUMOR.test(t) && bloquesTNM(t).length > 0,
  "Fazekas": (t) => /fazekas|sustancia blanca|substancia branca|white matter|leucoaraios|leukoaraios|microangiopat|pequeno vaso|small vessel/.test(t),
  "Fisher": (t) => /subaracn|subarachn|\bfisher\b/.test(t),
  "ASPECTS": (t) => /\baspects\b/.test(t) || juntos(t, CEREBRO, /isquem|ischem|infart|ictus|stroke|\bavc\b|hipodens|hypodens|hypoatten/),
};

const TUMOR = /\bmas[as]\b|\bmasas\b|\bmassas?\b|\bmass(es)?\b|neopla|tumor|carcino|cancer|malign|infiltra|metasta/;
function partes(t: string): string[] { return t.split(/[.;\n]+/).filter(Boolean); }

/**
 * Lo patológico del informe, sin las frases de normalidad. Cada frase lleva
 * delante el nombre de su sección: en «Riñones: Quiste de 20 mm» el órgano
 * solo está en la etiqueta.
 */
export function patologico(findings: string, conclusion: string): string {
  return `${findings}\n${conclusion}`.split("\n").flatMap((l) => {
    const m = /^\s*(?:\d+[.)]\s*)?(?:\*{0,3}([^:.\n]{2,60}?)\*{0,3}:\s+)?(.*)$/.exec(l);
    if (!m?.[2].trim()) return [];
    return hallazgos(m[2]).filter((h) => !h.normal).map((h) => (m[1] ? `${m[1].trim()}: ${h.texto}` : h.texto));
  }).join("\n");
}

export function sistemasPosibles(findings: string, conclusion: string): string[] {
  const t = plegar(patologico(findings, conclusion));
  return Object.keys(PROCEDE).filter((id) => PROCEDE[id](t));
}

/* ── Clasificar: la parte de la base que toca ────────────────────────── */

const TITULO: Record<string, RegExp> = {
  "BI-RADS": /^BI-RADS v2025/, "Bosniak": /BOSNIAK 2019/, "CAD-RADS": /^CAD-RADS/, "LI-RADS": /^LI-RADS/,
  "O-RADS": /^O-RADS/, "PI-RADS": /^PI-RADS v2\.1/, "TI-RADS": /^ACR TI-RADS/, "Fazekas": /^FAZEKAS/,
  "Fisher": /^MODIFIED FISHER/, "ASPECTS": /^ASPECTS/,
};

/** Lo que la base da por sabido y el modelo pequeño necesita delante para puntuar. */
const CRITERIOS: Record<string, string> = {
  "TI-RADS": `TI-RADS POINTS (add one value per category):
Composition: cystic or spongiform 0 | mixed cystic-solid 1 | solid 2
Echogenicity: anechoic 0 | hyperechoic or isoechoic 1 | hypoechoic 2 | very hypoechoic 3
Shape: wider-than-tall 0 | taller-than-wide 3
Margin: smooth or ill-defined 0 | lobulated or irregular 2 | extrathyroidal extension 3
Echogenic foci: none or large comet-tail 0 | macrocalcifications 1 | peripheral (rim) 2 | punctate echogenic foci (microcalcifications) 3`,
  "Bosniak": `BOSNIAK 2019 CRITERIA:
I: thin smooth wall (≤ 2 mm), water density, no septa, no calcifications
II: few (1–3) thin septa (≤ 2 mm), any calcification, or homogeneous hyperattenuating ≥ 70 HU without contrast
IIF: smooth minimally thickened (3 mm) enhancing wall or septa, or ≥ 4 thin enhancing septa
III: thick (≥ 4 mm) or irregular enhancing wall or septa
IV: enhancing nodule`,
};

const TNM: [RegExp, RegExp][] = [
  [/^LUNG CANCER TNM/, /pulmon|\blung|bronqu|bronch|lobulo (superior|medio|inferior)|lobo (superior|medio|inferior)|(upper|middle|lower) lobe/],
  [/^LARYNGEAL CANCER TNM/, /laring|laryn|glot|cuerdas? vocal|vocal cord|prega vocal/],
  [/^BREAST CANCER TNM/, /\bmamas?\b|mamari|breast/],
  [/^COLORECTAL CANCER TNM/, /\bcolon|\bcolic|colorrect|colorect|sigm|\brect(o|al|um)\b|\breto\b|ciego|cecum|\bceco\b/],
  [/^GASTRIC CANCER TNM/, /gastric|estomago|stomach/],
  [/^RENAL CELL/, /renal|rinon|\brim\b|kidney/],
  [/^BLADDER/, /vejiga|bexiga|(?<!gall)bladder|urotel|urothel/],
  [/^PROSTATE CANCER STAGE/, /prostat/],
  [/^PANCREATIC .*TNM/, /pancrea/],
  [/^HEPATOCELLULAR/, /hepatocarcin|hepatocel|\bchc\b|\bhcc\b|cirro/],
  [/^ESOPHAGEAL/, /esofag|esophag|union gastro/],
  [/^GALLBLADDER CANCER/, /vesicula biliar|gallbladder/],
  [/^DIFFERENTIATED THYROID/, /tiroid|thyroid|tireoid/],
  [/^UTERINE CERVIX/, /cervix|cuello uterino|cuello del utero|colo do utero/],
  [/^ENDOMETRIAL/, /endometri/],
];

/**
 * La tabla TNM del tumor primario. Se busca el órgano en las frases que
 * hablan de una masa y NO de metástasis: en «masa pulmonar con metástasis
 * hepáticas» el primario es el pulmón.
 */
function bloquesTNM(texto: string): RegExp[] {
  const puntos = TNM.map(([titulo, organo]) => {
    let n = 0;
    for (const f of partes(plegar(texto))) {
      if (!organo.test(f)) continue;
      const primaria = /\bmas[as]\b|\bmassa|\bmass\b|neopla|tumor|carcino|cancer|engrosamiento|thickening|espessamento/.test(f);
      n += primaria && !/metasta/.test(f.slice(0, f.search(organo) + 1)) ? 3 : 0.2;
    }
    return { titulo, n };
  }).filter((x) => x.n >= 1).sort((a, b) => b.n - a.n);
  return puntos.slice(0, 2).map((x) => x.titulo);
}

/** Solo los bloques de la base de los sistemas pedidos (unos cientos de tokens, no 22.000). */
export function baseClasificacion(base: string, sistemas: string[], texto: string): string {
  const bloques = base.split(/\n\s*\n/).map((b) => b.trim());
  const quiero = sistemas.flatMap((s) => (s === "TNM" ? bloquesTNM(texto) : TITULO[s] ? [TITULO[s]] : []));
  const elegidos = bloques.filter((b) => quiero.some((re) => re.test(b.split("\n")[0])));
  // El modelo confundía la grasa pericólica (T3) con el peritoneo (T4a).
  const colon = elegidos.some((b) => b.startsWith("COLORECTAL")) ? ["COLORECTAL T: extension into pericolic or perirectal FAT only = T3. T4a ONLY if the peritoneal surface is involved. T4b ONLY if another organ is invaded."] : [];
  return [...sistemas.map((s) => CRITERIOS[s]).filter(Boolean), ...elegidos, ...colon].join("\n\n");
}

const CLASIFICAR: Record<Lang, string> = {
  es: `Eres un radiólogo experto en clasificación y estadificación. Aplica al INFORME solo estos sistemas: {sistemas}. Usa solo los criterios de la BASE.

REGLAS:
- Usa solo datos escritos en el informe. No inventes ni supongas ninguno.
- TNM: busca la medida exacta en los rangos de la BASE para elegir la T (1 cm = 10 mm). Después N y M. El estadio global sale de la combinación T+N+M de la BASE.
- Una lesión «indeterminada» no es metástasis. Si la M o la N dependen de algo que la imagen no confirma, dilo como condición.
- TI-RADS: suma los puntos de cada categoría y da el total.
- Si un sistema no tiene en el informe los datos que necesita, omítelo sin mencionarlo.
- Si el informe ya trae la categoría, respétala.
- Si no se puede aplicar ninguno, responde solo NO_CLASSIFICATIONS.

FORMATO (sin texto antes ni después):
- TNM de [órgano]: estadio [X]
  T[x]: [criterio] — [dato del informe]
  N[x]: [criterio] — [dato del informe]
  M[x]: [criterio] — [dato del informe]
- [Sistema]: [categoría] — [dato del informe que lo justifica]. [Actuación según la BASE]
Responde en español.`,
  en: `You are an expert radiologist in classification and staging. Apply ONLY these systems to the REPORT: {sistemas}. Use only the criteria in the REFERENCE.

RULES:
- Use only data written in the report. Do not invent or assume any.
- TNM: look up the exact measurement in the REFERENCE ranges to choose T (1 cm = 10 mm). Then N and M. The overall stage comes from the T+N+M combination in the REFERENCE.
- An "indeterminate" lesion is not a metastasis. If M or N depends on something imaging cannot confirm, state it as a condition.
- TI-RADS: add the points of each category and give the total.
- If the report lacks the data a system needs, leave that system out without mentioning it.
- If the report already states the category, keep it.
- If none can be applied, answer only NO_CLASSIFICATIONS.

FORMAT (no text before or after):
- TNM [organ]: stage [X]
  T[x]: [criterion] — [report data]
  N[x]: [criterion] — [report data]
  M[x]: [criterion] — [report data]
- [System]: [category] — [report data that supports it]. [Management per the REFERENCE]
Answer in English.`,
  pt: `Você é um radiologista especialista em classificação e estadiamento. Aplique ao RELATÓRIO apenas estes sistemas: {sistemas}. Use apenas os critérios da BASE.

REGRAS:
- Use apenas dados escritos no relatório. Não invente nem suponha nenhum.
- TNM: procure a medida exata nos intervalos da BASE para escolher o T (1 cm = 10 mm). Depois N e M. O estádio global resulta da combinação T+N+M da BASE.
- Uma lesão «indeterminada» não é metástase. Se M ou N dependem de algo que a imagem não confirma, diga-o como condição.
- TI-RADS: some os pontos de cada categoria e dê o total.
- Se faltam no relatório os dados de que um sistema precisa, omita-o sem o mencionar.
- Se o relatório já traz a categoria, respeite-a.
- Se nenhum puder ser aplicado, responda apenas NO_CLASSIFICATIONS.

FORMATO (sem texto antes nem depois):
- TNM de [órgão]: estádio [X]
  T[x]: [critério] — [dado do relatório]
  N[x]: [critério] — [dado do relatório]
  M[x]: [critério] — [dado do relatório]
- [Sistema]: [categoria] — [dado do relatório que o justifica]. [Conduta segundo a BASE]
Responda em português.`,
};

const ETIQUETAS: Record<Lang, [string, string, string, string]> = {
  es: ["BASE", "INFORME", "Datos añadidos por el radiólogo", "Conclusión"],
  en: ["REFERENCE", "REPORT", "Data added by the radiologist", "Conclusion"],
  pt: ["BASE", "RELATÓRIO", "Dados acrescentados pelo radiologista", "Conclusão"],
};

export function promptClasificar(p: { lang: Lang; base: string; sistemas: string[]; findings: string; conclusion: string; extra?: string }): { system: string; user: string } | null {
  const texto = patologico(p.findings, p.conclusion);
  const base = baseClasificacion(p.base, p.sistemas, texto);
  if (!base) return null;
  const [b, i, x, c] = ETIQUETAS[p.lang];
  return {
    system: CLASIFICAR[p.lang].replace("{sistemas}", p.sistemas.join(", ")),
    user: `${b}:\n${base}\n\n${i}:\n${p.findings.trim()}\n\n${c}:\n${p.conclusion.trim()}${p.extra?.trim() ? `\n\n${x}:\n${p.extra.trim()}` : ""}`,
  };
}

/** Limpia la respuesta y corrige lo que se contradice sin necesidad de modelo. */
export function leerClasificacion(respuesta: string): string | null {
  const limpio = respuesta.replace(/\*\*/g, "").split("\n")
    .filter((l) => !/NO_CLASSIFICATIONS|\[(categor|órgano|organ)/i.test(l))
    .map((l) => l.replace(/\[(?:Sistema|System)\]:\s*/i, "")).join("\n").trim();
  if (!limpio) return null;
  // Con metástasis el estadio es IV en todos los tumores de la base salvo el
  // tiroideo diferenciado, que depende de la edad. El modelo llegó a escribir
  // «IIIC» con una M1a debajo.
  const estadio = /((?:estadio|estádio|stage)\s+)([0IV]+[A-C]?\d?)\b/i;
  return limpio.split(/\n(?=- )/).map((b) => {
    const m = /^\s*-?\s*M1([abc])?\b/m.exec(b), e = estadio.exec(b);
    if (!m || !e || e[2].startsWith("IV") || /tiroid|thyroid|tireoid/i.test(b.split("\n")[0])) return b;
    const sub = /colon|colorrect|colorect|sigm|recto|rectal|reto/i.test(b.split("\n")[0]) && m[1] ? m[1].toUpperCase() : "";
    return b.replace(estadio, `$1IV${sub}`);
  }).join("\n");
}

/** Numera otra vez una lista a la que se le ha cambiado el orden. */
export function renumerar(texto: string): string {
  const re = /^\s*\d+\s*[.)]\s*/;
  const lineas = texto.split("\n").filter((l) => l.trim());
  if (lineas.filter((l) => re.test(l)).length < 2) return texto.trim();
  let n = 0;
  return lineas.map((l) => (re.test(l) ? l.replace(re, `${++n}. `) : l)).join("\n");
}

/* ── Revisar informe ─────────────────────────────────────────────────── */

const GENERICAS = new Set(terminos("lesion lesiones masa masas nodulo nodulos mass nodule aguda agudo acute cronica focal hallazgos signos enfermedad disease patologia complicada sindrome derecha izquierda lung pulmonar renal hepatica cerebral osea bone"));

/** Las patologías de la lista de comprobación que este informe describe. */
export function condicionesDelInforme(secciones: ChecklistSection[], findings: string, conclusion: string, max = 4): ChecklistCondition[] {
  const informe = patologico(findings, conclusion);
  const palabras = new Set(terminos(informe));
  const t = ` ${plegar(informe).replace(/[^a-z0-9]+/g, " ")} `;
  return secciones.flatMap((s) => s.conditions).map((c) => {
    const nombre = [...new Set(terminos(c.name.replace(/\([^)]*\)/g, " ")))];
    const propias = nombre.filter((w) => !GENERICAS.has(w) && palabras.has(w)).length;
    const genericas = nombre.filter((w) => GENERICAS.has(w) && palabras.has(w)).length;
    const siglas = [...c.name.matchAll(/\b[A-Z]{2,5}\b/g)].filter((m) => t.includes(` ${m[0].toLowerCase()} `)).length;
    return { c, n: propias * 2 + siglas * 3 + (genericas >= 2 ? genericas : 0) };
  }).filter((x, _, l) => x.n >= 2 && x.n * 2 >= Math.max(...l.map((y) => y.n))).sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.c);
}

const REVISAR: Record<Lang, string> = {
  es: `Eres un radiólogo revisando el informe de un colega. De la LISTA DE COMPROBACIÓN, elige los datos que el informe NO menciona y que cambiarían el manejo del paciente. Hazle al radiólogo una pregunta por cada uno.

REGLAS:
- Como máximo 3 preguntas, la más urgente primero. Si no falta nada importante, devuelve una lista vacía.
- No preguntes por nada que el informe ya diga, ni siquiera negado.
- No preguntes por enfermedades que el informe no describe.
- "section": la sección del informe donde iría el dato, con el mismo nombre que tiene en el informe.
- 2 o 3 opciones excluyentes. "insertText" es la frase lista para el informe, sin medidas, porcentajes ni localizaciones que el informe no diga (bien: "Se identifica un absceso pericólico."). La última opción es "No valorado", con "insertText" vacío.
Escribe todo en español.`,
  en: `You are a radiologist reviewing a colleague's report. From the CHECKLIST, choose the data the report does NOT mention and that would change patient management. Ask the radiologist one question for each.

RULES:
- At most 3 questions, the most urgent first. If nothing important is missing, return an empty list.
- Do not ask about anything the report already states, even if negated.
- Do not ask about diseases the report does not describe.
- "section": the report section where the data would go, with the same name it has in the report.
- 2 or 3 mutually exclusive options. "insertText" is the sentence ready for the report, without measurements, percentages or locations the report does not state (good: "There is a pericolic abscess."). The last option is "Not assessed", with an empty "insertText".
Write everything in English.`,
  pt: `Você é um radiologista revisando o laudo de um colega. Da LISTA DE VERIFICAÇÃO, escolha os dados que o laudo NÃO menciona e que mudariam a conduta. Faça ao radiologista uma pergunta para cada um.

REGRAS:
- No máximo 3 perguntas, a mais urgente primeiro. Se não faltar nada importante, devolva uma lista vazia.
- Não pergunte por nada que o laudo já diga, nem sequer negado.
- Não pergunte por doenças que o laudo não descreve.
- "section": a seção do laudo onde entraria o dado, com o mesmo nome que tem no laudo.
- 2 ou 3 opções excludentes. "insertText" é a frase pronta para o laudo, sem medidas, percentagens nem localizações que o laudo não diga (bem: "Identifica-se um abscesso pericólico."). A última opção é "Não avaliado", com "insertText" vazio.
Escreva tudo em português.`,
};

export function promptRevisar(p: { lang: Lang; secciones?: ChecklistSection[]; findings: string; conclusion: string }): { system: string; user: string } | null {
  const cs = condicionesDelInforme(p.secciones ?? DEFAULT_CHECKLIST_SECTIONS, p.findings, p.conclusion);
  if (!cs.length) return null;
  const lista = cs.map((c) => `${c.name}:\n${c.findings.map((f) => `- ${f}`).join("\n")}`).join("\n\n");
  const titulo = { es: "LISTA DE COMPROBACIÓN", en: "CHECKLIST", pt: "LISTA DE VERIFICAÇÃO" }[p.lang];
  const [, informe, , conclusion] = ETIQUETAS[p.lang];
  return { system: REVISAR[p.lang], user: `${titulo}:\n${lista}\n\n${informe}:\n${p.findings.trim()}\n\n${conclusion}:\n${p.conclusion.trim()}` };
}

const cadena = { type: "string" };
/** Los nombres de sección del informe, para insertar la frase donde toca. */
export function seccionesDelInforme(findings: string): string[] {
  return [...new Set(findings.split("\n").flatMap((l) => /^\s*\*{0,3}([^:.\n]{2,60}?)\*{0,3}:\s/.exec(l)?.[1].trim() ?? []))];
}

/**
 * El motor solo puede escribir JSON con esta forma: nunca llega a medias ni
 * con texto alrededor. La sección se elige entre las del informe; inventada,
 * la frase acababa en «Otros hallazgos».
 */
export const esquemaRevisar = (secciones: string[]) => ({
  type: "array", maxItems: 3,
  items: {
    type: "object", required: ["question", "section", "options"], additionalProperties: false,
    properties: {
      question: cadena, section: secciones.length ? { enum: secciones } : cadena,
      options: { type: "array", minItems: 2, maxItems: 4, items: { type: "object", required: ["label", "insertText"], additionalProperties: false, properties: { label: cadena, insertText: cadena } } },
    },
  },
});
export const ESQUEMA_PREGUNTAS = {
  type: "array", maxItems: 3,
  items: { type: "object", required: ["id", "question", "options"], additionalProperties: false, properties: { id: cadena, question: cadena, options: { type: "array", minItems: 2, maxItems: 5, items: cadena } } },
};

export const ESQUEMA_RECOMENDACIONES = {
  type: "array", maxItems: 20,
  items: { type: "object", required: ["title", "text"], additionalProperties: false, properties: { title: cadena, text: cadena } },
};

/** Una guía larga, en partes de unos 2.500 tokens cortadas entre párrafos. */
export function trocearGuia(texto: string, max = 8000): string[] {
  const out: string[] = [];
  for (const linea of texto.split("\n").flatMap((l) => l.match(new RegExp(`.{1,${max}}`, "g")) ?? [""])) {
    const ult = out.length - 1;
    if (ult >= 0 && out[ult].length + linea.length < max) out[ult] += `\n${linea}`;
    else out.push(linea);
  }
  return out.filter((t) => t.trim().length > 20);
}

/** El primer array JSON de la respuesta, o null. */
export function leerLista(respuesta: string): unknown[] | null {
  const a = respuesta.indexOf("["), b = respuesta.lastIndexOf("]");
  if (a < 0 || b <= a) return null;
  try { const x: unknown = JSON.parse(respuesta.slice(a, b + 1)); return Array.isArray(x) ? x : null; } catch { return null; }
}

export interface Sugerencia { id: string; question: string; section: string; options: { label: string; insertText: string }[] }

/**
 * La frase de cada opción la inserta el radiólogo con un clic, así que no
 * puede traer datos que nadie ha visto: el modelo llegó a proponer
 * «Colección de 35 mm en el mesogastrio» donde solo se preguntaba si había
 * colección. Si trae una cifra que no está en el informe, queda la etiqueta.
 */
function sinCifrasNuevas(o: { label: string; insertText: string }, informe: string): { label: string; insertText: string } | null {
  const nuevas = (t: string) => (t.match(/\d+(?:[.,]\d+)?/g) ?? []).some((n) => !informe.includes(n)) || /\[[^\]]*\]|___/.test(t);
  if (!nuevas(o.insertText)) return o;
  const label = o.label.trim().replace(/^(sí|si|yes|sim)[,:.]\s*/i, "");
  return label.split(/\s+/).length < 2 || nuevas(label) ? null : { label: o.label, insertText: label.charAt(0).toUpperCase() + label.slice(1).replace(/\.?$/, ".") };
}

export function leerSugerencias(respuesta: string, informe = ""): Sugerencia[] {
  const vistas = new Set<string>();
  return (leerLista(respuesta) ?? []).flatMap((x, i): Sugerencia[] => {
    const s = x as Partial<Sugerencia>;
    if (typeof s?.question !== "string" || !s.question.trim() || !Array.isArray(s.options)) return [];
    const clave = plegar(s.question);
    const options = s.options.filter((o) => o && typeof o.label === "string" && typeof o.insertText === "string")
      .flatMap((o) => sinCifrasNuevas(o, informe) ?? []);
    if (options.length < 2 || vistas.has(clave)) return [];
    vistas.add(clave);
    return [{ id: `r${i + 1}`, question: s.question, section: (typeof s.section === "string" && s.section.trim()) || "—", options }];
  }).slice(0, 3);
}

/* ── Asistente de plantillas ─────────────────────────────────────────── */

/**
 * La lista de las 200 plantillas con todos sus campos no cabe. Van completas
 * las que se parecen a lo que se pide, y de las demás parecidas, el nombre.
 */
export function plantillasRelevantes(lista: string, consulta: string, completas = 5, nombres = 25): string {
  const lineas = lista.split("\n").filter((l) => l.trim());
  if (lista.length <= 4000) return lista;
  const q = new Set(terminos(consulta));
  const nombre = (l: string) => l.split(": campos=")[0];
  const orden = lineas.map((l, i) => ({ l, i, n: terminos(nombre(l)).filter((w) => q.has(w)).length }))
    .filter((x) => x.n > 0).sort((a, b) => b.n - a.n || a.i - b.i);
  return [
    ...orden.slice(0, completas).map((x) => x.l),
    ...orden.slice(completas, completas + nombres).map((x) => nombre(x.l)),
    `(${lineas.length} en total; aquí solo las relacionadas con la petición)`,
  ].join("\n");
}

/** Los últimos turnos de la conversación, sin pasar de `max` caracteres. */
export function ultimosTurnos<T extends { content: string }>(mensajes: T[], max = 7000): T[] {
  const out: T[] = [];
  let n = 0;
  for (const m of [...mensajes].reverse()) {
    n += m.content.length;
    if (out.length && n > max) break;
    out.unshift(m);
  }
  return out;
}

/** Hallazgos ya redactados → frases sueltas, cuando no hay dictado del que partir. */
export function frasesDeHallazgos(findings: string): string {
  return findings.split("\n").flatMap((l) => {
    const m = /^\s*(?:\*{0,3}([^:.\n]{2,60}?)\*{0,3}:\s*)?(.*)$/.exec(l)!;
    // «Hígado: Cirrótico.» sin su etiqueta no dice de qué se habla.
    return partirFrases(m[2]).map((f) => (m[1] && f.trim().split(/\s+/).length === 1 && !hallazgos(f)[0]?.normal ? `${m[1].trim()} ${f.trim().toLowerCase()}` : f));
  }).join("\n");
}
