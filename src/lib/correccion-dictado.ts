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
import { esCorriente, esMedica, terminos, type IdiomaVoz } from "./vocabulario-local";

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
export function aplicarCorreccion(original: string, propuesta: string, claro: (c: Cambio) => boolean = () => true): { texto: string; hechos: Cambio[]; descartados: Cambio[] } {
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
      if (m.length && s.length && cambioSeguro(c, original) && claro(c)) {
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
 * «Hernia de hielo», «derrame particular»: bien escritas, así que el modelo del
 * ordenador las copiaba. Pedirle que las buscara tampoco sirvió (medido: se le
 * escapaba la mitad). Lo que sí hace bien es elegir: el programa señala la
 * palabra que no es del oficio, busca los términos que suenan como ella y el
 * modelo dice cuál va en esa frase.
 */
export interface Sospecha { mal: string; frase: string; en: number; opciones: string[] }

const INTOCABLE = /\d|(?<![a-z])(derech[oa]s?|izquierd[oa]s?|right|left|direit[oa]s?|esquerd[oa]s?|no|sin|ni|con|not|without|with|nao|sem|com|bilateral(es)?)(?![a-z])/;
const idiomaVoz = (lang: string): IdiomaVoz => (lang.startsWith("en") ? "en" : lang.startsWith("pt") ? "pt" : "es");
const opuestas = (a: string, b: string) => OPUESTOS.some(([x, y]) => (x.test(a) && y.test(b)) || (y.test(a) && x.test(b)));
/** La misma palabra en otro género o número no es otra palabra. */
const base = (w: string) => plegar(w).replace(/(es|s)$/, "").replace(/[oae]$/, "");

/** «Ureterocele», «paniculitis»: no están en la lista, pero nadie las oye por error. */
const TERMINACION = /(itis|oses|osis|ose|cele|litiasis|litiase|omas?|patias?|pathy|ectomias?|ectomy|plastias?|plasty|megalia|megaly|ectasias?|stomias?|stomy|malacia|penia|plejia|graficas?|graficos?|scopicos?|scopicas?|genicos?|genicas?)$/;

/** Palabras que no son vocabulario radiológico, o que se confunden con otra que sí: como mucho 14, las raras primero. */
export function sospechosas(texto: string, lang: string, aceptadas: string[] = []): Sospecha[] {
  const dejadas = new Set(aceptadas.map(plegar));
  const l = idiomaVoz(lang), lista = terminos(l), out: (Sospecha & { rara: boolean })[] = [];
  let desde = 0;
  for (const frase of texto.split(/\n+|(?<=[.;!?])\s+/).filter((x) => x.trim())) {
    const ini = texto.indexOf(frase, desde);
    desde = ini + frase.length;
    for (const m of frase.matchAll(/[\p{L}]{4,}/gu)) {
      const w = m[0], p = plegar(w);
      if (INTOCABLE.test(p) || esCorriente(w) || /^\p{Lu}{2,}/u.test(w)) continue;
      const rara = !esMedica(w), b = base(w);
      if (rara && (dejadas.has(p) || (p.length >= 8 && TERMINACION.test(p)))) continue;
      const cerca = lista.filter((x) => Math.abs(x.length - w.length) <= 5 && base(x) !== b && !INTOCABLE.test(plegar(x)) && !opuestas(p, plegar(x)))
        .map((x) => ({ x, n: parecido(w, x) + (p.slice(-1) === plegar(x).slice(-1) ? 0.04 : 0) + (p[0] === plegar(x)[0] ? 0.04 : 0) }))
        // «Ganglios» y «ganglionar» no se confunden: son la misma raíz.
        .filter((c) => c.n >= (rara ? 0.42 : 0.74) && (rara || plegar(c.x).slice(0, 5) !== p.slice(0, 5))).sort((a, c) => c.n - a.n);
      if (!rara && !cerca.length) continue;
      const opciones: string[] = [];
      for (const c of cerca) if (opciones.length < 6 && !opciones.some((o) => plegar(o) === plegar(c.x))) opciones.push(c.x);
      out.push({ mal: w, frase, en: ini + m.index!, opciones, rara });
    }
  }
  return out.sort((a, b) => Number(b.rara) - Number(a.rara)).slice(0, 14).map(({ rara: _, ...x }) => x);
}

const ELEGIR: Record<IdiomaVoz, { s: string; n: string; h: string }> = {
  es: { s: "Un programa de dictado ha transcrito la frase de un informe radiológico y una palabra puede estar mal oída. Te doy la frase con un hueco ____ y varias palabras. Responde SOLO con la letra de la palabra que un radiólogo diría en ese hueco, por el sentido de toda la frase.", n: "ninguna tiene sentido", h: "Frase" },
  en: { s: "A dictation program transcribed a sentence of a radiology report and one word may have been misheard. You get the sentence with a gap ____ and several words. Reply ONLY with the letter of the word a radiologist would say in that gap, given the meaning of the whole sentence.", n: "none makes sense", h: "Sentence" },
  pt: { s: "Um programa de ditado transcreveu a frase de um laudo radiológico e uma palavra pode estar mal ouvida. Dou a frase com uma lacuna ____ e várias palavras. Responda SÓ com a letra da palavra que um radiologista diria nessa lacuna, pelo sentido de toda a frase.", n: "nenhuma faz sentido", h: "Frase" },
};

/** La pregunta para una sospecha, con las opciones en orden alfabético para no dar pistas. */
export function promptElegir(x: Sospecha, texto: string, lang: string, modalidad = ""): { system: string; user: string; opciones: string[] } {
  const e = ELEGIR[idiomaVoz(lang)], k = x.en - texto.indexOf(x.frase, Math.max(0, x.en - x.frase.length));
  const hueco = `${x.frase.slice(0, k)}____${x.frase.slice(k + x.mal.length)}`;
  const opciones = [x.mal.toLowerCase(), ...x.opciones.map((o) => o.toLowerCase())].sort((a, b) => a.localeCompare(b));
  return {
    system: e.s, opciones,
    user: `${modalidad ? `(${modalidad}) ` : ""}${e.h}: ${hueco}\n${[...opciones, `(${e.n})`].map((o, i) => `${String.fromCharCode(65 + i)}) ${o}`).join("\n")}`,
  };
}

export interface Veredicto { sospecha: Sospecha; opciones: string[]; p: number[] }

/** Una palabra que no encaja, y las que podrían ser (ninguna, si no se sabe). */
export interface Duda { mal: string; opciones: string[] }

const igualada = (mal: string, x: string) => (/^\p{Lu}/u.test(mal) ? x.charAt(0).toUpperCase() + x.slice(1) : x);

/**
 * Cambia lo claro y devuelve como duda lo demás. `p` trae la probabilidad de
 * cada opción y, al final, la de «ninguna». Se cambia solo si el modelo está
 * seguro Y suena casi igual: con «subasta» estaba seguro de «subdural» y era
 * «subaracnoidea», que no estaba entre las opciones.
 */
export function aplicarElecciones(texto: string, veredictos: Veredicto[]): { texto: string; hechos: Cambio[]; dudas: Duda[] } {
  const hechos: Cambio[] = [], dudas: Duda[] = [];
  let out = texto;
  for (const { sospecha: x, opciones, p } of [...veredictos].sort((a, b) => b.sospecha.en - a.sospecha.en)) {
    const yo = opciones.indexOf(x.mal.toLowerCase());
    if ((p[yo] ?? 1) >= 0.15) continue;
    const orden = opciones.map((o, k) => ({ o, n: p[k] ?? 0 })).filter((_, k) => k !== yo).sort((a, b) => b.n - a.n);
    const mejor = orden[0], conocida = esMedica(x.mal);
    // Un término médico solo se discute si el modelo prefiere otro con claridad.
    if (conocida && (!mejor || mejor.n < 0.75)) continue;
    const c = mejor && { mal: x.mal, bien: igualada(x.mal, mejor.o) };
    // «Isquio pubiana»: un trozo de palabra se pregunta, no se completa.
    const trozo = !!c && plegar(c.bien).startsWith(plegar(c.mal));
    if (c && !trozo && !conocida && mejor.n >= 0.85 && parecido(c.mal, c.bien) >= 0.6 && cambioSeguro(c, out)) {
      out = out.slice(0, x.en) + c.bien + out.slice(x.en + x.mal.length);
      hechos.unshift(c);
    } else dudas.unshift({ mal: x.mal, opciones: orden.filter((o) => o.n >= 0.08).slice(0, 3).map((o) => igualada(x.mal, o.o)) });
  }
  return { texto: out, hechos, dudas };
}

/**
 * ¿Puede la reescritura cambiar esto sin preguntar? Una palabra que ya es un
 * término correcto, no («lecho vesicular» → «vesical»); y la nueva tiene que
 * sonar casi igual, o ser también la que se eligió por el contexto.
 */
export function cambioClaro({ mal, bien }: Cambio, dudas: Duda[], texto = ""): boolean {
  const a = plegar(mal), b = plegar(bien), una = !/\s/.test(a) && !/\s/.test(b);
  if (a === b) return true;
  // «Derrota articular moderado»: concordar con la palabra dudosa estropea lo que estaba bien.
  const t = plegar(texto);
  if (una && base(mal) === base(bien) && dudas.some((d) => t.split(/[.;\n]/).some((f) => f.includes(plegar(d.mal)) && f.split(/[^a-z]+/).includes(a)))) return false;
  const sabida = (t: string) => (t.match(/\p{L}{4,}/gu) || []).every((w) => esMedica(w) || esCorriente(w));
  if (una && a.length >= 4 && sabida(mal)) return base(mal) === base(bien);
  const p = parecido(mal, bien);
  if (!sabida(bien) && p < 0.8) return false;
  return p >= 0.7 || dudas.some((d) => d.mal === mal && !!d.opciones[0] && base(d.opciones[0]) === base(bien));
}

/**
 * Junta lo que queda por decidir: lo que no encajaba y sigue en el texto, con
 * la propuesta de la reescritura por delante si la había.
 */
export function juntarDudas(texto: string, dudas: Duda[], descartados: Cambio[], aceptadas: string[] = []): Duda[] {
  const dejadas = new Set(aceptadas.map(plegar));
  const out = dudas.map((d) => ({ ...d, opciones: [...d.opciones] }));
  for (const { mal, bien } of descartados) {
    const a = plegar(mal), b = plegar(bien);
    if (!bien || dejadas.has(a) || a.split(/\s+/).length > 3 || b.split(/\s+/).length > 3 || INTOCABLE.test(a) || INTOCABLE.test(b) || opuestas(a, b) || parecido(mal, bien) < 0.3) continue;
    const d = out.find((x) => x.mal === mal);
    if (d) d.opciones = [d.opciones.find((o) => plegar(o) === b) ?? bien, ...d.opciones.filter((o) => plegar(o) !== b)].slice(0, 3);
    // Si la palabra ya era correcta y el contexto no la discutió, no se pregunta.
    else if (!(a.match(/[a-z]{4,}/g) || []).every((w) => esMedica(w) || esCorriente(w))) out.push({ mal, opciones: [bien] });
  }
  const suelta = (w: string) => new RegExp(`(?<![\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u");
  return out.filter((d) => suelta(d.mal).test(texto));
}
