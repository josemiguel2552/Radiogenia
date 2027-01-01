import { generateAIWithUsageFallback } from "./ai-fallback";
import { resolveApiKey, type GlobalAIConfig } from "./auth-helpers";

/**
 * Una pregunta corta al modelo del ordenador. Devuelve null si no hay
 * respuesta: quien llama tiene siempre un plan B sin modelo, así que un
 * motor caído o lento nunca deja al radiólogo sin informe.
 */
export async function preguntarLocal(
  config: GlobalAIConfig,
  prompt: { system: string; user: string },
  maxTokens: number,
): Promise<string | null> {
  try {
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
    });
    return r.text || null;
  } catch {
    return null;
  }
}

/**
 * Como preguntarLocal, pero al modelo SIN el ajuste, que está entrenado
 * para colocar y concluir, no para otras tareas. El motor permite apagarlo
 * en cada petición; si no contesta, la vía de siempre.
 */
export async function preguntarSinAjuste(
  config: GlobalAIConfig,
  prompt: { system: string; user: string },
  maxTokens: number,
): Promise<string | null> {
  const url = process.env.OLLAMA_URL;
  if (url) {
    try {
      const r = await fetch(`${url.replace(/\/+$/, "")}/v1/chat/completions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          messages: [{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }],
          temperature: 0, max_tokens: maxTokens, lora: [{ id: 0, scale: 0 }],
          chat_template_kwargs: { enable_thinking: false },
        }),
      });
      if (r.ok) return (await r.json()).choices?.[0]?.message?.content || null;
    } catch { /* la vía de siempre */ }
  }
  return preguntarLocal(config, prompt, maxTokens);
}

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
