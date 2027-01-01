/**
 * Corrección inmediata del dictado en la versión descargable.
 *
 * Sin modelo de lenguaje: reglas fijas sobre errores típicos del
 * reconocimiento de voz (términos partidos, homófonos, tildes, unidades,
 * comandos de voz y puntuación). Tarda microsegundos, no compite con la
 * generación del informe por la CPU y no puede inventar nada: solo
 * sustituye formas que no son palabras médicas por las que sí lo son.
 */

import { medidas, nucleos, inventa, plegar } from "./informe-local";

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


/**
 * ¿La corrección de la IA es solo corrección? Puede arreglar palabras mal
 * oídas, pero no tocar cifras, quitar hallazgos, cambiar negaciones ni
 * añadir interpretación. Si duda, se descarta y queda la de las reglas.
 */
export function correccionFiel(antes: string, despues: string): boolean {
  if (!despues.trim()) return false;
  const r = despues.length / Math.max(1, antes.length);
  if (r < 0.75 || r > 1.35) return false;
  const nums = (s: string) => (s.match(/\d+(?:[.,]\d+)?/g) || []).map((n) => n.replace(",", ".")).sort().join("|");
  if (nums(antes) !== nums(despues)) return false;
  if (medidas(antes).sort().join("|") !== medidas(despues).sort().join("|")) return false;
  const neg = (s: string) => (s.toLowerCase().match(/\b(no|sin|without|não|sem)\b/g) || []).length;
  if (neg(antes) !== neg(despues)) return false;
  const tras = nucleos(despues);
  for (const n of nucleos(antes)) if (!tras.has(n)) return false;
  if (inventa(despues, antes)) return false;
  return true;
}

export function promptCorreccionIA(texto: string, lang: string): { system: string; user: string } {
  const en = lang.startsWith("en"), pt = lang.startsWith("pt");
  const system = en
    ? "You fix speech-recognition errors in a radiology dictation. Replace misheard words with the medical term that was obviously meant, and fix punctuation. Do NOT add, remove, reorder or reinterpret findings, do NOT change numbers, negations or measurements. Reply ONLY with the corrected text."
    : pt
      ? "Você corrige erros de reconhecimento de voz num ditado radiológico. Substitua palavras mal reconhecidas pelo termo médico evidente e corrija a pontuação. NÃO acrescente, remova, reordene nem reinterprete achados; NÃO altere números, negações ou medidas. Responda SÓ com o texto corrigido."
      : "Corriges errores de reconocimiento de voz en un dictado radiológico. Sustituye las palabras mal oídas por el término médico que evidentemente se quiso decir y corrige la puntuación. NO añadas, quites, reordenes ni reinterpretes hallazgos; NO cambies cifras, negaciones ni medidas. Responde SOLO con el texto corregido.";
  return { system, user: texto };
}

/* ── "Corregir errores": palabra por palabra ─────────────────────────────
 * El modelo no reescribe el dictado: devuelve una lista de palabras mal
 * escritas y su corrección, y cada una se acepta o se descarta por
 * separado. Antes reescribía el texto entero y un solo cambio dudoso
 * tiraba también todos los buenos. La lista es además mucho más corta, que
 * en la CPU de un portátil es lo que se espera.
 */
export interface Cambio { mal: string; bien: string }

export function promptErrores(texto: string, lang: string, modalidad = ""): { system: string; user: string } {
  const es = `Revisas un dictado radiológico transcrito por voz o escrito deprisa. Busca las palabras que son un ERROR: mal oídas (suenan parecido pero no tienen sentido ahí), mal escritas, partidas en dos o con mala concordancia. Para cada una, escribe una línea:
palabra equivocada => palabra correcta

Reglas:
- Copia la parte equivocada EXACTAMENTE como está en el texto, sin nada más alrededor.
- La corrección es lo que el radiólogo quiso decir: se parece en el sonido o en la escritura.
- No toques cifras, lados, negaciones ni palabras que ya están bien. No mejores el estilo, no uses sinónimos y no añadas datos.
- Si no hay errores, responde solo: NINGUNO

EJEMPLO
Texto: Engrosamiento mural del cigma con trabeculacion de la graza adyacente. Aorta de cali bre normal. Quistes renales simple.
cigma => sigma
trabeculacion => trabeculación
graza => grasa
cali bre => calibre
renales simple => renales simples`;
  const en = `You proofread a radiology dictation that was transcribed from speech or typed in a hurry. Find the words that are an ERROR: misheard (they sound similar but make no sense there), misspelled, split in two, or with wrong agreement. For each one write one line:
wrong word => correct word

Rules:
- Copy the wrong part EXACTLY as it appears in the text, with nothing else around it.
- The correction is what the radiologist meant: it sounds or is spelled alike.
- Do not touch numbers, sides, negations or words that are already right. Do not improve style, use synonyms or add information.
- If there are no errors, reply only: NONE

EXAMPLE
Text: Mural thickening of the sick moid colon with stranding of the adjacent fact. The aorta is normal in cali bur. Simple renal cyst are seen.
sick moid => sigmoid
fact => fat
cali bur => calibre
cyst => cysts`;
  const pt = `Você revisa um ditado radiológico transcrito por voz ou digitado com pressa. Procure as palavras que são um ERRO: mal ouvidas (soam parecido mas não fazem sentido ali), mal escritas, partidas em duas ou com concordância errada. Para cada uma, escreva uma linha:
palavra errada => palavra correta

Regras:
- Copie a parte errada EXATAMENTE como está no texto, sem mais nada em volta.
- A correção é o que o radiologista quis dizer: parece-se no som ou na escrita.
- Não altere números, lados, negações nem palavras que já estão certas. Não melhore o estilo, não use sinónimos e não acrescente dados.
- Se não houver erros, responda apenas: NENHUM

EXEMPLO
Texto: Espessamento mural do cigma com densificação da cordura adjacente. Aorta de cali bre normal. Cistos renais simples e pequeno.
cigma => sigma
cordura => gordura
cali bre => calibre
simples e pequeno => simples e pequenos`;
  const [system, m, x] = lang.startsWith("en") ? [en, "Modality", "Text"] : lang.startsWith("pt") ? [pt, "Modalidade", "Texto"] : [es, "Modalidad", "Texto"];
  return { system, user: `${modalidad ? `${m}: ${modalidad}\n` : ""}${x}: ${texto}` };
}

export function leerErrores(respuesta: string): Cambio[] {
  const limpia = (s: string) => s.trim().replace(/^[-•*\s]+|^\d+[.)]\s+/g, "").replace(/^["«“'`]+|["»”'`]+$/g, "").trim();
  return respuesta.replace(/<think>[\s\S]*?<\/think>/g, "").split("\n").flatMap((l) => {
    const m = /^(.+?)\s*(?:=>|→|->)\s*(.+)$/.exec(l);
    return m ? [{ mal: limpia(m[1]), bien: limpia(m[2]) }] : [];
  }).filter((c) => c.mal && c.bien && c.mal !== c.bien);
}

/** Como suena: sin tildes, haches ni espacios, y con las letras que se confunden igualadas. */
const sonido = (s: string) => plegar(s).replace(/[^a-z0-9]/g, "").replace(/ph/g, "f").replace(/h/g, "").replace(/v/g, "b").replace(/z|c(?=[ei])/g, "s").replace(/g(?=[ei])/g, "j").replace(/ll/g, "y").replace(/qu|k/g, "c").replace(/(.)\1/g, "$1");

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
];
const NEGADOS = /(?<![a-z])(no|sin|ni|ningun[oa]?|without|not|none|nao|sem|nem|nenhum[a]?)(?![a-z])/g;

/** ¿Es solo arreglar una palabra, o cambia lo que dice el informe? */
export function cambioSeguro({ mal, bien }: Cambio, texto: string): boolean {
  const a = plegar(mal), b = plegar(bien), cuenta = (s: string) => s.split(/\s+/).length;
  if (cuenta(a) > 6 || cuenta(b) > cuenta(a) + 1) return false;
  const cifras = (s: string) => (s.match(/[a-z]?\d+(?:[.,]\d+)?/g) || []).join("|");
  if (cifras(a) !== cifras(b)) return false;
  if ((a.match(NEGADOS) || []).join("|") !== (b.match(NEGADOS) || []).join("|")) return false;
  if (OPUESTOS.some(([x, y]) => (x.test(a) && !y.test(a) && y.test(b) && !x.test(b)) || (y.test(a) && !x.test(a) && x.test(b) && !y.test(b)))) return false;
  const p = parecido(mal, bien);
  // Un diagnóstico que no estaba solo se acepta si es casi la misma palabra
  // ("enfisima" → "enfisema"), no si aparece en lugar de otra.
  return p >= (inventa(bien, texto) ? 0.7 : 0.5);
}

/** Aplica los cambios seguros y devuelve también los que no se han aplicado. */
export function aplicarErrores(texto: string, cambios: Cambio[]): { texto: string; hechos: Cambio[]; descartados: Cambio[] } {
  let s = texto;
  const hechos: Cambio[] = [], descartados: Cambio[] = [];
  // Primero lo más largo: "supra colicular" antes que "colicular".
  for (const c of [...cambios].sort((x, y) => y.mal.length - x.mal.length)) {
    const re = new RegExp(`(?<![\\p{L}\\d])${c.mal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+")}(?![\\p{L}\\d])`, "giu");
    if (!re.test(s)) continue;
    if (!cambioSeguro(c, texto)) { descartados.push(c); continue; }
    re.lastIndex = 0;
    s = s.replace(re, (m) => (/^\p{Lu}/u.test(m) ? c.bien.charAt(0).toUpperCase() + c.bien.slice(1) : c.bien));
    hechos.push(c);
  }
  return { texto: s, hechos, descartados };
}
