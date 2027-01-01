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
import { translateSectionLabel } from "./section-translate";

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
  // Una metástasis no se clasifica con LI-RADS.
  "LI-RADS": (t) => /li-?rads/.test(t) || partes(t).some((f) => /hepat|higado|figado|\bliver/.test(f) && LESION.test(f) && !/metasta/.test(f)),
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

const ESTADIO = /((?:estadio|estádio|stage)\s+)([0IV]+[A-C]?\d?)\b/i;

/** La T de pulmón por tamaño y el estadio de la tabla de la base (9.ª edición). */
function tPulmon(mm: number): string {
  return mm <= 10 ? "T1a" : mm <= 20 ? "T1b" : mm <= 30 ? "T1c" : mm <= 40 ? "T2a" : mm <= 50 ? "T2b" : mm <= 70 ? "T3" : "T4";
}
function estadioPulmon(t: string, n: string, m: string): string | null {
  if (/^M1[ab]/.test(m)) return "IVA";
  if (/^M1c/.test(m)) return "IVB";
  const T = +t[1], N = +n[1];
  if (!(T >= 1 && N >= 0)) return null;
  if (N === 3) return T >= 3 ? "IIIC" : "IIIB";
  if (N === 2) return T >= 3 ? "IIIB" : "IIIA";
  if (N === 1) return T >= 3 ? "IIIA" : "IIB";
  if (T === 1) return { T1a: "IA1", T1b: "IA2", T1c: "IA3" }[t] ?? null;
  return T === 2 ? ({ T2a: "IB", T2b: "IIA" }[t] ?? null) : T === 3 ? "IIB" : "IIIA";
}
const RANGO_T: Record<string, string> = { T1a: "≤ 1 cm", T1b: "> 1–2 cm", T1c: "> 2–3 cm", T2a: "> 3–4 cm", T2b: "> 4–5 cm", T3: "> 5–7 cm", T4: "> 7 cm" };
const INVADE = /invad|infiltra|invas|atelectas|neumonitis|bronquio principal|main bronch|mismo lobulo|same lobe|mesmo lobo|diafragma|vertebra|carina|satelite/;

/**
 * En una de dos pruebas el modelo puso T3 (> 5 cm) a una masa de 42 mm. Si el
 * informe no describe invasión ni nódulos añadidos, la T es la del tamaño.
 */
function corregirPulmon(bloque: string, informe: string): string {
  if (!/pulm|lung/i.test(bloque.split("\n")[0])) return bloque;
  const linea = /^(\s*)(T\d[a-c]?)\b.*$/m.exec(bloque);
  const medida = linea && /(\d+(?:[.,]\d+)?)\s*(mm|cm)\b(?!.*\d\s*(?:mm|cm)\b)/.exec(linea[0].split("—").pop()!);
  if (!linea || !medida) return bloque;
  const mm = parseFloat(medida[1].replace(",", ".")) * (medida[2] === "cm" ? 10 : 1);
  const afirmada = partes(plegar(informe)).some((f) => INVADE.test(f) && !/\b(no|sin|sem|nao|without)\b/.test(f));
  const t = afirmada ? linea[2] : tPulmon(mm);
  let out = t === linea[2] ? bloque : bloque.replace(linea[0], `${linea[1]}${t}: ${RANGO_T[t]} — ${linea[0].split("—").pop()!.trim()}`);
  const n = /^\s*(N\d)/m.exec(out)?.[1], m = /^\s*(M\d[a-c]?)/m.exec(out)?.[1];
  const e = n && m ? estadioPulmon(t, n, m) : null;
  if (e) out = out.replace(ESTADIO, `$1${e}`);
  return out;
}

const A_DISTANCIA: [string, RegExp][] = [
  ["higado", /hepat|higado|figado|\bliver/], ["pulmon", /pulm|lung/], ["hueso", /\bose[ao]|hueso|\bosso|\bbone|vertebr/],
  ["suprarrenal", /suprarrenal|adrenal/], ["cerebro", /cerebr|encefal|brain/], ["bazo", /\bbazo|esplen|splen|\bbaco/],
  ["ovario", /ovari/], ["peritoneo", /periton|epiplo|oment|carcinomatos/], ["ganglios", /retroperiton|supraclav|inguinal/],
];

/**
 * M1a es un solo órgano y M1b, dos o más. El modelo puso M1b por tres
 * metástasis, todas en el hígado. Solo se corrige si el informe no deja dudas:
 * metástasis en un único órgano y ninguna otra lesión a distancia.
 */
function corregirColon(bloque: string, informe: string): string {
  if (!/colon|colorrect|colorect|sigm|recto|rectal|reto/i.test(bloque.split("\n")[0]) || !/^\s*-?\s*M1b\b/m.test(bloque)) return bloque;
  const con = new Set<string>();
  let dudoso = false;
  for (const f of partes(plegar(informe))) {
    if (/\b(no|sin|sem|nao|without)\b/.test(f)) continue;
    const sitios = A_DISTANCIA.filter(([, x]) => x.test(f)).map(([n]) => n);
    if (/metasta|implant|carcinomatos/.test(f)) { if (sitios.length) sitios.forEach((x) => con.add(x)); else dudoso = true; }
    else if (sitios.length && /nodul|lesi|masa|mass|adenopat|lymph|linfono|liti|lytic/.test(f)) dudoso = true;
  }
  if (dudoso || con.size !== 1 || con.has("peritoneo")) return bloque;
  return bloque.replace(/^(\s*-?\s*)M1b\b[^—\n]*/m, "$1M1a ").replace(ESTADIO, "$1IVA");
}

/** Limpia la respuesta y corrige lo que se contradice sin necesidad de modelo. */
export function leerClasificacion(respuesta: string, sistemas: string[] = [], informe = ""): string | null {
  const limpio = respuesta.replace(/\*\*/g, "").split("\n")
    // La línea de resumen final repite el estadio, y sin corregir.
    .filter((l, i) => !(i && /^\s*\[[^\]]+\]:?\s*(?:estadio|estádio|stage)\b/i.test(l)))
    .filter((l) => !/NO_CLASSIFICATIONS|\[(categor|órgano|organ)/i.test(l))
    .map((l) => l.replace(/\[(?:Sistema|System)\]:\s*/i, "")).join("\n").trim();
  if (!limpio) return null;
  const bloques = limpio.split(/\n(?=\s*-\s)|\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  // Solo lo que se pidió: el modelo añadía por su cuenta un TNM hepático.
  const pedidos = bloques.filter((b) => sistemas.some((x) => plegar(b.split("\n")[0]).replace(/[- ]/g, "").includes(plegar(x).replace("-", ""))));
  return (pedidos.length ? pedidos : bloques).map((x) => {
    const b = corregirColon(x, informe);
    // Con metástasis el estadio es IV en todos los tumores de la base salvo el
    // tiroideo diferenciado, que depende de la edad. El modelo llegó a escribir
    // «IIIC» con una M1a debajo.
    const m = /^\s*-?\s*M1([abc])?\b/m.exec(b), e = ESTADIO.exec(b), titulo = b.split("\n")[0];
    if (m && e && !e[2].startsWith("IV") && !/tiroid|thyroid|tireoid/i.test(titulo)) {
      const sub = /colon|colorrect|colorect|sigm|recto|rectal|reto/i.test(titulo) && m[1] ? m[1].toUpperCase() : "";
      return b.replace(ESTADIO, `$1IV${sub}`);
    }
    return corregirPulmon(b, informe);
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
  es: `Eres un radiólogo revisando el informe de un colega. De la LISTA DE COMPROBACIÓN, elige los hallazgos que el informe NO menciona y que cambiarían el manejo del paciente, y pregunta por cada uno.

REGLAS:
- Como máximo 3 preguntas, la más urgente primero. Si no falta nada importante, devuelve una lista vacía.
- No preguntes por nada que el informe ya diga, ni siquiera negado, ni por enfermedades que el informe no describe.
- Cada pregunta es corta, de un solo hallazgo y se contesta con sí o no: "¿Hay neumoperitoneo?". Sin medidas ni grados.
- "section": la sección del informe donde iría.`,
  en: `You are a radiologist reviewing a colleague's report. From the CHECKLIST, choose the findings the report does NOT mention and that would change patient management, and ask about each.

RULES:
- At most 3 questions, the most urgent first. If nothing important is missing, return an empty list.
- Do not ask about anything the report already states, even if negated, nor about diseases the report does not describe.
- Each question is short, about a single finding, and answered yes or no: "Is there pneumoperitoneum?". No measurements or grades.
- "section": the report section where it would go.`,
  pt: `Você é um radiologista revisando o laudo de um colega. Da LISTA DE VERIFICAÇÃO, escolha os achados que o laudo NÃO menciona e que mudariam a conduta, e pergunte por cada um.

REGRAS:
- No máximo 3 perguntas, a mais urgente primeiro. Se não faltar nada importante, devolva uma lista vazia.
- Não pergunte por nada que o laudo já diga, nem sequer negado, nem por doenças que o laudo não descreve.
- Cada pergunta é curta, de um só achado e responde-se com sim ou não: "Há pneumoperitônio?". Sem medidas nem graus. Escreva em português.
- "section": a seção do laudo onde entraria.`,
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
export const esquemaRevisar = (secciones: string[], lang: Lang = "es") => ({
  type: "array", maxItems: 3,
  items: {
    type: "object", required: ["question", "section"], additionalProperties: false,
    properties: {
      question: { type: "string", pattern: { es: "^¿Hay [^?]{4,110}\\?$", en: "^(Is|Are) there [^?]{4,110}\\?$", pt: "^Há [^?]{4,110}\\?$" }[lang] },
      section: secciones.length ? { enum: secciones } : cadena,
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

const SI_NO: Record<Lang, { si: string; no: string; nv: string; sin: (x: string) => string }> = {
  es: { si: "Sí", no: "No", nv: "No valorado", sin: (x) => `Sin ${x}.` },
  en: { si: "Yes", no: "No", nv: "Not assessed", sin: (x) => `No ${x}.` },
  pt: { si: "Sim", no: "Não", nv: "Não avaliado", sin: (x) => `Sem ${x}.` },
};

/**
 * Las frases que se insertan salen de la propia pregunta: «¿Hay un absceso
 * pericólico?» → «Absceso pericólico.» / «Sin absceso pericólico.» Cuando las
 * escribía el modelo llegó a proponer «Colección de 35 mm en el mesogastrio»,
 * que nadie había visto, y a veces no ofrecía la opción de que no.
 */
export function leerSugerencias(respuesta: string, lang: Lang = "es"): Sugerencia[] {
  const vistas = new Set<string>(), e = SI_NO[lang];
  return (leerLista(respuesta) ?? []).flatMap((x, i): Sugerencia[] => {
    const s = x as Partial<Sugerencia>;
    const m = /^¿?\s*(?:Hay|Is there|Are there|Há)\s+(.+?)\s*\?$/i.exec(String(s?.question ?? "").trim());
    if (!m) return [];
    const cosa = m[1].replace(/\s*\([^)]*\)/g, "").replace(/^(un|una|unos|unas|algún|alguna|um|uma|algum|alguma|any|an?)\s+/i, "").trim();
    const clave = plegar(cosa);
    if (!cosa || /\d/.test(cosa) || vistas.has(clave)) return [];
    vistas.add(clave);
    return [{
      id: `r${i + 1}`, question: s.question!.trim(), section: (typeof s.section === "string" && s.section.trim()) || "—",
      options: [
        { label: e.si, insertText: `${cosa.charAt(0).toUpperCase()}${cosa.slice(1)}.` },
        { label: e.no, insertText: e.sin(cosa) },
        { label: e.nv, insertText: "" },
      ],
    }];
  }).slice(0, 3);
}

/* ── Asistente de plantillas ─────────────────────────────────────────── */

/**
 * La lista de las 200 plantillas con todos sus campos no cabe. Van completas
 * las que se parecen a lo que se pide, y de las demás parecidas, el nombre.
 */
export function plantillasRelevantes(lista: string, consulta: string, lang: Lang = "es", completas = 5, nombres = 25): string {
  // Los campos se guardan en inglés; el radiólogo los ve en su idioma.
  const lineas = lista.split("\n").filter((l) => l.trim()).map((l) => {
    const [n, campos] = l.split(": campos=");
    return campos ? `${n}: campos=${campos.split(",").map((c) => translateSectionLabel(c.trim(), lang)).join(", ")}` : l;
  });
  if (lista.length <= 4000) return lineas.join("\n");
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
