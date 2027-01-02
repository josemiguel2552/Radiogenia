/**
 * El TNM de los demás tumores, comprobado contra el informe. Los mismos
 * fallos que en el pulmón: una T más alta de lo que da el tamaño por una
 * invasión que nadie ha descrito, una metástasis escrita y una M0 debajo, una
 * lesión indeterminada contada como metástasis, o un estadio que no sale de
 * la T, la N y la M que lo acompañan.
 *
 * Solo se toca lo que el informe contradice sin duda; lo demás se deja.
 */
import { estadio, type Tumor } from "./clasificaciones";
import { plegar } from "./informe-local";
import { CONTIGUA, distantes, INVADE, lesiones, MASA, medida, NEGADO } from "./tnm-pulmon";

type Lang = "es" | "en" | "pt";

interface Ficha {
  tumor: Tumor | "tiroides" | "esofago";
  titulo: RegExp; organo: RegExp;
  /** T por tamaño: [hasta mm, categoría, criterio]; la última no tiene tope. */
  tamano?: [number, string, string][];
  /** Lo que tiene que decir el informe para pasar de la T por tamaño. */
  invade?: RegExp;
}

const FICHAS: Ficha[] = [
  {
    tumor: "mama", titulo: /\bmama|breast/, organo: /\bmamas?\b|mamari|breast|cuadrante|quadrant/,
    tamano: [[5, "T1a", "> 1–5 mm"], [10, "T1b", "> 5–10 mm"], [20, "T1c", "> 10–20 mm"], [50, "T2", "> 20–50 mm"], [Infinity, "T3", "> 50 mm"]],
    invade: /pared (toracic|costal)|parede toracic|chest wall|intercostal|serrato|costill|costela|\bribs?\b|\bpiel\b|\bpele\b|\bskin\b|cutane|ulcer|inflamatori|inflammatory|piel de naranja|peau/,
  },
  {
    tumor: "rinon", titulo: /\brenal|rinon|\brim\b|kidney/, organo: /\brenal|rinon|\brim\b|\brins\b|kidney/,
    tamano: [[40, "T1a", "≤ 4 cm"], [70, "T1b", "> 4–7 cm"], [100, "T2a", "> 7–10 cm"], [Infinity, "T2b", "> 10 cm"]],
    invade: /\bvena|\bvein|venos|\bveia|\bcava\b|\bivc\b|\bvci\b|grasa|gordura|\bfat\b|perirrenal|perirenal|perinefri|perinephri|\bseno\b|\bsinus\b|\bseio\b|pielocali|pelvicalic|calic|calyc|gerota|suprarrenal|adrenal|\bpsoas|trombo|thromb/,
  },
  {
    tumor: "pancreas", titulo: /pancrea/, organo: /pancrea|uncinad|uncinate/,
    tamano: [[20, "T1", "≤ 2 cm"], [40, "T2", "> 2–4 cm"], [Infinity, "T3", "> 4 cm"]],
    invade: /celiac|mesenterica superior|superior mesenteric|\bams\b|\bsma\b|arteria hepatica|hepatic artery|artery|arteri/,
  },
  {
    tumor: "tiroides", titulo: /tiroid|thyroid|tireoid/, organo: /tiroid|thyroid|tireoid|istmo|isthmus/,
    tamano: [[20, "T1", "≤ 2 cm"], [40, "T2", "> 2–4 cm"], [Infinity, "T3a", "> 4 cm"]],
    invade: /extratiroid|extrathyroid|extratireoid|musculatura|musculos|\bmuscle|strap|pretiroid|laring|laryn|traque|trache|esofag|esophag|recurrent|carotid|prevertebral|mediastin|subcutane/,
  },
  { tumor: "colon", titulo: /colon|colorrect|colorect|sigm|\brect|\breto\b|ciego|cecum/, organo: /\bcolon|\bcolic|sigm|\brect(o|al|um)\b|\breto\b|ciego|cecum|\bceco\b/ },
  { tumor: "estomago", titulo: /gastric|estomago|stomach/, organo: /gastric|estomago|stomach|antro|antrum|\bpilor|pylor/ },
  { tumor: "vejiga", titulo: /vejiga|bexiga|(?<!gall)bladder|urotel/, organo: /vejiga|bexiga|vesical|(?<!gall)bladder/ },
  { tumor: "prostata", titulo: /prostat/, organo: /prostat/ },
  { tumor: "higado", titulo: /higado|hepat|figado|\bliver|\bchc\b|\bhcc\b/, organo: /higado|hepat|figado|\bliver/ },
  { tumor: "esofago", titulo: /esofag|esophag/, organo: /esofag|esophag|union gastro/ },
  { tumor: "vesicula", titulo: /vesicula(?! semin)|gallbladder/, organo: /vesicula|gallbladder/ },
  { tumor: "cervix", titulo: /cervix|cuello (uterino|del utero)|colo do utero|colo uterino/, organo: /cervix|cervical|cuello|colo do utero/ },
  { tumor: "endometrio", titulo: /endometri/, organo: /endometri|\buter/ },
  { tumor: "laringe", titulo: /laring|laryn|glot/, organo: /laring|laryn|glot|cuerda|vocal/ },
  { tumor: "pulmon", titulo: /pulm|lung/, organo: /pulm|lung/ },
];

const TXT: Record<Lang, { n1: string; met: string; confirma: string; aparte: string; m0: string; grasa: string }> = {
  es: { n1: "adenopatías axilares ipsilaterales, sin que se describan fijas", confirma: " (si se confirma)", met: "metástasis a distancia", aparte: "Por caracterizar, no contada", m0: "sin metástasis demostradas", grasa: "se extiende a la grasa, sin peritoneo ni otros órganos" },
  en: { n1: "ipsilateral axillary nodes, not described as fixed", confirma: " (if confirmed)", met: "distant metastasis", aparte: "To be characterised, not counted", m0: "no proven metastasis", grasa: "extends into the fat, no peritoneum or other organs" },
  pt: { n1: "adenopatias axilares ipsilaterais, não descritas como fixas", confirma: " (se confirmado)", met: "metástase à distância", aparte: "Por caracterizar, não contada", m0: "sem metástases demonstradas", grasa: "estende-se à gordura, sem peritônio nem outros órgãos" },
};

const LINEA = (l: "T" | "N" | "M") => new RegExp(`^(\\s*[-•]?\\s*)(${l}(?:is|[0-4][a-d]?\\d?(?:mi)?))\\b.*$`, "m");
/** «estadio IIB» (local) o «TNM mama: IIB» (web). */
const ESTADIO = /((?:\b(?:estadio|estádio|stage)\s+|^[^\n:]*TNM[^\n:]*:\s*))(0(?:is|a)?|[IV]+[A-C]?\d?)\b(?!\s*\/)/i;
const NORMAL = /permeabl|conservad|normal|respetad|libre|preserv|patent|intact|integr|sin alteracion|unremarkable/;

/** El órgano vecino aparece en el informe como algo afectado, no como normal ni negado. */
function afectado(l: { t: string }[], organo: RegExp, estructuras: RegExp): boolean {
  return l.some(({ t }) => {
    // Una lesión aparte («lesión lítica en la costilla») no es invasión.
    if (/metasta|lesi|lesa|nodul|adenopat|linfono|lymph/.test(t) && !(MASA.test(t) && organo.test(t)) && !CONTIGUA.test(t) && !new RegExp(INVADE.source).test(t)) return false;
    for (const m of t.matchAll(new RegExp(estructuras.source, "g"))) {
      const antes = t.slice(Math.max(0, m.index - 60), m.index).split(/[,:]/).pop()!;
      // Contactar no es invadir, salvo en la arteria del páncreas, donde el contacto es el criterio.
      if (!organo.test("pancreas") && /contact|adyacente|adjacent|proxim|\bcerca|\bnear\b|abut/.test(antes) && !new RegExp(INVADE.source).test(antes)) continue;
      if (!NEGADO.test(antes) && !NORMAL.test(t.slice(m.index, m.index + 50))) return true;
    }
    return false;
  });
}

/** Tumores con tabla propia que no está en la base: los del mismo órgano no les valen. */
const OTRA_TABLA = /colangio|cholangio|neuroendocrin|carcinoid|\bgist\b|estroma|stromal|linfoma|lymphoma|sarcoma|melanoma|mesoteli|pelvis renal|renal pelvis|ureter|urotelial renal|ampul|ampol|\banal\b|canal anal|medular|medullary|anaplas|timo|thym/;

export function fichaDe(titulo: string): Ficha | undefined {
  const t = plegar(titulo);
  if (OTRA_TABLA.test(t)) return undefined;
  return FICHAS.find((f) => f.titulo.test(t));
}

const idioma = (titulo: string): Lang => (/\bstage\b/i.test(titulo) ? "en" : /estádio/i.test(titulo) ? "pt" : "es");

/** Rehace la T por tamaño, la M y el estadio de un bloque TNM que no es de pulmón. */
export function corregirTNM(bloque: string, informe: string): string {
  const titulo = bloque.split("\n")[0], f = fichaDe(titulo);
  if (!f || f.tumor === "pulmon") return bloque;
  const x = TXT[idioma(titulo)], l = lesiones(informe);
  let out = bloque, mia = false;

  // T
  const lt = LINEA("T").exec(out);
  const masas = l.filter((y) => !/metasta|adenopat|linfono|lymph/.test(y.t) && f.organo.test(y.t) && (MASA.test(y.t) || /nodul|lesi|lesa/.test(y.t)) && medida(y.t));
  const dato = lt ? lt[0].split("—").slice(1).join("—").trim() : "";
  if (lt && f.tamano && f.invade) {
    // Con varios tumores medidos no se sabe cuál estadifica: se queda el del modelo.
    const medidas = new Set(masas.map((y) => medida(y.t)!));
    const mm = medidas.size === 1 ? [...medidas][0] : null;
    if (mm && !afectado(l, f.organo, f.invade)) {
      const [, t, criterio] = f.tamano.find(([tope]) => mm <= tope)!;
      // T1, sin más, es válida si el tamaño da T1a, T1b o T1c.
      if (lt[2] !== t && !(t.startsWith(lt[2]) && lt[2].length === 2) && !(f.tumor !== "mama" && lt[2].startsWith(t) && t === "T1")) {
        out = out.replace(lt[0], () => `${lt[1]}${t}: ${criterio} — ${masas[0].texto.replace(/^[^:]{2,60}:\s+/, "")}`);
      }
    }
  }
  if (lt && f.tumor === "colon" && /^T4/.test(lt[2])) {
    const peritoneo = afectado(l, f.organo, /periton(?!eal (fat|grasa))|serosa/);
    const organo = l.some(({ t }) => [...t.matchAll(INVADE)].some((m) => !NEGADO.test(t.slice(Math.max(0, m.index - 45), m.index).split(/[,:]/).pop()!)
      && /vejiga|bexiga|bladder|utero|uterus|ovari|prostat|vagin|vesicula semin|seminal|delgado|small bowel|ileon|duoden|pared abdominal|abdominal wall|psoas|sacro|sacrum|urete|higado|liver|estomago|stomach|bazo|spleen|organ/.test(t.slice(m.index))))
      || /fistul/.test(plegar(informe));
    const grasa = /grasa|gordura|\bfat\b|pericol|perirrect|perirect|mesorrect|mesorect/.test(plegar(informe));
    if (!peritoneo && !organo && grasa) out = out.replace(lt[0], () => `${lt[1]}T3: ${x.grasa} — ${dato}`);
  }

  // N de mama: N2a son ganglios fijos y N2b o N3 están fuera de la axila. El
  // modelo escribió «N2a: fijas» con dos adenopatías axilares sin más.
  const ln = LINEA("N").exec(out);
  if (ln && f.tumor === "mama" && /^N[23]/.test(ln[2])) {
    const si = plegar(informe).split(/[.;\n]+/).filter((y) => /adenopat|ganglio|linfono|lymph|\bnodes?\b/.test(y) && !NEGADO.test(y)).join(". ");
    if (/axil/.test(si) && !/\bfij[ao]|\bfix[ao]s?\b|\bfixed|conglomera|matted|coalesc|mamari[ao] intern|internal mammary|infraclav|supraclav|subclav|nivel iii|level iii|retropector/.test(si)) {
      out = out.replace(ln[0], () => `${ln[1]}N1: ${x.n1} — ${ln[0].split("—").slice(1).join("—").trim()}`);
    }
  }

  // M
  const lm = LINEA("M").exec(out);
  if (lm) {
    const d = distantes(l, f.organo).filter((y) => !f.organo.test(plegar(y.texto)) || y.probada);
    // «Metástasis hepáticas» de un tumor de hígado no está a distancia.
    const fuera = d.map((y) => ({ ...y, organos: y.organos.filter((o) => o !== f.tumor) })).filter((y) => y.organos.length);
    const probadas = fuera.filter((y) => y.probada ? !y.indeterminada || y.segura : y.segura && !y.indeterminada);
    const dudosas = fuera.filter((y) => y.indeterminada && !y.probada);
    const t = plegar(informe).split(/[.;\n]+/).filter((y) => !NEGADO.test(y)).join(". ");
    const otraPrueba = /metasta|carcinomatos|implant|supraclav|retroperiton|inguinal|omental|epiplo|derrame|ascit|effusion|litic|lytic|blastic|sospechos|suspicious|suspeit/.test(t);
    const aparte = dudosas.length ? `. ${x.aparte}: ${dudosas.filter((y, i) => dudosas.findIndex((z) => z.organos.join() === y.organos.join()) === i).map((y) => y.texto).join("; ")}` : "";
    if (lm[2] === "M0" && probadas.length) {
      const organos = new Set(probadas.flatMap((y) => y.organos));
      const m = f.tumor === "colon" ? (organos.has("peritoneo") ? "M1c" : organos.size > 1 ? "M1b" : "M1a")
        : f.tumor === "vejiga" ? "M1b" : f.tumor === "prostata" ? (organos.size === 1 && organos.has("hueso") ? "M1b" : "M1c") : "M1";
      out = out.replace(lm[0], () => `${lm[1]}${m}: ${x.met}${probadas.some((y) => y.probada) ? "" : x.confirma} — ${[...new Set(probadas.map((y) => y.texto))].join("; ")}${aparte}`);
      mia = true;
    } else if (lm[2] !== "M0" && !fuera.some((y) => !y.indeterminada) && dudosas.length && !otraPrueba) {
      out = out.replace(lm[0], () => `${lm[1]}M0: ${x.m0}${aparte}`);
    } else if (lm[2] === "M0" && aparte && !lm[0].includes(x.aparte)) {
      out = out.replace(lm[0], () => `${lm[1]}M0: ${x.m0}${aparte}`);
    }
  }
  return cuadrarEstadio(out, mia);
}

/**
 * El estadio que sale de la T, la N y la M escritas debajo. También vale para
 * la web. Si alguna está condicionada («M1a SI se confirma») no se toca.
 */
export function cuadrarEstadio(bloque: string, firme = false): string {
  const titulo = bloque.split("\n")[0], e = ESTADIO.exec(titulo), f = fichaDe(titulo);
  if (!/TNM/i.test(titulo) || !e || !f || f.tumor === "tiroides" || f.tumor === "esofago") return bloque;
  const ls = (["T", "N", "M"] as const).map((c) => LINEA(c).exec(bloque));
  const lm = ls[2];
  if (!lm) return bloque;
  const condicional = !firme && ls.some((m) => m && /\b(SI|IF|SE)\b|\bsi se confirma\b|\bif confirmed\b|\bse confirmad/.test(m[0]));
  if (condicional) return bloque;
  // Próstata: con ganglios o metástasis el estadio no necesita el PSA.
  const r = estadio(f.tumor, ls[0]?.[2] ?? "", ls[1]?.[2] ?? "N0", lm[2])
    // Con M1 sin subcategoría se respeta cualquier IV que ya venga puesto.
    ?? (lm[2].startsWith("M1") && !e[2].toUpperCase().startsWith("IV") ? "IV" : null);
  if (!r || (!ls[1] && !lm[2].startsWith("M1")) || e[2].toUpperCase() === r) return bloque;
  // «IIIA (N2a) / IIIB (N2b)»: si el título ya matiza, se deja.
  if (r.includes("/") && /[(/]/.test(titulo)) return bloque;
  return bloque.replace(titulo, () => titulo.replace(ESTADIO, (_, a: string) => `${a}${r}`));
}

const ORGANO: RegExp[] = [/cerebr|encefal|\bbrain/, /hepat|higado|figado|\bliver/, /suprarrenal|adrenal/, /\bose[ao]|hueso|\bosso|\bbone|vertebr|esquelet|skelet/, /pulmon|\blung/, /periton/];
/** «M0: sin lesiones en cerebro» cuando el cerebro no sale en el informe: se queda la M0 sin la coletilla. */
export function m0SinInventos(bloque: string, informe: string, lang: Lang): string {
  const m = LINEA("M").exec(bloque), t = plegar(informe);
  if (!m || m[2] !== "M0" || !ORGANO.some((re) => re.test(plegar(m[0])) && !re.test(t))) return bloque;
  return bloque.replace(m[0], () => `${m[1]}M0: ${TXT[lang].m0}`);
}

/** Lo mismo para una respuesta entera con varios sistemas. */
export function cuadrarEstadios(texto: string): string {
  return texto.split(/\n(?=\s*[-•]?\s*(?:TNM|[A-Z]+-RADS|Bosniak|Fazekas|Fisher|ASPECTS)\b)/).map((b) => cuadrarEstadio(b)).join("\n");
}
