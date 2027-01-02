/**
 * TI-RADS y LI-RADS calculados por el programa a partir de lo que describe el
 * informe. El modelo del ordenador acertaba la categoría y sumaba mal: escribió
 * «7 puntos» junto a cinco valores que sumaban 13, uno de ellos equivocado.
 *
 * Solo con un nódulo o una lesión y los rasgos necesarios escritos; si no,
 * null, y se queda lo que dijo el modelo.
 */
import { lirads, TIRADS_MM, tiradsNivel, type RasgoLirads } from "./clasificaciones";
import { plegar } from "./informe-local";
import { medida, NEGADO } from "./tnm-pulmon";

type Lang = "es" | "en" | "pt";

/** Cada trozo entre comas: la negación de uno no alcanza al siguiente. */
const trozos = (t: string) => t.split(/[,;:\n]|\.(?!\d)|\b(?:y|e|and|con|com|with|pero|mas(?! (?:alto|ancho|largo))|but)\b/).map((x) => x.trim()).filter(Boolean);
/** «Sin lavado ni cápsula»: una negación con «ni» u «or» sí sigue. */
function dice(t: string, re: RegExp): boolean {
  let negada = false;
  for (const x of trozos(t)) {
    // Solo cuenta la negación que va delante: «realce arterial no periférico» es realce.
    const m = re.exec(x);
    if (m && !NEGADO.test(x.slice(0, m.index)) && !(negada && /^(ni|nem|or|o|ou)\b/.test(x))) return true;
    negada = NEGADO.test(x);
  }
  return false;
}

const mmTexto = (mm: number, lang: Lang) => (mm >= 10 ? `${(mm / 10).toLocaleString(lang === "en" ? "en" : "es", { minimumFractionDigits: 1 })} cm` : `${mm} mm`);

/* ── TI-RADS ─────────────────────────────────────────────────────────── */

type Rasgo = [RegExp, number, Record<Lang, string>];
const COMPOSICION: Rasgo[] = [
  [/espongiform|spongiform/, 0, { es: "espongiforme", en: "spongiform", pt: "espongiforme" }],
  [/mixt|mist[oa]|solido-?\s?quist|quistico-?\s?solid|parcialmente quist|mixed|partially cystic|solid-?cystic/, 1, { es: "mixto", en: "mixed", pt: "misto" }],
  [/solid/, 2, { es: "sólido", en: "solid", pt: "sólido" }],
  [/quistic|cistic|cystic|\bquiste|\bcisto|\bcyst/, 0, { es: "quístico", en: "cystic", pt: "cístico" }],
];
const ECOGENICIDAD: Rasgo[] = [
  [/(muy|marcadamente|intensamente|very|markedly|muito|acentuadamente) hip?oec/, 3, { es: "muy hipoecoico", en: "very hypoechoic", pt: "muito hipoecoico" }],
  [/(very|markedly) hypoec/, 3, { es: "muy hipoecoico", en: "very hypoechoic", pt: "muito hipoecoico" }],
  [/hipoec|hypoec/, 2, { es: "hipoecoico", en: "hypoechoic", pt: "hipoecoico" }],
  [/isoec|hiperec|hyperec/, 1, { es: "iso/hiperecoico", en: "iso/hyperechoic", pt: "iso/hiperecoico" }],
  [/anec/, 0, { es: "anecoico", en: "anechoic", pt: "anecoico" }],
];
const FORMA = /mas alto que ancho|mais alto que largo|taller[- ]than[- ]wide|taller than it is wide/;
const MARGEN: Rasgo[] = [
  [/extension extratiroid|invasion extratiroid|extrathyroidal|extensao extratireoid/, 3, { es: "extensión extratiroidea", en: "extrathyroidal extension", pt: "extensão extratireoidiana" }],
  [/lobulad|irregular|lobulated|espiculad|spiculated/, 2, { es: "margen lobulado o irregular", en: "lobulated or irregular margin", pt: "margem lobulada ou irregular" }],
];
const FOCOS: Rasgo[] = [
  [/microcalcif|focos? ecogenicos? puntiform|focos? hiperecogenicos? puntiform|punctate echogenic|focos? ecogenicos? puntiformes/, 3, { es: "microcalcificaciones", en: "punctate echogenic foci", pt: "microcalcificações" }],
  [/calcificacion(es)? (perifericas?|en anillo|en cascara)|calcificac(ao|oes) perifericas?|rim calcif|peripheral calcif/, 2, { es: "calcificación periférica", en: "rim calcification", pt: "calcificação periférica" }],
  [/macrocalcif|calcificaciones? gruesa|coarse calcif|calcificac(ao|oes) grosseira/, 1, { es: "macrocalcificaciones", en: "macrocalcifications", pt: "macrocalcificações" }],
];

export function tiradsInforme(informe: string, lang: Lang): string | null {
  // Si el radiólogo ya puso la categoría, es la suya.
  if (/ti-?rads\W*(tr\W*)?[1-5]|\btr-?\s?[1-5]\b/.test(plegar(informe))) return null;
  // Solo la parte del tiroides: los adjetivos de otra sección no puntúan.
  const frases = plegar(informe).split(/\n|\.(?!\d)/).map((f) => f.trim()).filter(Boolean);
  const nod = frases.filter((f) => /nodul/.test(f) && !/pulmon|suprarrenal|mama|hepat/.test(f) && !(NEGADO.test(f.split(/nodul/)[0]) && !/\d/.test(f)));
  const medidas = new Set(nod.map((f) => medida(f)).filter((x) => x !== null));
  // Varios nódulos: no se sabe a cuál pertenece cada rasgo.
  if (!nod.length || medidas.size > 1 || nod.some((f) => /nodulos|nodules/.test(f))) return null;
  // Lo que sigue al nódulo sin nombrar otra cosa también lo describe («Presenta microcalcificaciones»).
  const t = frases.filter((f) => nod.includes(f) || (!/:/.test(f) && !/ganglio|adenopat|lymph|linfono|lobulo|parenquima|istmo/.test(f) && /microcalcif|ecogen|ecoic|margen|borde|bordo|alto que ancho|calcific|taller/.test(f))).join(". ");
  const uno = (rs: Rasgo[]) => rs.find(([re]) => dice(t, re));
  const c = uno(COMPOSICION), e = uno(ECOGENICIDAD);
  if (!c || (c[1] !== 0 && !e)) return null;
  const sumandos: [string, number][] = [[c[2][lang], c[1]]];
  // Quístico o espongiforme: 0 puntos y no se añade nada más.
  if (c[1] !== 0) {
    sumandos.push([e![2][lang], e![1]]);
    if (dice(t, FORMA)) sumandos.push([{ es: "más alto que ancho", en: "taller-than-wide", pt: "mais alto que largo" }[lang], 3]);
    const m = uno(MARGEN);
    if (m) sumandos.push([m[2][lang], m[1]]);
    for (const f of FOCOS) if (dice(t, f[0])) sumandos.push([f[2][lang], f[1]]);
  }
  const puntos = sumandos.reduce((s, [, n]) => s + n, 0), nivel = tiradsNivel(puntos), umbral = TIRADS_MM[nivel];
  const mm = [...medidas][0] ?? null;
  const T = {
    es: { p: "puntos", no: "No requiere PAAF", paaf: "PAAF indicada", control: "Control ecográfico; PAAF solo desde", nada: "Por tamaño no requiere PAAF ni control (control desde", desde: "PAAF desde", seg: "control desde" },
    en: { p: "points", no: "No FNA needed", paaf: "FNA indicated", control: "Ultrasound follow-up; FNA only from", nada: "Below the size for FNA or follow-up (follow-up from", desde: "FNA from", seg: "follow-up from" },
    pt: { p: "pontos", no: "Não requer PAAF", paaf: "PAAF indicada", control: "Controle ecográfico; PAAF só a partir de", nada: "Pelo tamanho não requer PAAF nem controle (controle a partir de", desde: "PAAF a partir de", seg: "controle a partir de" },
  }[lang];
  const conducta = !umbral ? T.no
    : mm === null ? `${T.desde} ${mmTexto(umbral.paaf, lang)}; ${T.seg} ${mmTexto(umbral.control, lang)}`
      : mm >= umbral.paaf ? `${T.paaf} (${mm} mm, ≥ ${mmTexto(umbral.paaf, lang)})`
        : mm >= umbral.control ? `${T.control} ${mmTexto(umbral.paaf, lang)} (${mm} mm)`
          : `${T.nada} ${mmTexto(umbral.control, lang)})`;
  return `- TI-RADS: ${nivel} — ${puntos} ${T.p} (${sumandos.map(([n, v]) => `${n} ${v}`).join(" + ")}). ${conducta}.`;
}

/* ── LI-RADS ─────────────────────────────────────────────────────────── */

/** La categoría LR-3 a LR-5 según la tabla, o null si el informe no basta o apunta a LR-M o LR-TIV. */
export function liradsInforme(informe: string): "LR-3" | "LR-4" | "LR-5" | null {
  if (/\blr-?\s?[1-5m]\b|li-?rads\W*[1-5]/.test(plegar(informe))) return null;
  const frases = plegar(informe).split(/\n|\.(?!\d)/).map((f) => f.trim()).filter(Boolean);
  const les = frases.filter((f) => /lesi|lesa|nodul|\bmas[as]\b|\bmassa|\bmass\b|observa/.test(f) && /hepat|higado|figado|liver|segment/.test(f) && medida(f));
  const medidas = new Set(les.map((f) => medida(f)!));
  if (medidas.size !== 1 || les.some((f) => /lesiones|nodulos|lesions|nodules|lesoes/.test(f))) return null;
  const t = frases.filter((f) => les.includes(f) || /lavado|washout|lavagem|capsul|realce|arterial|crecimiento|growth|crescimento/.test(f)).join(". ");
  if (dice(t, /en anillo|\brim\b(?! of)|targetoid|en diana|em alvo|em anel|trombo tumoral|tumor in vein|invasion (vascular|portal)/)) return null;
  const ARTERIAL = /(hiperrealce|hipercaptacion|realce|captacion|hyperenhancement|enhancement|hiper-?realce|hipervascular|hypervascular)[^,.]*(arterial)|arterial[^,.]*(hiperrealce|hipercaptacion|realce|captacion|enhanc|hyperenhanc|hipervascular)|\baphe\b|hipervascular en fase arterial/;
  // Sin hablar de la fase arterial no hay LI-RADS.
  if (!/arterial|\baphe\b/.test(t)) return null;
  const rasgos: RasgoLirads[] = [];
  if (dice(t, /lavado|washout|lavagem/)) rasgos.push("washout");
  if (dice(t, /capsul/)) rasgos.push("capsule");
  if (dice(t, /crecimiento umbral|threshold growth|crescimento limiar|(crecimiento|aumento|growth)[^,.]*(≥ ?)?50 ?%/)) rasgos.push("growth");
  return lirads(dice(t, ARTERIAL), [...medidas][0], rasgos);
}
