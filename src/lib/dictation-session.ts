/** What the browser needs to open the speech socket, and until when. */
export interface DictationCredential {
  key: string;
  /** How the socket presents it: an API key is a "token", a grant a "bearer". */
  scheme: "token" | "bearer";
  /** Epoch ms after which it must not be used to open a connection. */
  usableUntil: number;
}

const DEFAULT_TTL_S = 120;
/** Never open a socket with a credential about to lapse mid-handshake. */
const SAFETY_MARGIN_S = 20;

/**
 * Reads the credential the server issued, honouring ITS lifetime. The client
 * used to assume four minutes for a key that lasted two, so dictating between
 * the second and the fourth minute after opening the page used a dead key.
 */
export function readCredential(
  data: { key?: string; scheme?: string; expiresInSeconds?: number },
  now: number = Date.now(),
): DictationCredential | null {
  if (!data.key) return null;
  const ttl = Number(data.expiresInSeconds) > 0 ? Number(data.expiresInSeconds) : DEFAULT_TTL_S;
  return {
    key: data.key,
    scheme: data.scheme === "bearer" ? "bearer" : "token",
    usableUntil: now + Math.max(0, ttl - SAFETY_MARGIN_S) * 1000,
  };
}

/** The message for a getUserMedia failure, by the reason the browser gives. */
export function microphoneErrorKey(err: unknown): string {
  const name = (err as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") return "dictation.mic_denied";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "dictation.mic_missing";
  if (name === "NotReadableError" || name === "AbortError") return "dictation.mic_busy";
  return "dictation.mic_failed";
}
