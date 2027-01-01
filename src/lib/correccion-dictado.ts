/**
 * Corrección inmediata del dictado en la versión descargable.
 *
 * Sin modelo de lenguaje: reglas fijas sobre errores típicos del
 * reconocimiento de voz (términos partidos, homófonos, tildes, unidades,
 * comandos de voz y puntuación). Tarda microsegundos, no compite con la
 * generación del informe por la CPU y no puede inventar nada: solo
 * sustituye formas que no son palabras médicas por las que sí lo son.
 */

import { inventa, nucleo, plegar } from "./informe-local";

type Regla = [RegExp, string];

const ES: Regla[] = [
  // Términos partidos por el reconocedor.
  ...[
    ["hipo intens", "hipointens"], ["hiper intens", "hiperintens"],
    ["hipo dens", "hipodens"], ["hiper dens", "hiperdens"],
    ["hipo ecoic", "hipoecoic"], ["hiper ecoic", "hiperecoic"],
    ["an ecoic", "anecoic"], ["iso dens", "isodens"], ["iso intens", "isointens"],
    ["neumo tórax", "neumotórax"], ["neumo torax", "neumotórax"],
    ["hemo tórax", "hemotórax"], ["hemo torax", "hemotórax"],
    ["hepato megalia", "hepatomegalia"], ["espleno megalia", "esplenomegalia"],
    ["cardio megalia", "cardiomegalia"], ["hidro nefrosis", "hidronefrosis"],
    ["trombo embolismo", "tromboembolismo"], ["bronquio ectasia", "bronquiectasia"],
    ["cole litiasis", "colelitiasis"], ["cole cistitis", "colecistitis"],
    ["diverti culosis", "diverticulosis"], ["retro peritoneal", "retroperitoneal"],
    ["atelec tasia", "atelectasia"], ["media estino", "mediastino"],
    ["estea tosis", "esteatosis"], ["para traqueal", "paratraqueal"],
    ["eco estructura", "ecoestructura"], ["colé doco", "colédoco"],
    ["litia sis", "litiasis"], ["supra colicular", "supraclavicular"],
    ["infra colicular", "infraclavicular"], ["supra clavicular", "supraclavicular"],
    ["infra clavicular", "infraclavicular"], ["sub segmentari", "subsegmentari"],
    ["peri bronquial", "peribronquial"], ["sub pleural", "subpleural"],
    ["intra hepátic", "intrahepátic"], ["extra hepátic", "extrahepátic"],
  ].map(([a, b]): Regla => [new RegExp(`\\b${a}`, "gi"), b]),
  // Tildes que el reconocedor omite.
  ...[
    ["parenquima", "parénquima"], ["nodulo", "nódulo"], ["nodulos", "nódulos"],
    ["lobulo", "lóbulo"], ["lobulos", "lóbulos"], ["higado", "hígado"],
    ["pancreas", "páncreas"], ["rinon", "riñón"], ["rinones", "riñones"],
    ["torax", "tórax"], ["toracico", "torácico"], ["toracica", "torácica"],
    ["vesicula", "vesícula"], ["calculo", "cálculo"], ["calculos", "cálculos"],
    ["organo", "órgano"], ["organos", "órganos"], ["pelvico", "pélvico"],
    ["pelvica", "pélvica"], ["adenopatias", "adenopatías"],
    ["patologico", "patológico"], ["patologica", "patológica"], ["imagenes", "imágenes"],
    ["vertebra", "vértebra"], ["vertebras", "vértebras"], ["craneo", "cráneo"],
    ["camara", "cámara"], ["camaras", "cámaras"],
  ].map(([a, b]): Regla => [new RegExp(`\\b${a}\\b`, "g"), b]),
  // Homófonos que solo tienen una lectura en su contexto.
  [/\b(derrames?|engrosamientos?|cavidad(?:es)?|líquido|liquido)\s+(?:floral|flora|plural|pleral|plurales)\b/gi, "$1 pleural"],
  [/\b(?:lóvulo|lovulo|lóbulu)\b/gi, "lóbulo"],
  // Unidades dichas en palabras.
  [/(\d)\s*(?:milímetros?|milimetros?)\b/gi, "$1 mm"],
  [/(\d)\s*(?:centímetros?|centimetros?)\b/gi, "$1 cm"],
  [/(\d)\s*(?:unidades hounsfield)\b/gi, "$1 UH"],
  [/(\d)\s+por\s+(\d)/gi, "$1 x $2"],
  // Comandos de voz que el reconocedor transcribe como palabras.
  [/\s*\b(?:punto y aparte|nueva línea|nueva linea|línea peritoneal|linea peritoneal)\b[.,]?\s*/gi, ".\n"],
  [/\s*\bpunto y seguido\b\s*/gi, ". "],
  [/\s*\bdos puntos\b\s*/gi, ": "],
];

const EN: Regla[] = [
  ...[
    ["hypo intens", "hypointens"], ["hyper intens", "hyperintens"],
    ["hypo dens", "hypodens"], ["hyper dens", "hyperdens"],
    ["hypo echoic", "hypoechoic"], ["hyper echoic", "hyperechoic"],
    ["an echoic", "anechoic"], ["retro peritoneal", "retroperitoneal"],
    ["pneumo thorax", "pneumothorax"], ["atel ectasis", "atelectasis"],
    ["hepato megaly", "hepatomegaly"], ["spleno megaly", "splenomegaly"],
    ["cardio megaly", "cardiomegaly"], ["hydro nephrosis", "hydronephrosis"],
    ["sub pleural", "subpleural"], ["para tracheal", "paratracheal"],
    ["supra clavicular", "supraclavicular"], ["cavity nation", "cavitation"],
    ["internal increase", "interval increase"], ["plural effusion", "pleural effusion"],
  ].map(([a, b]): Regla => [new RegExp(`\\b${a}`, "gi"), b]),
  [/(\d)\s*millimet(?:er|re)s?\b/gi, "$1 mm"],
  [/(\d)\s*centimet(?:er|re)s?\b/gi, "$1 cm"],
  [/(\d)\s+by\s+(\d)/gi, "$1 x $2"],
  [/\s*\b(?:new line|new paragraph|next line|peritoneal line)\b[.,]?\s*/gi, ".\n"],
  [/\s*\bfull stop\b\s*/gi, ". "],
];

function puntuar(texto: string): string {
  return texto
    .split("\n")
    .map((l) => {
      let s = l.replace(/[ \t]+/g, " ").replace(/\s+([.,;:])/g, "$1").replace(/\.{2,}/g, ".").trim();
      s = s.replace(/^\.\s*/, "");
      // Mayúscula al principio y tras punto.
      s = s.replace(/(^|[.!?]\s+)([a-záéíóúñü])/g, (_, a, b) => a + b.toUpperCase());
      if (s && !/[.:;!?]$/.test(s)) s += ".";
      return s;
    })
    .filter((l, i, a) => l || (i > 0 && a[i - 1]))
    .join("\n")
    .trim();
}

export function corregirDictado(texto: string, lang = "es"): string {
  if (!texto || !texto.trim()) return texto;
  let s = texto;
  const reglas = lang.startsWith("en") ? EN : lang.startsWith("pt") ? [] : ES;
  for (const [re, por] of reglas) {
    s = s.replace(re, (m, ...g) => {
      const r = por.replace(/\$(\d)/g, (_, n) => String(g[Number(n) - 1] ?? ""));
      // Conserva la mayúscula inicial de lo dictado.
      return /^[A-ZÁÉÍÓÚÑ]/.test(m) && !/^\s/.test(r) ? r.charAt(0).toUpperCase() + r.slice(1) : r;
    });
  }
  return puntuar(s);
}


/* ── "Corregir errores" ──────────────────────────────────────────────────
 * El modelo devuelve el dictado corregido y aquí se compara con el original
 * palabra por palabra: cada cambio se acepta o se descarta por separado.
 * Antes un solo cambio dudoso tiraba también todos los buenos. (Pedirle
 * solo la lista de errores es más rápido, pero medido arregla menos.)
 */
export interface Cambio { mal: string; bien: string }

export function promptCorreccionIA(texto: string, lang: string, modalidad = ""): { system: string; user: string } {
  const en = lang.startsWith("en"), pt = lang.startsWith("pt");
  const m = modalidad ? (en ? ` Modality: ${modalidad}.` : pt ? ` Modalidade: ${modalidad}.` : ` Modalidad: ${modalidad}.`) : "";
  const system = en
    ? "You fix speech-recognition and typing errors in a radiology dictation. Replace misheard, misspelled or split words with the medical term that was obviously meant (it sounds alike), and fix agreement and punctuation. Do NOT add, remove, reorder or reinterpret findings, do NOT change numbers, sides, negations or measurements, and keep everything that is already right. Reply ONLY with the corrected text."
    : pt
      ? "Você corrige erros de reconhecimento de voz e de digitação num ditado radiológico. Substitua palavras mal reconhecidas, mal escritas ou partidas pelo termo médico evidente (soa parecido) e corrija a concordância e a pontuação. NÃO acrescente, remova, reordene nem reinterprete achados; NÃO altere números, lados, negações ou medidas, e mantenha o que já está certo. Responda SÓ com o texto corrigido."
      : "Corriges errores de reconocimiento de voz y de escritura en un dictado radiológico. Sustituye las palabras mal oídas, mal escritas o partidas por el término médico que evidentemente se quiso decir (suena parecido) y corrige la concordancia y la puntuación. NO añadas, quites, reordenes ni reinterpretes hallazgos; NO cambies cifras, lados, negaciones ni medidas, y deja igual lo que ya está bien. Responde SOLO con el texto corregido.";
  return { system: system + m, user: texto };
}

/** Como suena: sin tildes, haches ni espacios, y con las letras que se confunden igualadas. */
const sonido = (s: string) => plegar(s).replace(/[^a-z0-9]/g, "").replace(/ph/g, "f").replace(/h/g, "").replace(/v/g, "b").replace(/z|c(?=[ei])/g, "s").replace(/g(?=[ei])/g, "j").replace(/qu|k/g, "c").replace(/(.)\1/g, "$1");

function parecido(a: string, b: string): number {
  const x = sonido(a), y = sonido(b);
  if (!x || !y) return 0;
  let fila = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= y.length; j++) nueva[j] = Math.min(nueva[j - 1] + 1, fila[j] + 1, fila[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return 1 - fila[y.length] / Math.max(x.length, y.length);
}

const OPUESTOS: [RegExp, RegExp][] = [
  [/derech|direit|right/, /izquierd|esquerd|left/], [/superior|upper/, /inferior|lower/], [/anterior/, /posterior/],
  [/medial/, /lateral/], [/proximal/, /distal/], [/h?iper|hyper/, /h?ipo|hypo/], [/intra/, /extra/], [/supra/, /infra/],
  [/aument|increas/, /dismin|diminu|decreas/], [/maligno|malignant/, /benigno|benign/], [/arteri/, /ven(a|os)|vein|venous/],
  [/unilateral/, /bilateral/], [/mayor|maior|larger/, /menor|smaller/], [/abduc/, /aduc|adduc/],
  [/osis(?![a-z])/, /itis(?![a-z])/], [/ectomia|ectomy/, /ostomia|ostomy/],
];
const NEGADOS = /(?<![a-z])(no|sin|ni|ningun[oa]?|without|not|none|nao|sem|nem|nenhum[a]?)(?![a-z])/g;

/** ¿Es solo arreglar una palabra, o cambia lo que dice el informe? */
export function cambioSeguro({ mal, bien }: Cambio, texto: string): boolean {
  const a = plegar(mal), b = plegar(bien), cuenta = (s: string) => s.split(/\s+/).length;
  if (cuenta(a) > 6 || cuenta(b) > cuenta(a) + 1) return false;
  const cifras = (s: string) => (s.match(/[a-z]?\d+(?:[.,]\d+)?/g) || []).join("|");
  if (cifras(a) !== cifras(b)) return false;
  // "ínter no" es "interno" partido, no una negación.
  const partida = /\S\s+\S/.test(a) && !/^(no|sin|not|nao|sem)\b/.test(a) && parecido(mal, bien) >= 0.9;
  if (!partida && (a.match(NEGADOS) || []).join("|") !== (b.match(NEGADOS) || []).join("|")) return false;
  if (OPUESTOS.some(([x, y]) => (x.test(a) && !y.test(a) && y.test(b) && !x.test(b)) || (y.test(a) && !x.test(a) && x.test(b) && !y.test(b)))) return false;
  // Un hallazgo por otro ("nódulo" → "quiste") no es una errata.
  const na = nucleo(mal), nb = nucleo(bien);
  if (na && nb && na !== nb) return false;
  // Concordancia: no se parecen en nada y no cambian lo que se dice.
  if (/^(is|are|was|were|has|have|es|son|el|la|los|las|o|a|os|as)>(is|are|was|were|has|have|es|son|el|la|los|las|o|a|os|as)$/.test(`${a}>${b}`)) return true;
  const p = parecido(mal, bien);
  // Un diagnóstico que no estaba solo se acepta si es casi la misma palabra
  // ("enfisima" → "enfisema"), no si aparece en lugar de otra.
  return p >= (inventa(bien, texto) ? 0.7 : 0.4);
}

/** El texto en palabras, cada una con lo que la separa de la siguiente. */
function trocear(t: string): { previo: string; palabras: { p: string; sep: string }[] } {
  const re = /[\p{L}\p{N}]+(?:[.,](?=\d)[\p{N}]+)*/gu;
  const palabras: { p: string; sep: string }[] = [];
  let previo = "", fin = 0, m: RegExpExecArray | null;
  while ((m = re.exec(t))) {
    const hueco = t.slice(fin, m.index);
    if (palabras.length) palabras[palabras.length - 1].sep = hueco; else previo = hueco;
    palabras.push({ p: m[0], sep: "" });
    fin = m.index + m[0].length;
  }
  if (palabras.length) palabras[palabras.length - 1].sep = t.slice(fin);
  return { previo, palabras };
}

type Trozo = { p: string; sep: string }[];

/**
 * Qué palabras de un tramo cambiado corresponden a cuáles: "nodura en" →
 * "nodular sospechosa en" es nodura→nodular más una palabra añadida. Elige
 * el reparto con más cambios seguros; lo que no casa queda como estaba.
 */
function emparejar(a: Trozo, b: Trozo, junto: (t: Trozo) => string, texto: string): { m: Trozo; s: Trozo }[] {
  if (!a.length || !b.length || a.length * b.length > 400) return [{ m: a, s: b }];
  const nota = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  const paso = Array.from({ length: a.length + 1 }, () => new Array<[number, number]>(b.length + 1).fill([1, 1]));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) {
    nota[i][j] = nota[i + 1][j]; paso[i][j] = [1, 0];
    if (nota[i][j + 1] > nota[i][j]) { nota[i][j] = nota[i][j + 1]; paso[i][j] = [0, 1]; }
    for (let x = 1; x <= 3 && i + x <= a.length; x++) for (let y = 1; y <= 3 && j + y <= b.length; y++) {
      const c = { mal: junto(a.slice(i, i + x)), bien: junto(b.slice(j, j + y)) };
      if (!cambioSeguro(c, texto)) continue;
      const n = parecido(c.mal, c.bien) * (x + y) + nota[i + x][j + y];
      if (n > nota[i][j]) { nota[i][j] = n; paso[i][j] = [x, y]; }
    }
  }
  const out: { m: Trozo; s: Trozo }[] = [];
  let i = 0, j = 0, m: Trozo = [], s: Trozo = [];
  const soltar = () => { if (m.length || s.length) out.push({ m, s }); m = []; s = []; };
  while (i < a.length || j < b.length) {
    const [x, y] = i < a.length && j < b.length ? paso[i][j] : i < a.length ? [1, 0] : [0, 1];
    if (x && y) { soltar(); out.push({ m: a.slice(i, i + x), s: b.slice(j, j + y) }); } else { m = m.concat(a.slice(i, i + x)); s = s.concat(b.slice(j, j + y)); }
    i += x; j += y;
  }
  soltar();
  return out;
}

/** Lo que propone la IA, comparado con el original: se aplica lo seguro y se devuelve lo que no. */
export function aplicarCorreccion(original: string, propuesta: string): { texto: string; hechos: Cambio[]; descartados: Cambio[] } {
  const { previo, palabras: a } = trocear(original), b = trocear(propuesta).palabras;
  const hechos: Cambio[] = [], descartados: Cambio[] = [];
  if (!a.length || !b.length || a.length * b.length > 4_000_000) return { texto: original, hechos, descartados };
  const igual = (i: number, j: number) => a[i].p.toLowerCase() === b[j].p.toLowerCase();
  // Subsecuencia común más larga.
  const L = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) L[i][j] = igual(i, j) ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);

  let texto = previo;
  // La puntuación que añade la IA se acepta donde no había ninguna.
  const separador = (mio: string, suyo: string) => (/^[ \t]*$/.test(mio) && /^[.,;:]\s*$/.test(suyo) ? suyo : mio);
  const junto = (l: { p: string; sep: string }[]) => l.map((x, k) => x.p + (k < l.length - 1 ? x.sep : "")).join("");
  let i = 0, j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && igual(i, j)) {
      texto += a[i].p + separador(a[i].sep, b[j].sep);
      i++; j++;
      continue;
    }
    const i0 = i, j0 = j;
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && igual(i, j))) {
      if (j >= b.length || (i < a.length && L[i + 1][j] >= L[i][j + 1])) i++; else j++;
    }
    const mio = a.slice(i0, i), suyo = b.slice(j0, j);
    for (const { m, s } of emparejar(mio, suyo, junto, original)) {
      const c = { mal: junto(m), bien: junto(s) };
      if (m.length && s.length && cambioSeguro(c, original)) {
        texto += c.bien + separador(m[m.length - 1].sep, s[s.length - 1].sep);
        hechos.push(c);
      } else {
        texto += m.map((x) => x.p + x.sep).join("");
        // Lo que solo añade o quita no se puede enseñar como "esto → esto".
        if (m.length && s.length) descartados.push(c);
      }
    }
  }
  return { texto, hechos, descartados };
}

/* ── Palabras reales que no pintan nada en la frase ──────────────────────
 * «Hernia de hielo», «derrame particular»: bien escritas, así que al pedirle
 * al modelo que reescriba el dictado las copiaba tal cual. Aquí se le pregunta
 * solo por ellas, frase a frase, y no reescribe nada: señala la palabra y dice
 * cuál sería. Lo claro se cambia; lo demás se enseña para decidir con un clic.
 */
export interface Duda extends Cambio { frase: string }

const CONTEXTO: Record<"es" | "en" | "pt", string> = {
  es: `Revisas dictados radiológicos hechos por voz. El programa de dictado, cuando no entiende un término médico, escribe una palabra corriente que SUENA parecido. Esa palabra existe y está bien escrita, pero no tiene sentido en la frase.

Lee cada frase entera y pregúntate, palabra por palabra, si un radiólogo la diría ahí, junto a las de antes y las de después. Anota solo las que no:
- "frase": el número de la frase.
- "palabra": la palabra o palabras equivocadas, copiadas tal cual.
- "correcta": el término médico que suena parecido y encaja en esa frase. Si no se te ocurre ninguno, déjalo vacío.

Ejemplos:
"Quiste simpático en el polo inferior." → palabra "simpático", correcta "simple"
"Engrosamiento de la pared del cólera ascendente." → palabra "cólera", correcta "colon"
"Sin lesiones en la médula elegante." → palabra "elegante", correcta ""

No anotes términos médicos correctos, tampoco los que usan palabras corrientes (silla turca, signo del halo), ni cifras, lados, negaciones o faltas de estilo. Si todo encaja, devuelve una lista vacía.`,
  en: `You review radiology dictations made by voice. When the dictation software does not catch a medical term it writes an ordinary word that SOUNDS similar. That word exists and is spelled correctly, but makes no sense in the sentence.

Read each whole sentence and ask, word by word, whether a radiologist would say it there, next to the words before and after. List only those that would not:
- "frase": the sentence number.
- "palabra": the wrong word or words, copied exactly.
- "correcta": the medical term that sounds similar and fits that sentence. If you cannot think of one, leave it empty.

Examples:
"Sample cyst in the lower pole." → palabra "Sample", correcta "Simple"
"Wall thickening of the ascending colony." → palabra "colony", correcta "colon"
"No lesions in the elegant spinal cord." → palabra "elegant", correcta ""

Do not list correct medical terms, even those made of ordinary words (sella turcica, halo sign), nor numbers, sides, negations or style. If everything fits, return an empty list.`,
  pt: `Você revisa ditados radiológicos feitos por voz. Quando o programa não entende um termo médico, escreve uma palavra comum que SOA parecido. Essa palavra existe e está bem escrita, mas não faz sentido na frase.

Leia cada frase inteira e pergunte, palavra por palavra, se um radiologista a diria ali, junto às de antes e às de depois. Anote só as que não:
- "frase": o número da frase.
- "palabra": a palavra ou palavras erradas, copiadas tal como estão.
- "correcta": o termo médico que soa parecido e cabe nessa frase. Se não lhe ocorrer nenhum, deixe vazio.

Exemplos:
"Cisto simpático no polo inferior." → palabra "simpático", correcta "simples"
"Espessamento da parede do cólera ascendente." → palabra "cólera", correcta "cólon"
"Sem lesões na medula elegante." → palabra "elegante", correcta ""

Não anote termos médicos corretos, nem os que usam palavras comuns (sela turca, sinal do halo), nem números, lados, negações ou estilo. Se tudo couber, devolva uma lista vazia.`,
};
const idioma = (lang: string): "es" | "en" | "pt" => (lang.startsWith("en") ? "en" : lang.startsWith("pt") ? "pt" : "es");

export const ESQUEMA_CONTEXTO = {
  type: "array", maxItems: 15,
  items: {
    type: "object", required: ["frase", "palabra", "correcta"], additionalProperties: false,
    properties: { frase: { type: "integer" }, palabra: { type: "string", maxLength: 60 }, correcta: { type: "string", maxLength: 60 } },
  },
};

export const frasesDelDictado = (t: string) => t.split(/\n+|(?<=[.;!?])\s+/).map((x) => x.trim()).filter(Boolean);

export function promptContexto(texto: string, lang: string, modalidad = ""): { system: string; user: string } {
  const l = idioma(lang);
  const m = modalidad ? { es: `Estudio: ${modalidad}.`, en: `Study: ${modalidad}.`, pt: `Exame: ${modalidad}.` }[l] + "\n\n" : "";
  return { system: CONTEXTO[l], user: m + frasesDelDictado(texto).map((f, i) => `${i + 1}. ${f}`).join("\n") };
}

const INTOCABLE = /\d|(?<![a-z])(derech[oa]s?|izquierd[oa]s?|right|left|direit[oa]s?|esquerd[oa]s?|no|sin|ni|con|not|without|with|nao|sem|com|bilateral(es)?)(?![a-z])/;

/** Busca la palabra suelta en el texto, desde donde empieza su frase. */
function situar(texto: string, palabra: string, desde: number): number {
  const re = new RegExp(`(?<![\\p{L}\\p{N}])${palabra.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "iu");
  const m = re.exec(texto.slice(desde));
  return m ? desde + m.index : -1;
}

/**
 * Aplica lo que el modelo ha señalado. `medica` dice si una palabra es
 * vocabulario radiológico conocido: esas no se cambian solas nunca, porque
 * suelen estar bien («vaso» puede ser vaso y puede ser bazo).
 */
export function aplicarContexto(texto: string, respuesta: string, medica: (p: string) => boolean): { texto: string; hechos: Cambio[]; dudas: Duda[] } {
  let lista: unknown;
  try { lista = JSON.parse(respuesta.slice(respuesta.indexOf("["), respuesta.lastIndexOf("]") + 1)); } catch { lista = []; }
  const frases = frasesDelDictado(texto), hechos: Cambio[] = [], dudas: Duda[] = [];
  let out = texto;
  for (const x of Array.isArray(lista) ? lista : []) {
    const { frase, palabra, correcta } = (x ?? {}) as { frase?: number; palabra?: string; correcta?: string };
    const f = frases[Number(frase) - 1], limpio = (v?: string) => String(v ?? "").trim().replace(/^["«“]+|["»”.,;:]+$/g, "").trim();
    const mal = limpio(palabra);
    let bien = limpio(correcta);
    if (!f || mal.length < 3 || mal.split(/\s+/).length > 3 || situar(f, mal, 0) < 0) continue;
    if (INTOCABLE.test(plegar(mal)) || plegar(mal) === plegar(bien)) continue;
    if (INTOCABLE.test(plegar(bien)) || bien.split(/\s+/).length > 4) bien = "";
    const conocida = mal.split(/\s+/).every((w) => w.length < 4 || medica(w));
    const suena = bien ? parecido(mal, bien) : 0;
    // Un término médico solo se pone en duda si hay otro que suena casi igual.
    if (conocida && suena < 0.6) continue;
    const original = f.slice(situar(f, mal, 0), situar(f, mal, 0) + mal.length);
    if (/^\p{Lu}/u.test(original)) bien = bien.charAt(0).toUpperCase() + bien.slice(1);
    else if (/^\p{Lu}\p{Ll}/u.test(bien)) bien = bien.charAt(0).toLowerCase() + bien.slice(1);
    const c = { mal: original, bien };
    const en = situar(out, original, Math.max(0, out.indexOf(f.slice(0, 12))));
    if (en < 0) continue;
    if (bien && !conocida && suena >= 0.5 && cambioSeguro(c, texto)) {
      out = out.slice(0, en) + bien + out.slice(en + original.length);
      hechos.push(c);
    } else if (!dudas.some((d) => d.mal === c.mal && d.frase === f)) dudas.push({ ...c, frase: f });
  }
  return { texto: out, hechos, dudas };
}
