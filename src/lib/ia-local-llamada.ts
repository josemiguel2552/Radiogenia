import { generateAIWithUsageFallback } from "./ai-fallback";
import { resolveApiKey, type GlobalAIConfig } from "./auth-helpers";
import { modeloAjustadoPresente } from "./local-models";

/**
 * Una pregunta corta al modelo del ordenador. Devuelve null si no hay
 * respuesta: quien llama tiene siempre un plan B sin modelo, así que un
 * motor caído o lento nunca deja al radiólogo sin informe.
 */
export async function preguntarLocal(
  config: GlobalAIConfig,
  prompt: { system: string; user: string },
  maxTokens: number,
  extra?: Record<string, unknown>,
): Promise<string | null> {
  try {
    return await pedirLocal(config, prompt, maxTokens, extra);
  } catch {
    return null;
  }
}

/** Igual, pero si el motor falla lanza el error: para botones que deben avisar y no callar. */
export async function pedirLocal(
  config: GlobalAIConfig,
  prompt: { system: string; user: string },
  maxTokens: number,
  extra?: Record<string, unknown>,
): Promise<string> {
  const provider = config.provider;
  const r = await generateAIWithUsageFallback({
    config,
    provider,
    modelName: config.modelName,
    apiKey: resolveApiKey(config, provider) || "local",
    customBaseUrl: config.customBaseUrl,
    system: prompt.system,
    user: prompt.user,
    maxTokens,
    extra,
  });
  return (r.text || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim();
}

/** Obliga al motor a responder con un JSON de esta forma. */
export const conEsquema = (schema: object) => ({ response_format: { type: "json_schema", json_schema: { name: "respuesta", schema } } });

/**
 * El ajuste fino aprendió a escribir conclusiones. Para reordenar, extraer o
 * conversar se aparta: con él, en la prueba con el modelo real, «un solo
 * punto» no hacía caso, se perdía una recomendación y los campos de las
 * plantillas salían en inglés.
 */
export const sinAjuste = () => (modeloAjustadoPresente() ? { lora: [{ id: 0, scale: 0 }] } : {});

/**
 * Probabilidad de «sí» del motor local para una pregunta de sí/no (lee las
 * probabilidades del primer token). null si el motor no responde o no
 * las da: quien llama trata ese hallazgo con las reglas.
 */
export async function probabilidadLocal(prompt: { system: string; user: string }): Promise<number | null> {
  const url = process.env.OLLAMA_URL;
  if (!url) return null;
  try {
    const r = await fetch(`${url.replace(/\/+$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
        temperature: 0, max_tokens: 1, logprobs: true, top_logprobs: 10,
        chat_template_kwargs: { enable_thinking: false },
      }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    const top = d.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs;
    const { probabilidadSi } = await import("./informe-ia-local");
    return Array.isArray(top) ? probabilidadSi(top) : null;
  } catch {
    return null;
  }
}

/**
 * Probabilidad de cada opción (A, B, C…) en una pregunta de elegir, leída del
 * primer token. Sin el ajuste fino. null si el motor no responde.
 */
export async function elegirLocal(prompt: { system: string; user: string }, n: number, url = process.env.OLLAMA_URL, lora: object = sinAjuste()): Promise<number[] | null> {
  if (!url) return null;
  try {
    const r = await fetch(`${url.replace(/\/+$/, "")}/v1/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({
        messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
        temperature: 0, max_tokens: 1, logprobs: true, top_logprobs: 12, chat_template_kwargs: { enable_thinking: false }, ...lora,
      }),
    });
    if (!r.ok) return null;
    const top = (await r.json()).choices?.[0]?.logprobs?.content?.[0]?.top_logprobs;
    if (!Array.isArray(top)) return null;
    const p = new Array<number>(n).fill(0);
    for (const t of top as { token: string; logprob: number }[]) {
      const k = /^[A-Z]$/.test(t.token.trim()) ? t.token.trim().charCodeAt(0) - 65 : -1;
      if (k >= 0 && k < n) p[k] += Math.exp(t.logprob);
    }
    const suma = p.reduce((a, b) => a + b, 0);
    return suma > 0.2 ? p.map((x) => x / suma) : null;
  } catch {
    return null;
  }
}
