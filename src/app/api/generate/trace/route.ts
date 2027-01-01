export const maxDuration = 120;

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { getGlobalAIConfig, resolveApiKey, hasPlatformAccess } from "@/lib/auth-helpers";
import { generateAIWithUsage } from "@/lib/ai-provider";
import { isLocalMode } from "@/lib/local-mode";
import { trazaLocal } from "@/lib/traza-local";

/** Lo que se devuelve cuando la trazabilidad no se puede hacer. */
const TRAZA_OMITIDA = {
  mappings: [], unmatched: [], hallucinations: [],
  repaired: false, corrected_findings: null, repaired_items: [],
  skipped: true,
};
import { logAICost } from "@/lib/log-ai-cost";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { stripPii } from "@/lib/pii-detect";
import { logPiiStrip } from "@/lib/pii-log";
import { toErrorResponse } from "@/lib/api-error";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // En la versión descargable, sin modelo: con él era la llamada más cara
    // de todo el botón "Generar" y la conclusión esperaba a que terminase.
    if (isLocalMode()) {
      const { dictation = "", findings = "", outputLanguage = "es" } = await req.json();
      return NextResponse.json({ ...TRAZA_OMITIDA, ...trazaLocal(String(dictation), String(findings), String(outputLanguage)), skipped: false });
    }

    const rl = rateLimit(`generate:${user.id}`, RATE_LIMITS.generate);
    if (!rl.allowed) return rl.errorResponse!;

    // Card-first billing: no AI usage without an active subscription, even
    // via direct API calls with a live session.
    if (!(await hasPlatformAccess(user.id))) {
      return NextResponse.json({ error: "Subscription required", code: "SUBSCRIPTION_REQUIRED" }, { status: 403 });
    }


    const body = await req.json();
    const { cleaned: dictation, strippedCount: sc1, strippedTypes: st1 } = stripPii(body.dictation || "");
    const { cleaned: findings, strippedCount: sc2, strippedTypes: st2 } = stripPii(body.findings || "");
    const mergedTypes: Record<string, number> = { ...st1 };
    for (const [k, v] of Object.entries(st2)) mergedTypes[k] = (mergedTypes[k] || 0) + v;
    logPiiStrip(user.id, "trace", sc1 + sc2, mergedTypes);
    const { outputLanguage } = body;
    if (!dictation || !findings) {
      return NextResponse.json({ error: "Missing dictation or findings" }, { status: 400 });
    }

    const globalConfig = await getGlobalAIConfig();
    const lang = outputLanguage || "es";

    const system = `You are a medical report auditing assistant. You perform bidirectional traceability AND automatic repair in a SINGLE pass.

IMPORTANT CONTEXT: The findings are from a STRUCTURED radiology report. In structured reports, sections not mentioned in the dictation are expected to contain normal/default descriptors (e.g. "Normal gallbladder", "No biliary dilation", "Normal in size and morphology", "Normal caliber", "No significant abnormalities", "No lymphadenopathy", "No free fluid"). These are standard normality phrases and must NEVER be flagged as hallucinations — they are required parts of a complete structured report.

STEP 1 — TRACE:
A) DICTATION → FINDINGS (omission check): Split the dictation into individual clinical observations. For each, identify which findings section contains it. Mark as unmatched if missing.
B) FINDINGS → DICTATION (hallucination check): Flag ONLY specific abnormal clinical findings, measurements, or pathological descriptions in the findings that are NOT backed by the dictation. Do NOT flag:
   - Normal/default phrases in any section (e.g. "unremarkable", "normal", "no abnormalities", "within normal limits")
   - Standard normality descriptions for sections not mentioned in dictation
   - Boilerplate structured report language

STEP 2 — REPAIR (only if unmatched or hallucinations exist):
If there are omissions: integrate each omitted fragment into the appropriate findings section naturally, matching the report style.
If there are hallucinations: remove only the hallucinated detail (not the entire section). If removing leaves a section empty, write a normal/default phrase.
Then re-map the corrected findings in the same format.

OUTPUT — respond ONLY with valid JSON:
{
  "mappings": [{"dictation_fragment": "exact phrase", "section": "Section name", "matched": true}],
  "unmatched": [{"dictation_fragment": "phrase", "reason": "brief reason"}],
  "hallucinations": [{"findings_fragment": "detail", "section": "Section name", "reason": "brief reason"}],
  "repaired": false,
  "corrected_findings": null,
  "repaired_items": []
}

If repair was needed, set "repaired": true and "corrected_findings" to the FULL corrected findings text (in ${lang}). The mappings/unmatched/hallucinations should reflect the FINAL corrected state (mappings should be complete, unmatched should be empty, hallucinations should be empty). Also populate "repaired_items" with an array of EACH omission that was auto-integrated: [{"dictation_fragment": "the original phrase", "inserted_into_section": "Section name where it was placed", "reason": "why it was originally omitted"}].

If no repair was needed, set "repaired": false, "corrected_findings": null, "repaired_items": [], and return the trace of the original findings.`;

    const userMsg = `DICTATION:\n${dictation}\n\nSTRUCTURED FINDINGS:\n${findings}`;

    const taskModel = globalConfig.taskOverrides?.trace;
    const effectiveProvider = taskModel?.provider || globalConfig.provider;
    const effectiveModel = taskModel?.modelName || globalConfig.modelName;
    const aiResult = await generateAIWithUsage({
      provider: effectiveProvider,
      modelName: effectiveModel,
      apiKey: resolveApiKey(globalConfig, effectiveProvider),
      customBaseUrl: globalConfig.customBaseUrl,
      system,
      user: userMsg,
      maxTokens: 8192,
    });
    const raw = aiResult.text;

    logAICost({ userId: user.id, action: "generate_trace", provider: effectiveProvider, model: effectiveModel, inputTokens: aiResult.usage.inputTokens, outputTokens: aiResult.usage.outputTokens });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) {
      // Un modelo pequeño que no devuelve el JSON pedido no es un fallo
      // de la aplicación: el informe ya está escrito y esto solo era una
      // comprobación accesoria. Un 500 aquí es ruido en los registros
      // donde luego hay que buscar los fallos de verdad.
      if (isLocalMode()) return NextResponse.json(TRAZA_OMITIDA);
      return NextResponse.json({ error: "Failed to parse trace" }, { status: 500 });
    }

    const result = JSON.parse(jsonMatch[0]);
    if (!result.hallucinations) result.hallucinations = [];
    if (!result.mappings) result.mappings = [];
    if (!result.unmatched) result.unmatched = [];
    if (result.repaired === undefined) result.repaired = false;
    if (result.corrected_findings === undefined) result.corrected_findings = null;
    if (!result.repaired_items) result.repaired_items = [];

    return NextResponse.json(result);
  } catch (error) {
    // La trazabilidad es una comprobación accesoria: compara lo dictado
    // con lo redactado y avisa de omisiones. Si el modelo no devuelve el
    // JSON que se le pide —cosa frecuente en un modelo pequeño como el
    // que corre en un portátil— eso no debe convertirse en un error de
    // la aplicación. El informe ya está escrito.
    //
    // Devolver un resultado vacío en vez de un 500 quita de los
    // registros un fallo que no lo es, que es ruido donde luego hay que
    // buscar los fallos de verdad.
    if (isLocalMode()) {
      console.warn("[trace] el modelo local no devolvió JSON; se omite la trazabilidad");
      return NextResponse.json(TRAZA_OMITIDA);
    }
    return toErrorResponse(error);
  }
}
