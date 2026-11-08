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

import { createHash } from "crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync, unlinkSync } from "fs";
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
  /**
   * De dónde se descarga, cuando no hay un espejo propio configurado.
   *
   * Una URL por modelo y no una carpeta común, para que la primera
   * instalación funcione sin que nadie tenga que subir cuatro gigas a
   * ningún sitio. Con RADIOGENAI_MODELS_URL se sirve desde donde se
   * quiera, que es lo que se hará el día que convenga no depender de
   * un tercero.
   */
  url: string;
  /** sha256 conocido, si lo hay. Lo rellena el workflow que los verifica. */
  sha256?: string;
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
  {
    file: "radiogenia-report.gguf",
    label: "Redacción de informes",
    // Medidos y comprobados por el workflow, no estimados.
    approxBytes: 2_497_280_256,
    url: "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
    sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
  },
  {
    file: "radiogenia-voice.bin",
    label: "Dictado por voz",
    approxBytes: 1_624_555_275,
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
    sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
  },
];

/** Where the launcher looks for them. */
export function modelsDir(): string {
  // A plain relative default rather than path.join(process.cwd(), …):
  // Next's tracer sees the dynamic cwd call and concludes the whole
  // project might be read at runtime, so it copies the entire project
  // directory into the standalone output. That is what turned a 86 MB
  // server into gigabytes. `fs` resolves a relative path against the
  // same cwd anyway, so nothing changes at run time.
  return process.env.RADIOGENAI_MODELS_DIR || "models";
}

/** El espejo propio, si se ha configurado uno. */
export function modelsBaseUrl(): string | null {
  const base = process.env.RADIOGENAI_MODELS_URL;
  return base ? base.replace(/\/+$/, "") : null;
}

/** La dirección concreta de un modelo: el espejo si lo hay, su origen si no. */
export function modelUrl(spec: ModelSpec): string {
  const base = modelsBaseUrl();
  return base ? `${base}/${spec.file}` : spec.url;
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

/**
 * Optional `models.json` beside the files: `{ "<file>": { "sha256": "…" } }`.
 *
 * Without it a download that arrives complete but wrong — a truncation
 * the server reported as a full body, a proxy that mangled it, a half
 * mirror — is indistinguishable from a good one, and what the user gets
 * is a model server that fails to start on a machine with no way to
 * diagnose it. With it, a bad file is deleted and reported as a failed
 * download, which is recoverable by pressing the button again.
 *
 * Optional because the manifest is ours to publish and the product must
 * not stop working the day it is missing.
 */
const checksums = new Map<string, string>();
let manifestFetched = false;

async function loadManifest(signal?: AbortSignal): Promise<void> {
  if (manifestFetched) return;
  manifestFetched = true;
  // Los sha256 que el propio código ya conoce, que es el caso cuando se
  // descarga del origen y no hay ningún models.json al lado.
  for (const m of MODELS) if (m.sha256) checksums.set(m.file, m.sha256.toLowerCase());
  const base = modelsBaseUrl();
  if (!base) return;
  try {
    const res = await fetch(`${base}/models.json`, { signal });
    if (!res.ok) return;
    const body = (await res.json()) as Record<string, { sha256?: string }>;
    for (const [file, entry] of Object.entries(body)) {
      if (entry?.sha256) checksums.set(file, entry.sha256.toLowerCase());
    }
  } catch { /* no manifest: the download still happens, unverified */ }
}

/** The digest of a file on disk, read in a stream so 2.5 GB is not held in memory. */
function sha256OfFile(path: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    createReadStream(path)
      .on("data", (chunk) => hash.update(chunk))
      .on("error", reject)
      .on("end", () => resolve(hash.digest("hex")));
  });
}

export async function refreshModelSizes(signal?: AbortSignal): Promise<void> {
  await Promise.all(MODELS.map(async (m) => {
    if (sizes.has(m.file) || existsSync(modelPath(m.file))) return;
    try {
      const res = await fetch(modelUrl(m), { method: "HEAD", redirect: "follow", signal });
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
  checksums.clear();
  manifestFetched = false;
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
    const res = await fetch(modelUrl(spec), {
      headers: from > 0 ? { Range: `bytes=${from}-` } : {},
      redirect: "follow",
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

    // Checked BEFORE the rename, so a file that fails never appears
    // under the name the launcher looks for.
    const expected = checksums.get(spec.file);
    if (expected) {
      const actual = await sha256OfFile(partial);
      if (actual !== expected) {
        unlinkSync(partial);
        throw new Error(`El fichero descargado no coincide con el original (${spec.file}).`);
      }
    }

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
  await loadManifest(signal);
  for (const spec of MODELS) {
    if (!existsSync(modelPath(spec.file))) await downloadModel(spec, signal);
  }
}
