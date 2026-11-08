/**
 * The first-run model download.
 *
 * The two models are about 5 GB together, which is why they are not in the
 * installer: a 5 GB download that fails at 90% and has to start again as a
 * reinstall is how people give up on a product. They are fetched after
 * installation, into the user's own data directory, and the download can
 * be resumed.
 *
 * Resuming is the whole point of this file. A radiologist's hospital
 * connection drops; an HTTP Range request picks up from the byte that
 * already arrived, so the second attempt costs what is left and not what
 * was already paid for.
 */

import { createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from "fs";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import path from "path";

export interface ModelSpec {
  /** The file name the launcher looks for. */
  file: string;
  /** What it is, for the setup screen. */
  label: string;
  /** Roughly how big, so the screen can show progress before the server answers. */
  approxBytes: number;
}

export interface ModelProgress {
  file: string;
  label: string;
  state: "missing" | "downloading" | "ready" | "failed";
  received: number;
  total: number;
  error?: string;
}

/**
 * The models this build expects.
 *
 * Named for the product and not for the upstream project: the file names
 * end up in the user's folder, and the names of the AI projects behind
 * them do not belong in anything a user sees.
 */
export const MODELS: ModelSpec[] = [
  { file: "radiogenia-report.gguf", label: "Redacción de informes", approxBytes: 2_500_000_000 },
  { file: "radiogenia-voice.bin", label: "Dictado por voz", approxBytes: 1_600_000_000 },
];

/** Where the launcher looks for them. */
export function modelsDir(): string {
  return process.env.RADIOGENAI_MODELS_DIR || path.join(process.cwd(), "models");
}

/** Where they are downloaded from. One variable, so a mirror is a config change. */
export function modelsBaseUrl(): string {
  return (process.env.RADIOGENAI_MODELS_URL || "https://radiogen.ai/models").replace(/\/+$/, "");
}

export function modelPath(file: string): string {
  return path.join(modelsDir(), file);
}

/* ── Progress, shared between the API route and the download ─────────── */

const progress = new Map<string, ModelProgress>();

/**
 * The real size of each model, once the server has been asked.
 *
 * Without this the screen mixes a measured number with a guess: the
 * headline percentage is computed over `approxBytes` while each row
 * shows its own true progress, so the two disagree — the total read 4%
 * while the model above it read 30%, which makes the whole screen look
 * broken. One HEAD request per model removes the guess.
 */
const sizes = new Map<string, number>();

export async function refreshModelSizes(signal?: AbortSignal): Promise<void> {
  await Promise.all(MODELS.map(async (m) => {
    if (sizes.has(m.file) || existsSync(modelPath(m.file))) return;
    try {
      const res = await fetch(`${modelsBaseUrl()}/${m.file}`, { method: "HEAD", signal });
      const length = Number(res.headers.get("content-length") || 0);
      if (res.ok && length > 0) sizes.set(m.file, length);
    } catch { /* the estimate stands until the download itself reports */ }
  }));
}

export function modelStatus(): ModelProgress[] {
  return MODELS.map((m) => {
    const live = progress.get(m.file);
    if (live) return live;
    const target = modelPath(m.file);
    if (existsSync(target)) {
      return { file: m.file, label: m.label, state: "ready", received: statSync(target).size, total: statSync(target).size };
    }
    // A half-finished download counts as progress the user already paid
    // for, so the screen shows it rather than starting from zero.
    const partial = `${target}.part`;
    const received = existsSync(partial) ? statSync(partial).size : 0;
    return { file: m.file, label: m.label, state: "missing", received, total: sizes.get(m.file) ?? m.approxBytes };
  });
}

export function allModelsReady(): boolean {
  return MODELS.every((m) => existsSync(modelPath(m.file)));
}

/** For tests. */
export function _resetModelProgress() {
  progress.clear();
  sizes.clear();
}

/* ── The download ────────────────────────────────────────────────────── */

/**
 * Fetches one model, resuming a partial file if there is one.
 *
 * It writes to `<name>.part` and renames only at the end, so an
 * interrupted download can never be mistaken for a finished model — the
 * launcher would start a model server on a truncated file and fail in a
 * way that looks like a broken installation.
 */
export async function downloadModel(spec: ModelSpec, signal?: AbortSignal): Promise<void> {
  const dir = modelsDir();
  mkdirSync(dir, { recursive: true });
  const target = path.join(dir, spec.file);
  const partial = `${target}.part`;
  if (existsSync(target)) return;

  const from = existsSync(partial) ? statSync(partial).size : 0;
  const live: ModelProgress = {
    file: spec.file, label: spec.label, state: "downloading", received: from,
    total: sizes.get(spec.file) ?? spec.approxBytes,
  };
  progress.set(spec.file, live);

  try {
    const res = await fetch(`${modelsBaseUrl()}/${spec.file}`, {
      headers: from > 0 ? { Range: `bytes=${from}-` } : {},
      signal,
    });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);

    // A server that ignores Range answers 200 with the whole file. Appending
    // it to what we already have would silently corrupt the model, so the
    // partial file is discarded instead.
    const resuming = res.status === 206;
    if (from > 0 && !resuming) {
      unlinkSync(partial);
      live.received = 0;
    }

    const length = Number(res.headers.get("content-length") || 0);
    if (length) {
      live.total = live.received + length;
      sizes.set(spec.file, live.total);
    }

    const out = createWriteStream(partial, { flags: resuming ? "a" : "w" });
    // The cast is the usual DOM/Node stream-type mismatch: fetch gives a
    // web ReadableStream, Node's pipeline wants a Node one, and the two
    // declarations disagree on the buffer type although they interoperate.
    const body = Readable.fromWeb(res.body as Parameters<typeof Readable.fromWeb>[0]);
    body.on("data", (chunk) => { live.received += chunk.length; });
    await pipeline(body, out);

    renameSync(partial, target);
    live.state = "ready";
    live.total = live.received;
  } catch (err) {
    live.state = "failed";
    live.error = err instanceof Error ? err.message : String(err);
    throw err;
  }
}

/** Fetches whatever is missing, one at a time so the connection is not split. */
export async function downloadMissingModels(signal?: AbortSignal): Promise<void> {
  for (const spec of MODELS) {
    if (!existsSync(modelPath(spec.file))) await downloadModel(spec, signal);
  }
}
