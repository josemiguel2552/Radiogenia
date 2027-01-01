/**
 * RECIST y RM cardíaca en la versión instalada, sin que el modelo escriba.
 *
 * Con el prompt de la nube, el modelo del ordenador rellenaba los huecos del
 * formulario: grosores, diámetros y masa que nadie dictó, una fecha de
 * estudio basal inventada, una fracción de eyección del 60 % con volúmenes
 * que dan 40 %, y se dejaba el realce tardío. Ahora el texto son las frases
 * dictadas, cada una en su apartado, y las cuentas las hace el programa. En
 * RECIST el modelo solo lee (qué frase es qué, qué medida es cuál) y todo
 * número que no esté en el dictado o en el informe previo se descarta.
 */
import { partirFrases, plegar, pulir } from "./informe-local";

type Lang = "es" | "en" | "pt";
const idioma = (l: string): Lang => (l === "en" || l === "pt" ? l : "es");
const num = (x: number, dec: number, l: Lang) => { const s = x.toFixed(dec); return l === "en" ? s : s.replace(".", ","); };
const valor = (s: string) => parseFloat(s.replace(",", "."));
const N = "(\\d+(?:[.,]\\d+)?)";

/* ── RM cardíaca ─────────────────────────────────────────────────────── */

type Ventriculo = { vtd?: number; vts?: number; fe?: number; masa?: number };
export interface DatosCardio { peso?: number; talla?: number; fc?: number; vi: Ventriculo; vd: Ventriculo }

const VI = /ventriculo esquerdo|ventriculo izquierdo|left ventric|\b(vi|ve|lv|fevi|feve|lvef)\b/;
const VD = /ventriculo direito|ventriculo derecho|right ventric|\b(vd|rv|fevd|rvef)\b/;

export function leerCardio(dictado: string): DatosCardio {
  const t = plegar(dictado);
  const uno = (re: RegExp, s = t) => { const m = re.exec(s); return m ? valor(m[1]) : undefined; };
  const d: DatosCardio = {
    peso: uno(new RegExp(`${N}\\s*(?:kg|kilos|quilos)\\b`)),
    talla: uno(new RegExp(`${N}\\s*cm\\b(?=[^.;]*?(?:kg|talla|altura|height|lat|frec|$))`)) ?? uno(new RegExp(`(?:talla|altura|estatura|mide|height)[^\\d.;]{0,12}${N}`)),
    fc: uno(new RegExp(`(?:frecuencia|frequencia|heart rate|\\bfc\\b|\\bhr\\b)[^\\d.;]{0,15}${N}`)) ?? uno(new RegExp(`${N}\\s*(?:lpm|bpm|latidos)`)),
    vi: {}, vd: {},
  };
  if (d.talla && d.talla < 3) d.talla *= 100;
  if (d.talla && (d.talla < 100 || d.talla > 230)) d.talla = undefined;
  // Cada tramo es del último ventrículo nombrado; «aurícula» corta el tramo.
  let v: Ventriculo | null = null;
  for (const tramo of t.split(/(?=ventriculo (?:izquierdo|derecho|esquerdo|direito)|(?:left|right) ventric|\b(?:vi|vd|ve|lv|rv|fevi|feve|fevd|lvef|rvef)\b|auricul|\batri|aorta)/)) {
    if (/^(auricul|atri|aorta)/.test(tramo)) v = null;
    else if (VI.test(tramo.slice(0, 22))) v = d.vi;
    else if (VD.test(tramo.slice(0, 22))) v = d.vd;
    else if (v === null && /telediast|telessist|telesist|\bvtd\b|\bvts\b|eyeccion|ejecao|ejection/.test(tramo)) v = d.vi;
    if (!v) continue;
    // «VTD del VI»: la sigla va antes del ventrículo; se mira el tramo entero.
    v.vtd ??= uno(new RegExp(`(?:volum\\w*\\s+(?:tele|end[- ]?)diastol\\w*|telediastol\\w*|end[- ]diastolic volume|\\bvtd\\b|\\bedv\\b)[^\\d.;]{0,25}${N}\\s*(?:ml|cc)`), tramo);
    v.vts ??= uno(new RegExp(`(?:telesistol\\w*|telessistol\\w*|end[- ]systolic(?: volume)?|\\bvts\\b|\\besv\\b)[^\\d.;]{0,25}${N}\\s*(?:ml|cc)`), tramo);
    v.fe ??= uno(new RegExp(`(?:eyeccion|ejecao|ejection fraction|\\bfe(?:vi|vd|ve)?\\b|\\b(?:lv|rv)?ef\\b)[^\\d.;]{0,20}${N}\\s*(?:%|por ciento|por cento|percent)`), tramo);
    if (v === d.vi) v.masa ??= uno(new RegExp(`(?:masa|massa|mass)[^\\d.;]{0,25}${N}\\s*(?:g|gramos|gramas|grams)\\b`), tramo);
  }
  return d;
}

const C = {
  es: { tec: "Técnicas realizadas", dat: "Datos del paciente", vi: "Ventrículo izquierdo", vd: "Ventrículo derecho", au: "Aurículas", pe: "Pericardio", va: "Válvulas", lge: "Realce tardío", map: "Mapping", per: "Perfusión", str: "Strain", ot: "Otros hallazgos", sc: "Superficie corporal (Du Bois)", vs: "Volumen sistólico calculado", fe: "Fracción de eyección calculada", gc: "Gasto cardíaco calculado", ivtd: "Índice de volumen telediastólico", ivts: "Índice de volumen telesistólico", imasa: "Índice de masa", n: "normal", h: "varón", m: "mujer", fvi: "Fracción de eyección del ventrículo izquierdo del", fvd: "Fracción de eyección del ventrículo derecho del",
    base: "Sincronización vectorcardiográfica, localizadores y cine SSFP en múltiples planos", contrast: "realce tardío con gadolinio intravenoso", mapping: "mapping T1 y T2", stress: "perfusión en reposo y estrés", strain: "strain por feature-tracking" },
  en: { tec: "Techniques", dat: "Patient data", vi: "Left ventricle", vd: "Right ventricle", au: "Atria", pe: "Pericardium", va: "Valves", lge: "Late enhancement", map: "Mapping", per: "Perfusion", str: "Strain", ot: "Additional findings", sc: "Body surface area (Du Bois)", vs: "Calculated stroke volume", fe: "Calculated ejection fraction", gc: "Calculated cardiac output", ivtd: "End-diastolic volume index", ivts: "End-systolic volume index", imasa: "Mass index", n: "normal", h: "male", m: "female", fvi: "Left ventricular ejection fraction of", fvd: "Right ventricular ejection fraction of",
    base: "Vectorcardiographic gating, localizers and multiplanar SSFP cine", contrast: "late gadolinium enhancement", mapping: "T1 and T2 mapping", stress: "rest and stress perfusion", strain: "feature-tracking strain" },
  pt: { tec: "Técnicas realizadas", dat: "Dados do paciente", vi: "Ventrículo esquerdo", vd: "Ventrículo direito", au: "Átrios", pe: "Pericárdio", va: "Válvulas", lge: "Realce tardio", map: "Mapping", per: "Perfusão", str: "Strain", ot: "Outros achados", sc: "Superfície corporal (Du Bois)", vs: "Volume sistólico calculado", fe: "Fração de ejeção calculada", gc: "Débito cardíaco calculado", ivtd: "Índice de volume telediastólico", ivts: "Índice de volume telessistólico", imasa: "Índice de massa", n: "normal", h: "homem", m: "mulher", fvi: "Fração de ejeção do ventrículo esquerdo de", fvd: "Fração de ejeção do ventrículo direito de",
    base: "Sincronização vetorcardiográfica, localizadores e cine SSFP em múltiplos planos", contrast: "realce tardio com gadolínio intravenoso", mapping: "mapping T1 e T2", stress: "perfusão em repouso e estresse", strain: "strain por feature-tracking" },
} as const;

/** Los mismos rangos que usa la versión en la nube (ver cardiacMriInstructions). */
const RANGO = {
  vi: { ivtd: ["47-107", "45-93"], ivts: ["11-47", "10-38"], vs: ["55-127", "47-99"], fe: ["51-76", "52-79"], imasa: ["36-75", "30-59"] },
  vd: { ivtd: ["53-123", "48-104"], ivts: ["17-59", "13-48"], vs: ["43-146", "39-109"], fe: ["42-72", "46-74"], imasa: ["", ""] },
} as const;

const feCalculada = (v: Ventriculo) => (v.fe === undefined && v.vtd && v.vts && v.vts < v.vtd ? ((v.vtd - v.vts) / v.vtd) * 100 : undefined);

type Zona = "dat" | "vi" | "vd" | "au" | "pe" | "va" | "lge" | "map" | "per" | "str" | "ot";
function zona(frase: string, antes: Zona): Zona {
  const t = plegar(frase);
  if (/pericard/.test(t)) return "pe";
  if (/realce|late (gadolinium )?enhancement|gadolin|\blge\b|captacion/.test(t)) return "lge";
  if (/\bt1\b|\bt2\b|\becv\b|\bvec\b|mapping|mapeo|volumen extracelular/.test(t)) return "map";
  if (/perfusi|estres|stress|isquemia inducible/.test(t)) return "per";
  if (/strain|\bgls\b/.test(t)) return "str";
  if (/auricul|\batri/.test(t) && !/valv/.test(t)) return "au";
  if (/valv|mitral|tricusp|insuficiencia (aort|pulmon)|estenosis (aort|pulmon)|regurgit/.test(t)) return "va";
  if (VI.test(t)) return "vi";
  if (VD.test(t)) return "vd";
  if (/\bkg\b|kilos|frecuencia|\blpm\b|\bbpm\b|heart rate|\btalla\b|altura|height|\b(varon|mujer|hombre|male|female|homem|mulher) (de )?\d/.test(t)) return "dat";
  if (/cinesia|cinetic|kinesi|kinetic|contractil|motilidad|motility|telediast|telesist|telessist|eyeccion|ejecao|ejection|\bsept|\bmasa\b|\bmassa\b|\bmass\b|grosor|apical|inferolateral|anterolateral/.test(t)) return antes === "vd" ? "vd" : "vi";
  return "ot";
}

export function cardioLocal(dictado: string, lang: string, tecnicas: string[] = []): string {
  const l = idioma(lang), e = C[l], d = leerCardio(dictado);
  const por = new Map<Zona, string[]>();
  let ult: Zona = "ot";
  for (const f of partirFrases(dictado)) {
    ult = zona(f, ult);
    por.set(ult, [...(por.get(ult) ?? []), pulir(f)]);
  }
  const sc = d.peso && d.talla ? 0.007184 * d.peso ** 0.425 * d.talla ** 0.725 : undefined;
  const rango = (r: readonly [string, string] | readonly string[], u: string) => (r[0] ? ` (${e.n}: ${r[0]} ${u} ${e.h}; ${r[1]} ${u} ${e.m})` : "");
  const cuentas = (k: "vi" | "vd"): string[] => {
    const v = d[k], r = RANGO[k], out: string[] = [];
    const vale = v.vtd && v.vts && v.vts < v.vtd;
    const vs = vale ? v.vtd! - v.vts! : undefined, fe = feCalculada(v);
    if (sc && v.vtd) out.push(`${e.ivtd}: ${num(v.vtd / sc, 1, l)} ml/m²${rango(r.ivtd, "ml/m²")}`);
    if (sc && v.vts) out.push(`${e.ivts}: ${num(v.vts / sc, 1, l)} ml/m²${rango(r.ivts, "ml/m²")}`);
    if (vs) out.push(`${e.vs}: ${num(vs, 0, l)} ml${rango(r.vs, "ml")}`);
    if (fe) out.push(`${e.fe}: ${num(fe, 0, l)} %${rango(r.fe, "%")}`);
    if (k === "vi" && vs && d.fc) out.push(`${e.gc}: ${num((vs * d.fc) / 1000, 1, l)} l/min`);
    if (k === "vi" && sc && v.masa) out.push(`${e.imasa}: ${num(v.masa / sc, 1, l)} g/m²${rango(r.imasa, "g/m²")}`);
    return out.map((x) => `${x}.`);
  };
  const tec = [e.base, ...(["contrast", "mapping", "stress", "strain"] as const).filter((x) => tecnicas.includes(x)).map((x) => e[x])].join(", ");
  const sec = (k: Zona, extra: string[] = []) => {
    const x = [...(por.get(k) ?? []), ...extra];
    return x.length ? `${e[k]}: ${x.join(" ")}` : "";
  };
  return [
    `${e.tec}: ${tec}.`,
    sec("dat", sc ? [`${e.sc}: ${num(sc, 2, l)} m².`] : []),
    sec("vi", cuentas("vi")), sec("vd", cuentas("vd")),
    sec("au"), sec("pe"), sec("va"), sec("lge"), sec("map"), sec("per"), sec("str"), sec("ot"),
  ].filter(Boolean).join("\n");
}

/** Lo que puede ir a la conclusión: sin peso ni talla, y con la FE si la calculó el programa. */
export function cardioParaConcluir(dictado: string, lang: string): string {
  const e = C[idioma(lang)], d = leerCardio(dictado);
  const fe = (k: "vi" | "vd", txt: string) => { const x = feCalculada(d[k]); return x ? [`${txt} ${Math.round(x)} %.`] : []; };
  let ult: Zona = "ot";
  const frases = partirFrases(dictado).filter((f) => {
    ult = zona(f, ult);
    // Los volúmenes sueltos no se concluyen; lo que dicen es la fracción de eyección.
    return ult !== "dat" && !(/telediast|telesist|telessist|diastolic|\bvtd\b|\bvts\b/.test(plegar(f)) && /\d\s*(ml|cc)/i.test(f) && !/dilat|hipertrof|cinesia/i.test(f));
  }).map(pulir);
  return [...fe("vi", e.fvi), ...fe("vd", e.fvd), ...frases].join("\n");
}

/* ── RECIST ──────────────────────────────────────────────────────────── */

const ROLES = ["diana", "no_diana", "nueva", "tecnica", "clinica", "comparacion", "otro"] as const;
type Rol = (typeof ROLES)[number];
interface Diana { lugar: string; ganglio: boolean; actual: number | null; basal: number | null; previa: number | null }
interface Lectura { frases: Rol[]; dianas: Diana[]; suma_basal: number | null; suma_nadir: number | null; suma_previa: number | null }

export const esquemaRecist = (nFrases: number) => {
  const n = { type: ["number", "null"] };
  return {
    type: "object", additionalProperties: false, required: ["frases", "dianas", "suma_basal", "suma_nadir", "suma_previa"],
    properties: {
      frases: { type: "array", minItems: nFrases, maxItems: nFrases, items: { enum: ROLES } },
      dianas: { type: "array", maxItems: 5, items: { type: "object", additionalProperties: false, required: ["lugar", "ganglio", "actual", "basal", "previa"], properties: { lugar: { type: "string" }, ganglio: { type: "boolean" }, actual: n, basal: n, previa: n } } },
      suma_basal: n, suma_nadir: n, suma_previa: n,
    },
  };
};

export function promptRecist(frases: string[], basal: boolean, previo = ""): { system: string; user: string } {
  return {
    system: `Lees el dictado de un estudio RECIST 1.1 y devuelves sus datos en JSON. No calculas nada ni inventas: un dato que no está escrito es null.

"frases": para cada frase del DICTADO, en orden, qué es: "diana" (lesión diana o target), "no_diana" (lesión no diana o non-target), "nueva" (habla de lesiones nuevas, las haya o no), "tecnica", "clinica" (tumor, tratamiento), "comparacion" (estudio previo, sumas anteriores) u "otro".
"dianas": una por lesión diana, en orden. "lugar": órgano y localización como se dictan, en el mismo idioma. "ganglio": true solo si es un ganglio o adenopatía. Medidas en mm (2 cm = 20).
- "actual": la medida de hoy. Desaparecida = 0.
${basal ? '- Es el estudio BASAL: "basal" y "previa" son null.' : '- "basal": la del estudio basal. "previa": la del estudio anterior. Si solo hay una medida de antes, sin decir de cuándo, ponla en "previa" y deja "basal" null.'}
"suma_basal", "suma_nadir", "suma_previa": solo si están escritas.`,
    user: `${previo.trim() ? `INFORME PREVIO:\n${previo.trim().slice(0, 9000)}\n\n` : ""}DICTADO:\n${frases.map((f, i) => `${i + 1}. ${f}`).join("\n")}`,
  };
}

const R = {
  es: { tec: "Técnica", cli: "Información clínica", comp: "Comparación", basal: "Estudio basal", dia: "Lesiones diana", act: "actual", bas: "basal", pre: "previa", sum: "Suma de diámetros", sa: "Actual", sb: "Basal", sn: "Nadir", sp: "Previa", men: "la menor conocida", camb: "Cambio", vb: "respecto al basal", vn: "respecto al nadir", cat: "Respuesta de las lesiones diana", nd: "Lesiones no diana", cnd: "Respuesta de las lesiones no diana", nue: "Lesiones nuevas", nom: "No mencionadas en el dictado", ot: "Otros hallazgos", glo: "Respuesta global RECIST 1.1", falta: "No calculable: falta alguna medida en el dictado", sup: "si no hay lesiones nuevas", gan: "eje corto", nev: "no evaluadas" },
  en: { tec: "Technique", cli: "Clinical information", comp: "Comparison", basal: "Baseline study", dia: "Target lesions", act: "current", bas: "baseline", pre: "previous", sum: "Sum of diameters", sa: "Current", sb: "Baseline", sn: "Nadir", sp: "Previous", men: "lowest known", camb: "Change", vb: "from baseline", vn: "from nadir", cat: "Target lesion response", nd: "Non-target lesions", cnd: "Non-target lesion response", nue: "New lesions", nom: "Not mentioned in the dictation", ot: "Additional findings", glo: "Overall response RECIST 1.1", falta: "Cannot be calculated: a measurement is missing from the dictation", sup: "if there are no new lesions", gan: "short axis", nev: "not evaluated" },
  pt: { tec: "Técnica", cli: "Informação clínica", comp: "Comparação", basal: "Estudo basal", dia: "Lesões-alvo", act: "atual", bas: "basal", pre: "prévia", sum: "Soma dos diâmetros", sa: "Atual", sb: "Basal", sn: "Nadir", sp: "Prévia", men: "a menor conhecida", camb: "Variação", vb: "em relação ao basal", vn: "em relação ao nadir", cat: "Resposta das lesões-alvo", nd: "Lesões não-alvo", cnd: "Resposta das lesões não-alvo", nue: "Lesões novas", nom: "Não mencionadas no ditado", ot: "Outros achados", glo: "Resposta global RECIST 1.1", falta: "Não calculável: falta alguma medida no ditado", sup: "se não houver lesões novas", gan: "eixo curto", nev: "não avaliadas" },
} as const;

/** Los números que existen en el texto, también pasados de cm a mm. */
function numerosDe(texto: string): Set<number> {
  const s = new Set<number>();
  for (const m of texto.matchAll(/(\d+(?:[.,]\d+)?)\s*(cm)?/gi)) {
    s.add(valor(m[1]));
    if (m[2]) s.add(Math.round(valor(m[1]) * 100) / 10);
  }
  return s;
}

const NEGADA = /^\s*(no|sin|sem|nao|without|ningun\w*|nenhum\w*)\b|\bno (se|hay|new|han|existen)\b|\bsin (lesiones|evidencia)|\bsem les|\bnao (ha|se)\b/;

export function recistLocal(json: string, frases: string[], p: { basal: boolean; previo?: string; lang: string }): string | null {
  let x: Lectura;
  try { x = JSON.parse(json.slice(json.indexOf("{"), json.lastIndexOf("}") + 1)); } catch { return null; }
  if (!Array.isArray(x?.frases) || !Array.isArray(x.dianas)) return null;
  const l = idioma(p.lang), e = R[l];
  const hay = numerosDe(`${frases.join("\n")}\n${p.previo ?? ""}`);
  const t = plegar(frases.join("\n"));
  const ok = (n: unknown, cero = false) => (typeof n === "number" && (hay.has(n) || (cero && n === 0 && /desapar|resuel|ausente|disappear|resolved|no visible|ya no se/.test(t))) ? n : null);
  const dianas = x.dianas.map((d) => ({ lugar: String(d.lugar || "").trim().replace(/^./, (c) => c.toUpperCase()), ganglio: !!d.ganglio, actual: ok(d.actual, true), basal: p.basal ? null : ok(d.basal), previa: p.basal ? null : ok(d.previa) }));
  const suma = (k: "actual" | "basal" | "previa") => (dianas.length && dianas.every((d) => d[k] !== null) ? dianas.reduce((a, d) => a + d[k]!, 0) : null);

  // Lo que dicen las propias frases manda sobre la etiqueta del modelo.
  const rol = (i: number): Rol => {
    const f = plegar(frases[i]);
    if (/no[- ]?diana|non[- ]?target|nao[- ]?alvo/.test(f)) return "no_diana";
    if (/nuev[ao]s?\b|\bnew(ly)?\b|\bnov[ao]s?\b|\bapar(ec|ici)|\bsurg(e|iu|imento)|\bappear(s|ed|ance)?\b/.test(f)) return "nueva";
    // «Nueva» cambia la respuesta global a PD: no basta con que lo diga el modelo.
    return ROLES.includes(x.frases[i]) && x.frases[i] !== "nueva" && !(x.frases[i] === "otro" && /metasta|implante|carcinomatos/.test(f) && !NEGADA.test(f)) ? x.frases[i] : /metasta|implante|carcinomatos/.test(f) && !NEGADA.test(f) ? "no_diana" : "otro";
  };
  const de = (r: Rol) => frases.filter((_, i) => rol(i) === r).map(pulir);
  const nuevas = de("nueva"), nd = de("no_diana");
  const hayNuevas = nuevas.some((f) => !NEGADA.test(plegar(f)));
  const mm = (n: number) => `${num(n, n % 1 ? 1 : 0, l)} mm`;

  const sA = suma("actual");
  const out = [
    de("tecnica").length ? `${e.tec}: ${de("tecnica").join(" ")}` : "",
    de("clinica").length ? `${e.cli}: ${de("clinica").join(" ")}` : "",
    p.basal || de("comparacion").length ? `${e.comp}: ${[...(p.basal ? [`${e.basal}.`] : []), ...de("comparacion")].join(" ")}` : "",
  ];
  out.push(`${e.dia}:`);
  dianas.forEach((d, i) => out.push(`T${i + 1}. ${d.lugar}${d.ganglio ? ` (${e.gan})` : ""}: ${[
    `${e.act} ${d.actual === null ? "—" : mm(d.actual)}`,
    d.basal !== null ? `${e.bas} ${mm(d.basal)}` : "", d.previa !== null ? `${e.pre} ${mm(d.previa)}` : "",
  ].filter(Boolean).join(", ")}.`));
  // Una frase de lesión diana que el modelo no haya convertido en fila no se pierde.
  const filas = new Set(dianas.flatMap((d) => [d.actual, d.basal, d.previa]));
  const sueltas = de("diana").filter((f) => !dianas.length || [...numerosDe(f)].some((n) => n >= 5 && !filas.has(n)));
  out.push(...sueltas);

  if (p.basal) out.push(sA !== null ? `${e.sum}: ${mm(sA)}.` : `${e.sum}: ${e.falta}.`);
  let diana: "CR" | "PR" | "SD" | "PD" | null = null;
  if (!p.basal) {
    const sP = ok(x.suma_previa) ?? suma("previa");
    const sB = ok(x.suma_basal) ?? suma("basal") ?? null;
    const conocidas = [sB, sP].filter((n): n is number => n !== null);
    const nDicho = ok(x.suma_nadir), sN = nDicho ?? (conocidas.length ? Math.min(...conocidas) : null);
    out.push(sA === null ? `${e.sum}: ${e.falta}.` : `${e.sum}: ${[
      `${e.sa} ${mm(sA)}`, sB !== null ? `${e.sb} ${mm(sB)}` : "", sP !== null && sP !== sB ? `${e.sp} ${mm(sP)}` : "",
      sN !== null ? `${e.sn} ${mm(sN)}${nDicho === null ? ` (${e.men})` : ""}` : "",
    ].filter(Boolean).join("; ")}.`);
    if (sA !== null) {
      const pct = (b: number) => `${sA > b ? "+" : ""}${num(((sA - b) / b) * 100, 1, l)} %`;
      const c = [sB ? `${pct(sB)} ${e.vb}` : "", sN ? `${pct(sN)} ${e.vn} (${sA - sN > 0 ? "+" : ""}${mm(sA - sN)})` : ""].filter(Boolean);
      if (c.length) out.push(`${e.camb}: ${c.join("; ")}.`);
      if (dianas.every((d) => (d.ganglio ? d.actual! < 10 : d.actual === 0))) diana = "CR";
      else if (sN && sA >= sN * 1.2 && sA - sN >= 5) diana = "PD";
      else if (sB && sA <= sB * 0.7) diana = "PR";
      else if (sB && sN) diana = "SD";
    }
    out.push(`${e.cat}: ${diana ?? e.falta}.`);
  }
  if (nd.length) out.push(`${e.nd}: ${nd.join(" ")}`);
  // Solo es progresión si el radiólogo lo dice: RECIST la exige inequívoca.
  const ndPD = nd.some((f) => /progres/.test(plegar(f)) && !/(sin|no|sem|without|nao)\b[^.]{0,20}progres/.test(plegar(f)));
  const ndCR = nd.length > 0 && nd.every((f) => /desapar|ausente|resuel|resolv|disappear|no visible/.test(plegar(f)));
  const cND = !nd.length ? null : ndPD ? "PD" : ndCR ? "CR" : "non-CR/non-PD";
  if (!p.basal) out.push(`${e.cnd}: ${cND ?? e.nev}.`, `${e.nue}: ${nuevas.length ? nuevas.join(" ") : `${e.nom}.`}`);
  else if (nuevas.length) out.push(...nuevas);
  const otros = de("otro");
  if (otros.length) out.push(`${e.ot}: ${otros.join(" ")}`);
  if (!p.basal) {
    const g = hayNuevas || cND === "PD" || diana === "PD" ? "PD"
      : diana === null ? null
        : diana === "CR" ? (cND === null || cND === "CR" ? "CR" : "PR") : diana;
    out.push(`${e.glo}: ${g ? `${g}${!nuevas.length ? ` (${e.sup})` : ""}` : e.falta}.`);
  }
  return out.filter(Boolean).join("\n");
}

/** La conclusión RECIST sale de los hallazgos ya calculados: respuesta, sumas, no diana y nuevas. */
export function recistConclusion(findings: string, lang: string): string | null {
  const e = R[idioma(lang)];
  const linea = (k: string) => findings.split("\n").find((x) => x.toLowerCase().startsWith(`${k.toLowerCase()}:`))?.slice(k.length + 1).trim();
  const g = linea(e.glo), s = linea(e.sum);
  if (!s) return null;
  const p = [
    g ? `${e.glo}: ${g}` : "",
    `${e.sum}: ${s}${linea(e.camb) ? ` ${e.camb}: ${linea(e.camb)}` : ""}`,
    linea(e.nd) ? `${e.nd}: ${linea(e.nd)}` : "", linea(e.nue) ? `${e.nue}: ${linea(e.nue)}` : "", linea(e.ot) ? linea(e.ot)! : "",
  ].filter(Boolean);
  return p.map((x, i) => `${i + 1}. ${x}`).join("\n");
}
