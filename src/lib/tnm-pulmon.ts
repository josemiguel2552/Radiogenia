/**
 * El TNM de pulmón de la versión instalada, con reglas en vez de con el modelo.
 *
 * El modelo del ordenador lee bien qué hay, pero con la tabla delante mezclaba
 * criterios: a una masa de 47 mm con «infiltración vascular y bronquial» y
 * una lesión lítica costal aparte le puso T3 por invasión de la pared. Aquí la
 * T sale del tamaño y de las estructuras que el informe dice que la MASA
 * invade, y las lesiones a distancia cuentan en la M, no en la T.
 */
import { plegar } from "./informe-local";

const ART = "(?:(?:un|una|uno|dos|tres|cuatro|cinco|varios|varias|multiples|algun|alguna|otra|otro|pequen[oa]s?|probables?|posibles?|um|uma|dois|duas|varios|outra|the|an?|two|three|several|multiple)\\s+)*";
const LESION = "(?:micro)?(?:adenopat|adenomegal|ganglio|linfono|lesi|lesa|leso|nodul|metasta|implant|masas?\\b|massas?\\b|mass|derrame|fractur|fratur|quiste|cisto|engrosam|lymph|node|effusion|deposit|atelecta|enfisem|trombo)";
const SEP_ES = new RegExp(`(?:,\\s*|\\s+(?:y|e|con|com)\\s+)(?=${ART}${LESION})`);
/** En inglés el sustantivo va detrás: «fourth rib lytic lesion». */
const SEP_EN = new RegExp(`(?:,\\s*(?:and\\s+)?|\\s+(?:and|with)\\s+)(?=(?:(?!and\\b|with\\b|no\\b|without\\b)[\\w-]+\\s+){0,5}?${LESION})`);

/** El informe en trozos de una sola lesión cada uno: «masa…, adenopatías…, lesión lítica…». */
export function lesiones(informe: string): { texto: string; t: string }[] {
  const ingles = /\b(the|of|right|left|lobe)\b/i.test(informe);
  return informe.split(/\n|;|\.(?!\d)/).flatMap((f) => {
    const limpio = f.replace(/\*/g, "").replace(/^\s*\d+[.)]\s*/, "").trim();
    // plegar conserva la longitud salvo en los acentos combinados: se normaliza antes.
    const texto = limpio.normalize("NFC");
    const out: string[] = [];
    let resto = texto;
    for (;;) {
      const m = (ingles ? SEP_EN : SEP_ES).exec(plegar(resto));
      if (!m || !m.index || plegar(resto).length !== resto.length) break;
      out.push(resto.slice(0, m.index));
      resto = resto.slice(m.index + m[0].length);
    }
    return [...out, resto].map((x) => x.trim()).filter(Boolean).map((x) => ({ texto: x, t: plegar(x) }));
  });
}

export const NEGADO = /\b(no|sin|ni|sem|nao|nem|not|without|negative|ausencia|descarta\w*)\b/;

/* ── T ───────────────────────────────────────────────────────────────── */

const RANGO: Record<string, string> = { T1a: "≤ 1 cm", T1b: "> 1–2 cm", T1c: "> 2–3 cm", T2a: "> 3–4 cm", T2b: "> 4–5 cm", T3: "> 5–7 cm", T4: "> 7 cm" };
const ORDEN = Object.keys(RANGO);
const porTamano = (mm: number) => ORDEN[[10, 20, 30, 40, 50, 70].findIndex((x) => mm <= x)] ?? "T4";

const PARED = /pared (toracic|costal)|parede toracic|chest wall|costill|costela|\bribs?\b|arcos? costal|pericard|frenic|phrenic|pleura parietal|parietal pleura/;
const T4 = /diafragm|diaphragm|mediastin|corazon|coracao|\bheart\b|auricul|\batri|ventricul|grandes vasos|great vessel|\baort|\bcava\b|(tronco|arteria) (de la )?pulmonar|(main )?pulmonary (artery|trunk)|traque|trache|recurrente|recurrent|esofag|esophag|vertebr|\bcarina/;
const T2 = /bronquio principal|main bronch|bronquio fonte|pleura visceral|visceral pleura|cisura|fissur/;
export const INVADE = /\b(invad\w*|invas\w*|infiltra\w*|destru\w*|erosion\w*|engloba\w*|encas\w*|se extiende (?:a|hacia|hasta)|estende-se|extend\w* (?:in)?to)\b/g;

/** Las estructuras que la masa invade según el informe, sin las negadas. */
function invasion(t: string): "T2" | "T3" | "T4" | null {
  let r: "T2" | "T3" | "T4" | null = null;
  for (const m of t.matchAll(INVADE)) {
    const antes = t.slice(Math.max(0, m.index - 45), m.index);
    if (NEGADO.test(antes.split(/[,:]/).pop()!)) continue;
    // «Invade la pared sin afectar al mediastino»; «pared torácica infiltrada».
    const despues = t.slice(m.index + m[0].length).split(/\b(?:no|sin|ni|sem|nao|without|pero|mas|but|contact\w*)\b/)[0];
    const donde = despues.trim().length > 3 || !/(d[oa]s?|ed)$/.test(m[0]) ? despues : antes;
    if (T4.test(donde)) return "T4";
    if (PARED.test(donde)) r = "T3";
    else if (T2.test(donde)) r ??= "T2";
  }
  return r;
}

/** La mayor medida actual: «47 x 30 mm», «4,7 cm». Las previas no cuentan. */
export function medida(t: string): number | null {
  const actual = t.split(/\b(?:previ[oa]\w*|antes|anterior(?:mente)? (?:de )?(?=\d)|prior|previously|antes media)\b/)[0];
  const v = [...actual.matchAll(/(\d+(?:[.,]\d+)?(?:\s*[x×]\s*\d+(?:[.,]\d+)?)*)\s*(mm|cm)\b/g)]
    .flatMap((m) => m[1].split(/[x×]/).map((n) => parseFloat(n.replace(",", ".")) * (m[2] === "cm" ? 10 : 1)));
  return v.length ? Math.max(...v) : null;
}

export const MASA = /\bmas[as]s?\b|\bmassas?\b|\bmass(es)?\b|neopla|tumor|carcino|cancer/;
export const PULMON = /pulmon|\blung|bronqu|bronch|lobulo|lobo (superior|medio|inferior)|\blobe\b|lingula/;
const OTRO = /hepat|higado|figado|liver|suprarrenal|adrenal|renal|rinon|kidney|pancrea|colon|gastric|mamari|breast|tiroid|thyroid/;

/* ── M ───────────────────────────────────────────────────────────────── */

const ORGANOS: [string, RegExp][] = [
  ["hueso", /\bose[ao]s?\b|hueso|\bosso|\bbone|osseous|vertebr|costal|costill|costela|\bribs?\b|iliac[oa]|sacro|femur|humer|estern|craneal|escapul|clavicul|pelvic bone/],
  ["suprarrenal", /suprarrenal|adrenal/], ["higado", /hepat|higado|figado|\bliver/], ["cerebro", /cerebr|cerebel|encefal|\bbrain/],
  ["bazo", /\bbazo|esplenic|splen|\bbaco/], ["rinon", /\brenal|rinon|\brim\b|kidney/], ["pancreas", /pancrea/],
  ["peritoneo", /periton|epiplo|oment/], ["partes blandas", /subcutane|partes blandas|soft tissue|muscular/],
];
const BENIGNA = /quist|cyst|cisto|hemangiom|adenom|angiom|lipom|degenerativ|fractur|fratur|islote|benign|simple|granulom|calcificad|hiperplas/;
const SEGURA = /metasta|implant|litic|lytic|blastic|destructiv|infiltrativ|sospechos|suspicious|suspeit|secundari/;
const INDETERMINADA = /indetermin|inespecific|nonspecific|a caracterizar|demasiado pequen|too small/;
export const CONTIGUA = /contigu|por extension|by direct extension/;
const VARIAS = /lesiones|nodulos|metastasis (?!unic|solitari)[a-z]*s\b|metastases|metastas[eé]s|implantes|lesions|nodules|lesoes|multiples|varias|varios/;

type Lang = "es" | "en" | "pt";
const TXT: Record<Lang, { m1b: string; m1c1: string; m1c2: string; confirma: string; aparte: string; invade: Record<"T2" | "T3" | "T4", string> }> = {
  es: {
    m1b: "metástasis extratorácica única", m1c1: "varias metástasis extratorácicas en un solo sistema", m1c2: "metástasis extratorácicas en varios sistemas",
    confirma: " (si se confirma)", aparte: "Por caracterizar, no contada",
    invade: { T2: "afectación de bronquio principal o pleura visceral", T3: "invasión de pared torácica, pericardio o nervio frénico", T4: "invasión de mediastino, diafragma, grandes vasos, tráquea, esófago, vértebra o carina" },
  },
  en: {
    m1b: "single extrathoracic metastasis", m1c1: "multiple extrathoracic metastases in one organ system", m1c2: "extrathoracic metastases in several organ systems",
    confirma: " (if confirmed)", aparte: "To be characterised, not counted",
    invade: { T2: "main bronchus or visceral pleura involvement", T3: "invasion of chest wall, pericardium or phrenic nerve", T4: "invasion of mediastinum, diaphragm, great vessels, trachea, esophagus, vertebra or carina" },
  },
  pt: {
    m1b: "metástase extratorácica única", m1c1: "várias metástases extratorácicas em um só sistema", m1c2: "metástases extratorácicas em vários sistemas",
    confirma: " (se confirmado)", aparte: "Por caracterizar, não contada",
    invade: { T2: "acometimento de brônquio principal ou pleura visceral", T3: "invasão de parede torácica, pericárdio ou nervo frênico", T4: "invasão de mediastino, diafragma, grandes vasos, traqueia, esôfago, vértebra ou carina" },
  },
};

export interface Distante { organos: string[]; texto: string; segura: boolean; probada: boolean; varias: boolean; indeterminada: boolean }

/** Las lesiones fuera del órgano del tumor. `primario` es ese órgano (el pulmón si no se dice). */
export function distantes(l: { texto: string; t: string }[], primario: RegExp = PULMON): Distante[] {
  const out: Distante[] = [];
  const sitios = primario === PULMON ? ORGANOS : [...ORGANOS, ["pulmon", PULMON] as [string, RegExp]].filter(([, re]) => re.source !== primario.source);
  for (const { texto, t } of l) {
    if (NEGADO.test(t) || MASA.test(t) && primario.test(t) || /adenopat|ganglio|linfono|lymph|\bnodes?\b|derrame|effusion/.test(t) || CONTIGUA.test(t)) continue;
    if (!/lesi|lesa|leso|nodul|metasta|implant|\bmas[as]s?\b|\bmass/.test(t) || (BENIGNA.test(t) && !/metasta/.test(t))) continue;
    const organos = sitios.filter(([, re]) => re.test(t)).map(([n]) => n);
    // «Nódulo pulmonar contralateral» es M1a: se deja a lo que diga el modelo.
    if (!organos.length) continue;
    const dato = texto.replace(/^[^:]{2,60}:\s+/, "");
    const previa = out.find((x) => x.organos.join() === organos.join() && (plegar(x.texto).includes(plegar(dato)) || plegar(dato).includes(plegar(x.texto))));
    if (previa) { if (dato.length > previa.texto.length) previa.texto = dato; continue; }
    out.push({ organos, texto: dato, segura: SEGURA.test(t), probada: /metasta|implant/.test(t), varias: VARIAS.test(t), indeterminada: INDETERMINADA.test(t) });
  }
  return out;
}

/** La M y las lesiones en que se apoya, o null si el informe no basta para decirlo. */
function mDistancia(l: { texto: string; t: string }[], delModelo: string, x: (typeof TXT)[Lang]): { m: string; linea: string } | null {
  const d = distantes(l), ind = d.filter((y) => y.indeterminada && !y.probada), si = d.filter((y) => !ind.includes(y));
  // Un nódulo suprarrenal sin más no basta para contradecir una M0.
  if (!si.length || (!si.some((y) => y.segura) && !/^M1[bc]/.test(delModelo))) return null;
  const organos = new Set(si.flatMap((y) => y.organos));
  // El mismo órgano descrito en hallazgos y en conclusión no son dos metástasis.
  const m = organos.size > 1 ? "M1c2" : si.some((y) => y.varias) ? "M1c1" : "M1b";
  const criterio = { M1b: x.m1b, M1c1: x.m1c1, M1c2: x.m1c2 }[m]! + (si.every((y) => y.probada) ? "" : x.confirma);
  const textos = [...new Map([...organos].flatMap((o) => si.filter((y) => y.organos.includes(o)).slice(0, 1)).map((y) => [y.texto, y])).keys()];
  return { m, linea: `${m}: ${criterio} — ${textos.join("; ")}${ind.length ? `. ${x.aparte}: ${[...new Set(ind.map((y) => y.texto))].join("; ")}` : ""}` };
}

/* ── Estadio ─────────────────────────────────────────────────────────── */

/**
 * IASLC 9.ª edición. N2 se divide en N2a (una estación) y N2b (varias); si el
 * informe no lo aclara y el estadio cambia, se dan los dos.
 */
export function estadioPulmon(t: string, n: string, m: string): string | null {
  if (/^M1[ab]/.test(m)) return "IVA";
  if (/^M1/.test(m)) return /^M1c/.test(m) ? "IVB" : null;
  const T = +t[1], N = +n[1];
  if (!(T >= 1 && N >= 0)) return null;
  if (N === 3) return T >= 3 ? "IIIC" : "IIIB";
  if (N === 2) {
    const a = ["IIB", "IIIA", "IIIA", "IIIB"][T - 1], b = ["IIIA", "IIIB", "IIIB", "IIIB"][T - 1];
    return /^N2a/.test(n) ? a : /^N2b/.test(n) || a === b ? b : `${a} (N2a) / ${b} (N2b)`;
  }
  if (N === 1) return ["IIA", "IIB", "IIIA", "IIIA"][T - 1];
  if (T === 1) return { T1a: "IA1", T1b: "IA2", T1c: "IA3" }[t] ?? null;
  return T === 2 ? ({ T2a: "IB", T2b: "IIA" }[t] ?? null) : T === 3 ? "IIB" : "IIIA";
}

const LINEA = (l: "T" | "N" | "M") => new RegExp(`^(\\s*-?\\s*)(${l}\\d[a-c]?\\d?)\\b.*$`, "m");
const ESTADIO = /((?:estadio|estádio|stage)\s+)([0IV]+[A-C]?\d?)\b/i;

/** Rehace la T, la M y el estadio de un bloque «TNM de pulmón» con lo que dice el informe. */
export function corregirPulmon(bloque: string, informe: string): string {
  const titulo = bloque.split("\n")[0];
  if (!/pulm|lung/i.test(titulo)) return bloque;
  const x = TXT[/stage/i.test(titulo) ? "en" : /estádio|pulmão/i.test(titulo) ? "pt" : "es"];
  const l = lesiones(informe);
  let out = bloque;

  const lt = LINEA("T").exec(out);
  const masas = l.filter((y) => MASA.test(y.t) && !(OTRO.test(y.t) && !PULMON.test(y.t)) && !/metasta/.test(y.t));
  const primaria = masas.find((y) => PULMON.test(y.t) && medida(y.t)) ?? masas.find((y) => medida(y.t));
  const dato = lt ? lt[0].split("—").pop()!.trim() : "";
  const mm = (primaria && medida(primaria.t)) ?? (lt ? medida(plegar(dato)) : null);
  if (lt && mm) {
    // La invasión se busca en la masa y en las frases que no hablan de otra lesión.
    const inv = l.filter((y) => !/adenopat|ganglio|linfono|lymph|\bnodes?\b/.test(y.t) && !(OTRO.test(y.t) && !PULMON.test(y.t)))
      .map((y) => (/atelectas\w* (obstruct|postobstruct|completa)|(neumonitis|pneumonit\w*) (obstruct|postobstruct)|obstructive (atelect|pneumonit)/.test(y.t) && !NEGADO.test(y.t) ? "T2" as const
        : CONTIGUA.test(y.t) && PARED.test(y.t) && !NEGADO.test(y.t) ? "T3" as const : invasion(y.t))).filter((y) => y !== null).sort().pop();
    const satelite = l.some((y) => /nodul/.test(y.t) && /satelit|mismo lobulo|same lobe|mesmo lobo/.test(y.t) && !NEGADO.test(y.t));
    const t = porTamano(mm), minima = inv === "T2" ? "T2a" : inv ?? (satelite ? "T3" : "T1a");
    const manda = ORDEN.indexOf(minima) > ORDEN.indexOf(t);
    const criterio = !manda ? RANGO[t] : inv ? x.invade[inv] : { es: "nódulo separado en el mismo lóbulo", en: "separate nodule in the same lobe", pt: "nódulo separado no mesmo lobo" }[x === TXT.en ? "en" : x === TXT.pt ? "pt" : "es"];
    const final = manda ? minima : t;
    if (final !== lt[2] || !manda) out = out.replace(lt[0], () => `${lt[1]}${final}: ${criterio} — ${primaria ? primaria.texto.replace(/^[^:]{2,60}:\s+/, "") : dato}`);
  }

  const lm = LINEA("M").exec(out), md = lm && mDistancia(l, lm[2], x);
  if (lm && md) out = out.replace(lm[0], () => `${lm[1]}${md.linea}`);

  const t = LINEA("T").exec(out)?.[2], n = LINEA("N").exec(out)?.[2], m = LINEA("M").exec(out)?.[2];
  const e = t && n && m ? estadioPulmon(t, n, m) : null;
  return e ? out.replace(ESTADIO, (_, a: string) => `${a}${e}`) : out;
}

/**
 * Quita de la conclusión un TNM aplicado antes. Volver a clasificar leía el
 * anterior como si fuera parte del informe, y aplicarlo dos veces lo repetía.
 */
export function sinTNM(conclusion: string): string {
  const out: string[] = [];
  let dentro = false;
  for (const l of conclusion.split("\n")) {
    if (/^\s*[-•]?\s*TNM\b.*(\b(estadio|estádio|stage)\b|:\s*[0IV]+[A-C]?\d?\b)/i.test(l)) { dentro = true; continue; }
    if (dentro && /^\s*-?\s*[TNM]([0-4x]|is)[a-d]?\d?\b/i.test(l)) continue;
    if (l.trim()) dentro = false;
    out.push(l);
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim();
}
