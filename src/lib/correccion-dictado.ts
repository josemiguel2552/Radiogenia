/**
 * Corrección inmediata del dictado en la versión descargable.
 *
 * Sin modelo de lenguaje: reglas fijas sobre errores típicos del
 * reconocimiento de voz (términos partidos, homófonos, tildes, unidades,
 * comandos de voz y puntuación). Tarda microsegundos, no compite con la
 * generación del informe por la CPU y no puede inventar nada: solo
 * sustituye formas que no son palabras médicas por las que sí lo son.
 */

import { medidas, nucleos, inventa } from "./informe-local";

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
    ["internal increase", "interval increase"],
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
