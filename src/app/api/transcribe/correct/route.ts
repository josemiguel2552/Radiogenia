import { aplicarCorreccion, aplicarElecciones, cambioClaro, corregirDictado, juntarDudas, promptCorreccionIA, promptElegir, sospechosas, type Veredicto } from "@/lib/correccion-dictado";
import { elegirLocal, preguntarLocal } from "@/lib/ia-local-llamada";
import { isLocalMode } from "@/lib/local-mode";
export const maxDuration = 300;

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGlobalAIConfig, resolveApiKey } from "@/lib/auth-helpers";
import { generateAIWithUsage } from "@/lib/ai-provider";
import { logAICost } from "@/lib/log-ai-cost";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { checkDictationLimit } from "@/lib/auth-helpers";

function buildModalityContext(modality: string | undefined, isEs: boolean): string {
  if (!modality) return "";
  const m = modality.toLowerCase();

  if (m === "mri" || m === "rm") {
    return isEs
      ? `TERMINOLOGÍA ESPERADA (RM): hiperintenso, hipointenso, isointenso, señal T1, señal T2, FLAIR, difusión, restricción, realce, gadolinio, secuencia, corte axial/sagital/coronal, sustancia blanca, sustancia gris, cuerpo calloso, hipocampo, ventrículo, surco, cisterna.
DESAMBIGUACIÓN: en RM "señal" es correcto, "densidad/atenuación" NO (son de TC). "Eco" aislado probablemente es "eco de gradiente", no "ecogenicidad" (que es de ecografía).\n`
      : `EXPECTED TERMINOLOGY (MRI): hyperintense, hypointense, isointense, T1 signal, T2 signal, FLAIR, diffusion, restriction, enhancement, gadolinium, sequence, axial/sagittal/coronal, white matter, gray matter, corpus callosum, hippocampus, ventricle, sulcus, cistern.
DISAMBIGUATION: in MRI "signal" is correct, "density/attenuation" is NOT (that's CT). "Echo" alone is likely "gradient echo", not "echogenicity" (that's ultrasound).\n`;
  }
  if (m === "ct" || m === "tc") {
    return isEs
      ? `TERMINOLOGÍA ESPERADA (TC): densidad, atenuación, hiperdenso, hipodenso, isodenso, realce, contraste yodado, ventana pulmonar/ósea/mediastínica, Hounsfield, corte axial, reconstrucción coronal/sagital, MPR, MIP.
DESAMBIGUACIÓN: en TC "densidad/atenuación" es correcto, "señal/intensidad de señal" NO (son de RM). "Eco" NO aplica en TC.\n`
      : `EXPECTED TERMINOLOGY (CT): density, attenuation, hyperdense, hypodense, isodense, enhancement, iodinated contrast, lung/bone/mediastinal window, Hounsfield, axial slice, coronal/sagittal reconstruction, MPR, MIP.
DISAMBIGUATION: in CT "density/attenuation" is correct, "signal/signal intensity" is NOT (that's MRI). "Echo" does NOT apply in CT.\n`;
  }
  if (m === "ultrasound" || m === "ecografía" || m === "us") {
    return isEs
      ? `TERMINOLOGÍA ESPERADA (Ecografía): ecogenicidad, ecoestructura, hipoecoico, hiperecoico, isoecoico, anecoico, sombra acústica, refuerzo posterior, Doppler, flujo, vascularización, transductor.
DESAMBIGUACIÓN: en ecografía "ecogenicidad/ecoestructura" es correcto, "señal/densidad/atenuación" NO (son de RM/TC). "Realce" NO aplica (no hay contraste IV habitual).\n`
      : `EXPECTED TERMINOLOGY (Ultrasound): echogenicity, echotexture, hypoechoic, hyperechoic, isoechoic, anechoic, acoustic shadow, posterior enhancement, Doppler, flow, vascularity, transducer.
DISAMBIGUATION: in ultrasound "echogenicity/echotexture" is correct, "signal/density/attenuation" is NOT (that's MRI/CT). "Enhancement" does NOT apply (no routine IV contrast).\n`;
  }
  if (m === "xray" || m === "rx" || m === "radiografía") {
    return isEs
      ? `TERMINOLOGÍA ESPERADA (Rx): radiopaco, radiolúcido, densidad, silueta, índice cardiotorácico, trama broncovascular, senos costofrénicos, mediastino, hilios, campos pulmonares.
DESAMBIGUACIÓN: en Rx NO se usa "señal" (RM), "ecogenicidad" (eco), ni "atenuación/Hounsfield" (TC).\n`
      : `EXPECTED TERMINOLOGY (XRay): radiopaque, radiolucent, density, silhouette, cardiothoracic ratio, bronchovascular markings, costophrenic angles, mediastinum, hila, lung fields.
DISAMBIGUATION: in XRay do NOT use "signal" (MRI), "echogenicity" (ultrasound), or "attenuation/Hounsfield" (CT).\n`;
  }
  if (m === "mammography" || m === "mamografía" || m === "mg") {
    return isEs
      ? `TERMINOLOGÍA ESPERADA (Mamografía): densidad mamaria, microcalcificaciones, nódulo, masa, distorsión arquitectural, asimetría, axila, ganglio, BI-RADS, espiculado, lobulado, redondeado.
DESAMBIGUACIÓN: en mamografía "densidad" es correcto. NO se usa "señal" (RM), "ecogenicidad" (eco).\n`
      : `EXPECTED TERMINOLOGY (Mammography): breast density, microcalcifications, nodule, mass, architectural distortion, asymmetry, axilla, lymph node, BI-RADS, spiculated, lobulated, round.
DISAMBIGUATION: in mammography "density" is correct. Do NOT use "signal" (MRI), "echogenicity" (ultrasound).\n`;
  }
  return "";
}

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const rl = rateLimit(`transcribe:${user.id}`, RATE_LIMITS.transcribe);
    if (!rl.allowed) return rl.errorResponse!;

    const quota = await checkDictationLimit(user.id);
    if (!quota.allowed && quota.reason === "org_disabled") {
      // Not a quota: this hospital has dictation switched off.
      return NextResponse.json({
        corrected: "",
        error: "Voice dictation is not enabled for your hospital",
        code: "DICTATION_DISABLED",
      }, { status: 403 });
    }
    if (!quota.allowed) {
      return NextResponse.json({ corrected: "", error: "Dictation limit reached" }, { status: 429 });
    }

    const { text, modality, studyType, language, ia, aceptadas } = await req.json();
    if (!text || typeof text !== "string" || text.trim().length < 3) {
      return NextResponse.json({ corrected: text || "" });
    }
    // En local, corrección por reglas en vez de una llamada al modelo de
    // texto: es inmediata, no compite con la generación del informe por la
    // CPU y no puede inventar contenido clínico.
    if (isLocalMode()) {
      const lang = language || "es";
      const reglas = corregirDictado(text, lang);
      // Con el botón "Corregir errores": el modelo propone el texto
      // corregido y cada cambio se acepta o se descarta por separado.
      if (ia) {
        const estudio = typeof modality === "string" ? modality : "";
        // Primero las palabras bien escritas que no pintan nada en la frase:
        // el modelo elige entre los términos que suenan como ellas.
        const dejadas = Array.isArray(aceptadas) ? aceptadas.filter((x): x is string => typeof x === "string").slice(0, 500) : [];
        const veredictos: Veredicto[] = [];
        for (const sospecha of sospechosas(reglas, lang, dejadas)) {
          const q = promptElegir(sospecha, reglas, lang, estudio);
          const p = await elegirLocal(q, q.opciones.length + 1);
          if (p) veredictos.push({ sospecha, opciones: q.opciones, p });
        }
        const e = aplicarElecciones(reglas, veredictos);
        // Después, erratas, palabras partidas, concordancia y puntuación.
        const cfg = await getGlobalAIConfig();
        const r = await preguntarLocal(cfg, promptCorreccionIA(e.texto, lang, estudio), Math.min(2500, Math.ceil(e.texto.length / 2) + 200));
        const { texto, hechos, descartados } = r ? aplicarCorreccion(e.texto, r, (c) => cambioClaro(c, e.dudas, e.texto)) : { texto: e.texto, hechos: [], descartados: [] };
        const dudas = juntarDudas(texto, e.dudas, descartados, dejadas);
        return NextResponse.json({ corrected: corregirDictado(texto, lang), ia: r !== null || veredictos.length > 0, cambios: [...e.hechos, ...hechos], dudas });
      }
      return NextResponse.json({ corrected: reglas });
    }

    const globalConfig = await getGlobalAIConfig();

    const taskModel = globalConfig.taskOverrides?.dictation_correction;
    const effectiveProvider = taskModel?.provider || "openai";
    const effectiveModel = taskModel?.modelName || "gpt-4o-mini";
    const apiKey = resolveApiKey(globalConfig, effectiveProvider);

    const isEs = !language || language.startsWith("es");

    const modalityContext = buildModalityContext(modality, isEs);

    const system = isEs
      ? `Eres un corrector de dictados radiológicos transcritos por voz. Corrige errores de transcripción fonética, ortográfica y de puntuación. NO cambies contenido clínico, NO añadas ni elimines hallazgos, NO reformules, NO reordenes.

${modality || studyType ? `CONTEXTO: ${modality ? `Modalidad: ${modality}.` : ""} ${studyType ? `Estudio: ${studyType}.` : ""}` : ""}
${modalityContext}
CORRECCIONES OBLIGATORIAS:

1. PUNTUACIÓN (muy importante — el dictado por voz suele carecer de puntuación):
   - Añade puntos al final de cada oración/hallazgo cuando falten.
   - Añade comas donde sean necesarias para separar enumeraciones, aposiciones y cláusulas.
   - Si el texto es un flujo continuo sin puntuación, segméntalo en oraciones correctas manteniendo el orden exacto.
   - Primera letra después de punto en mayúscula.
   - NO añadas puntuación decorativa ni cambies el significado.

2. Términos mal separados (une siempre): "hipo intenso"→"hipointenso", "hiper intenso"→"hiperintenso", "hipo denso"→"hipodenso", "hiper denso"→"hiperdenso", "hipo ecoico"→"hipoecoico", "hiper ecoico"→"hiperecoico", "neumo tórax"→"neumotórax", "hemo tórax"→"hemotórax", "hepato megalia"→"hepatomegalia", "espleno megalia"→"esplenomegalia", "hidro nefrosis"→"hidronefrosis", "cardio megalia"→"cardiomegalia", "trombo embolismo"→"tromboembolismo", "bronquio ectasias"→"bronquiectasias", "cole litiasis"→"colelitiasis", "cole cistitis"→"colecistitis", "diverti culosis"→"diverticulosis", "retro peritoneal"→"retroperitoneal", "atelec tasia"→"atelectasia", "media estino"→"mediastino", "estea tosis"→"esteatosis", "para traqueal"→"paratraqueal", "peri cardio"→"pericárdico", "eco estructura"→"ecoestructura", "colé doco"→"colédoco"

3. ARTEFACTOS DE COMANDOS DE VOZ: "línea peritoneal" o "peritoneal line" al final de un hallazgo es un comando de voz mal reconocido ("nueva línea") — elimínalo y pon punto + salto de línea. NO es un hallazgo clínico.

4. Homófonos frecuentes: "no dura/nodura/nodo"→"nódulo", "laburo/lavuro/globo"→"lóbulo", "floral/flora/plural"→"pleural", "iliar/ileal/lijar"→"hilar", "supra colicular"→"supraclavicular", "infra colicular"→"infraclavicular", "litia sis"→"litiasis"

5. Acentos: "parenquima"→"parénquima", "nodulo"→"nódulo", "lobulo"→"lóbulo"

6. Unidades: "5 milímetros"→"5 mm", "3 centímetros"→"3 cm"

Mantén la estructura y saltos de línea. Si el texto ya es correcto, devuélvelo igual. Responde SOLO con el texto corregido.`
      : `You are a radiology dictation corrector. Fix speech-to-text errors (phonetic, spelling, misrecognized medical terms) AND punctuation. Do NOT change clinical content, add/remove findings, rephrase, or reorder.

${modality || studyType ? `CONTEXT: ${modality ? `Modality: ${modality}.` : ""} ${studyType ? `Study: ${studyType}.` : ""}` : ""}
${modalityContext}
MANDATORY FIXES:

1. PUNCTUATION (very important — voice dictation often lacks punctuation):
   - Add periods at the end of each sentence/finding when missing.
   - Add commas where needed for enumerations, appositions, and clauses.
   - If text is a continuous flow without punctuation, segment it into proper sentences keeping exact order.
   - Capitalize first letter after periods.
   - Do NOT add decorative punctuation or change meaning.

2. Rejoin split compound terms: "hypo intense"→"hypointense", "hyper dense"→"hyperdense", "retro peritoneal"→"retroperitoneal", "pneumo thorax"→"pneumothorax", "atel ectasis"→"atelectasis", etc.
3. Fix STT misrecognitions (common Deepgram errors): "consultative"→"consolidative", "consulted"→"consolidated", "internal increase"→"interval increase", "iLocalated/I located/I lock you lated"→"loculated", "impetigo"→"empyema", "employee ma"→"empyema", "cavity nation"→"cavitation", "high laryn pharynopathy/high laryngeal apathy"→"hiliar lymphadenopathy" or "hilar lymphadenopathy", "laryn pharynopathy"→"lymphadenopathy"
4. VOICE COMMAND ARTIFACTS: "peritoneal line" at the end of a finding is a misheard voice command "new line" — remove it entirely and add a period + line break instead. It is NOT a clinical finding.
5. Fix word fusion: "lymph nodesThe"→"lymph nodes. The", "consolidatioand"→"consolidation and"
6. Fix homophones: "new frosts"→"nephrosis", "pare nkima"→"parenchyma", "adder no path he"→"adenopathy", "plural"→"pleural", "medi a steinum"→"mediastinum"
7. Units: "5 millimeters"→"5 mm", "3 centimeters"→"3 cm"
8. Use modality/study type to disambiguate.
9. If a word looks like a truncated medical term (e.g. "consolidatio", "atelectasi"), complete it.

Keep exact structure and line breaks. Return text as-is if correct. Respond ONLY with corrected text.`;

    const result = await generateAIWithUsage({
      provider: effectiveProvider,
      modelName: effectiveModel,
      apiKey,
      system,
      user: text,
      maxTokens: Math.max(512, Math.ceil(text.length * 1.2)),
    });

    logAICost({ userId: user.id, action: "dictation_correction", provider: effectiveProvider, model: effectiveModel, inputTokens: result.usage.inputTokens, outputTokens: result.usage.outputTokens });

    return NextResponse.json({ corrected: result.text.trim() || text });
  } catch {
    return NextResponse.json({ corrected: "" });
  }
}
