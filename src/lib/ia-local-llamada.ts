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
