/**
 * Local mode: the whole product on one machine, with no Supabase and no
 * internet.
 *
 * Switched on by RADIOGENAI_LOCAL=1 at run time. Everything that would have
 * gone to Supabase goes to a JSON file beside the app instead, and the only
 * user is whoever is sitting at the keyboard.
 *
 * ── Why this cannot leak into the hosted product ────────────────────────
 *
 * Bypassing authentication is the most dangerous switch in this codebase:
 * with it on, every API route treats the caller as a signed-in user. So it
 * is not enough for the variable to be absent from Vercel — it has to be
 * IGNORED there even if someone sets it by accident, pastes the wrong
 * .env, or copies a local config into the dashboard.
 *
 * Hence the second condition: any sign of a managed deployment turns the
 * switch off permanently, whatever the variable says. A deployed Radiogenia
 * cannot be put into local mode, by anyone, including by mistake.
 */

/** True on Vercel and the other managed hosts, by their own injected vars. */
function isManagedDeployment(): boolean {
  return Boolean(
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NETLIFY ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.K_SERVICE,          // Cloud Run / Knative
  );
}

/**
 * Whether this process is the single-machine build.
 *
 * Read it on the server only. It is deliberately not a NEXT_PUBLIC_
 * variable: a browser must never be able to tell the server it is local.
 */
export function isLocalMode(): boolean {
  if (isManagedDeployment()) return false;
  return process.env.RADIOGENAI_LOCAL === "1";
}

/**
 * The one account in local mode.
 *
 * A fixed id rather than a random one, so the JSON store keeps working
 * across restarts and the user's templates and settings survive.
 */
export const LOCAL_USER = {
  id: "00000000-0000-4000-8000-000000000001",
  email: "local@radiogen.ai",
} as const;

/** Where the local database lives, overridable for tests and packaging. */
export function localStorePath(): string {
  return process.env.RADIOGENAI_LOCAL_STORE || ".radiogenai-local.json";
}

/**
 * Where the licence token is kept.
 *
 * Beside the store rather than inside it: the store is the radiologist's
 * data and gets copied and backed up, while the licence belongs to the
 * machine and to the person who bought it.
 *
 * Only the path lives here. Reading and writing the file is in
 * local-license.ts, because this module is bundled into the edge
 * middleware, which has no filesystem.
 */
export function localLicensePath(): string {
  return process.env.RADIOGENAI_LOCAL_LICENSE || ".radiogenai-license";
}

/**
 * Where the local transcription server listens.
 *
 * whisper.cpp ships a server that speaks the SAME OpenAI-compatible
 * /v1/audio/transcriptions endpoint the product already posts to, so local
 * dictation is a change of address rather than a new integration — the
 * domain vocabulary in whisper-prompts.ts, the language hint and the prior
 * context all travel unchanged.
 *
 * A separate port from the language model because they are two processes:
 * one holds a 2.5 GB model for writing, the other a 0.5 GB model for
 * listening, and on a CPU machine you want them loaded once and left alone.
 */
export function localWhisperUrl(): string {
  return (process.env.RADIOGENAI_LOCAL_WHISPER_URL || "http://localhost:8178").replace(/\/+$/, "");
}
