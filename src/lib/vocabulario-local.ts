import { plegar } from "./informe-local";
import { DEFAULT_TEMPLATES } from "./templates";
import { getWhisperPrompt } from "./whisper-prompts";
import { buildClinicalReferenceData } from "./chatbot-knowledge";
import * as listas from "./clinical-checklist-kb";
import * as claves from "./radiology-keywords";

let vocabulario: Set<string> | null = null;
const raiz = (w: string) => plegar(w).replace(/(es|s)$/, "").replace(/[oa]$/, "");

/** ¿Es una palabra de las plantillas, las listas de comprobación o las guías de la app? */
export function esMedica(palabra: string): boolean {
  if (!vocabulario) {
    const texto = [DEFAULT_TEMPLATES, listas, claves, ["es", "en", "pt"].map((l) => [getWhisperPrompt(l), buildClinicalReferenceData(l as "es")])]
      .map((x) => JSON.stringify(x)).join(" ");
    vocabulario = new Set((plegar(texto).match(/[a-z]{4,}/g) || []).map(raiz));
  }
  return vocabulario.has(raiz(palabra));
}
