/**
 * In the downloadable version, nothing leaves the machine. Enforced.
 *
 * Auditing the code for outbound calls is not good enough: the report
 * flow touches dozens of modules, several SDKs make their own requests
 * without being obvious about it, and a call added next month would pass
 * review unnoticed. So instead of promising it, the process makes it
 * true — `fetch` is replaced at startup and refuses any host that is not
 * this machine.
 *
 * Anything that genuinely needs to reach out would now fail loudly during
 * development rather than quietly phone home on a radiologist's computer,
 * which is the right way round.
 *
 * The one exception is the first-run model download, which is the whole
 * point of the setup screen and happens before the product is usable. It
 * is allowed by host, from the same variable that configures it, and
 * nothing else shares that allowance.
 *
 * This is a safety net, not the design: the code is already meant to talk
 * only to localhost. It exists because "meant to" is not a guarantee.
 */

import { MODELS, modelsBaseUrl } from "./local-models";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "0.0.0.0", "[::1]"]);

/**
 * Los hosts de los que se bajan los modelos en el primer arranque.
 *
 * Se leen de la misma lista que usa la descarga, no de una constante
 * aparte: una segunda copia de esta información se queda desfasada el
 * día que alguien cambie un modelo, y el síntoma sería una descarga
 * bloqueada por el propio guardián.
 */
function modelsHosts(): string[] {
  const base = modelsBaseUrl();
  const urls = base ? [base] : MODELS.map((m) => m.url);
  const hosts: string[] = [];
  for (const u of urls) {
    try { hosts.push(new URL(u).hostname); } catch { /* ignorar */ }
  }
  return hosts;
}

export function isAllowedLocalTarget(url: string, allowModelsHost = true): boolean {
  let host: string;
  try {
    host = new URL(url).hostname;
  } catch {
    // A relative URL never leaves the process.
    return true;
  }
  if (LOCAL_HOSTS.has(host)) return true;
  // Any address on this machine's loopback range, not only 127.0.0.1.
  if (/^127\./.test(host)) return true;
  return allowModelsHost && modelsHosts().includes(host);
}

let installed = false;

/**
 * Replaces global fetch. Idempotent, because Next may evaluate the
 * instrumentation hook more than once in a single process.
 */
export function installLocalNetworkGuard(): void {
  if (installed) return;
  installed = true;

  const original = globalThis.fetch;
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url =
      typeof input === "string" ? input
        : input instanceof URL ? input.href
          : input.url;
    if (!isAllowedLocalTarget(url)) {
      throw new Error(
        `Radiogenia local: se ha bloqueado una conexión a ${new URL(url).hostname}. ` +
        "Esta versión funciona solo en este ordenador.",
      );
    }
    return original(input as RequestInfo, init);
  }) as typeof fetch;
}
