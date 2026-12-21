/**
 * The absolute URL to send someone to, or null if it leaves this site.
 *
 * Compares parsed origins. A string prefix is not enough:
 * "https://radiogen.ai.example.com" starts with "https://radiogen.ai", and
 * "//example.com" starts with "/".
 */
export function sameOriginRedirect(target: unknown, origin: string): string | null {
  if (typeof target !== "string" || !target) return null;
  try {
    const url = new URL(target, origin);
    return url.origin === new URL(origin).origin ? url.toString() : null;
  } catch {
    return null;
  }
}
