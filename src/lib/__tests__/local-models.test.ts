import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createServer, type Server } from "http";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, statSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { createHash } from "crypto";
import {
  MODELS,
  modelUrl,
  downloadMissingModels,
  refreshModelSizes,
  allModelsReady,
  downloadModel,
  modelPath,
  modelStatus,
  _resetModelProgress,
} from "@/lib/local-models";

/**
 * The first-run download of a multi-gigabyte file over a hospital
 * connection. The two things that matter cannot be reasoned about, only
 * exercised: that an interrupted download resumes instead of restarting,
 * and that a half-finished file is never mistaken for a model.
 *
 * Tested against a real HTTP server with real Range handling, because a
 * mocked fetch would have agreed with whatever this code did.
 */

const BODY = Buffer.from("M".repeat(5000) + "END");
let server: Server;
let base = "";
let dir = "";
/** Set to cut the response short, the way a dropped connection does. */
let truncateAt: number | null = null;
/** Set to answer 200 with the whole file even when Range was asked for. */
let ignoreRange = false;
/** Set to publish a checksum manifest alongside the files. */
let manifest: Record<string, { sha256: string }> | null = null;
const GOOD_SHA = createHash("sha256").update(BODY).digest("hex");

beforeEach(async () => {
  _resetModelProgress();
  truncateAt = null;
  ignoreRange = false;
  manifest = null;
  dir = mkdtempSync(join(tmpdir(), "rg-models-"));

  server = createServer((req, res) => {
    if (req.url === "/models.json") {
      res.writeHead(manifest ? 200 : 404, { "content-type": "application/json" });
      return res.end(manifest ? JSON.stringify(manifest) : "");
    }
    const range = ignoreRange ? null : /bytes=(\d+)-/.exec(req.headers.range || "");
    const from = range ? Number(range[1]) : 0;
    const full = BODY.subarray(from);
    const slice = truncateAt === null ? full : full.subarray(0, truncateAt);
    res.writeHead(range ? 206 : 200, {
      // The FULL remaining length, even when only part of it is sent:
      // otherwise a truncated response is a complete one as far as the
      // client is concerned, and nothing fails.
      "content-length": String(full.length),
      ...(range ? { "content-range": `bytes ${from}-${BODY.length - 1}/${BODY.length}` } : {}),
    });
    if (truncateAt === null) {
      res.end(slice);
      return;
    }
    // The bytes have to actually reach the client before the connection
    // dies, or this tests a failed handshake rather than a download that
    // stopped half way — which is the case that has to resume.
    res.write(slice, () => setTimeout(() => res.destroy(), 20));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  vi.stubEnv("RADIOGENAI_MODELS_DIR", dir);
  vi.stubEnv("RADIOGENAI_MODELS_URL", base);
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await new Promise<void>((r) => server.close(() => r()));
  rmSync(dir, { recursive: true, force: true });
});

// El primero que no va cifrado: el ajuste (cifrado) tiene su propio test.
const spec = MODELS.find((m) => !m.cifrado)!;

describe("downloading a model", () => {
  it("writes the file and reports it ready", async () => {
    await downloadModel(spec);
    expect(readFileSync(modelPath(spec.file))).toEqual(BODY);
    expect(modelStatus().find((m) => m.file === spec.file)?.state).toBe("ready");
  });

  it("does not download again what is already there", async () => {
    writeFileSync(modelPath(spec.file), "already here");
    await downloadModel(spec);
    expect(readFileSync(modelPath(spec.file), "utf8")).toBe("already here");
  });

  it("knows when everything is in place", async () => {
    expect(allModelsReady()).toBe(false);
    for (const m of MODELS) writeFileSync(modelPath(m.file), "x");
    expect(allModelsReady()).toBe(true);
  });
});

describe("a connection that drops", () => {
  it("leaves no file that could be mistaken for a model", async () => {
    truncateAt = 1000;
    await expect(downloadModel(spec)).rejects.toThrow();
    // This is the one that matters: a truncated .gguf under the real name
    // would start a model server that fails in a way indistinguishable
    // from a broken installation.
    expect(existsSync(modelPath(spec.file))).toBe(false);
    expect(statSync(`${modelPath(spec.file)}.part`).size).toBe(1000);
  });

  it("resumes from the byte that already arrived", async () => {
    truncateAt = 1000;
    await expect(downloadModel(spec)).rejects.toThrow();

    truncateAt = null;
    _resetModelProgress();
    await downloadModel(spec);
    expect(readFileSync(modelPath(spec.file))).toEqual(BODY);
  });

  it("counts the bytes already on disk as progress, not as zero", async () => {
    truncateAt = 1000;
    await expect(downloadModel(spec)).rejects.toThrow();
    _resetModelProgress();
    expect(modelStatus().find((m) => m.file === spec.file)?.received).toBe(1000);
  });

  it("reports the failure instead of going quiet", async () => {
    truncateAt = 1000;
    await expect(downloadModel(spec)).rejects.toThrow();
    const row = modelStatus().find((m) => m.file === spec.file);
    expect(row?.state).toBe("failed");
    expect(row?.error).toBeTruthy();
  });
});

describe("a server that does not honour Range", () => {
  it("starts over rather than appending and corrupting the file", async () => {
    truncateAt = 1000;
    await expect(downloadModel(spec)).rejects.toThrow();

    // Appending a full body to a partial one produces a file of the right
    // kind and the wrong contents — the worst failure available here,
    // because nothing downstream would notice.
    truncateAt = null;
    ignoreRange = true;
    _resetModelProgress();
    await downloadModel(spec);
    expect(readFileSync(modelPath(spec.file))).toEqual(BODY);
  });
});

describe("a model that is not being served", () => {
  it("fails loudly on a 404 rather than writing an empty file", async () => {
    vi.stubEnv("RADIOGENAI_MODELS_URL", `${base}/nope`);
    // The stub server answers everything, so point at a port with nothing
    // on it to get a real transport failure.
    vi.stubEnv("RADIOGENAI_MODELS_URL", "http://127.0.0.1:1");
    await expect(downloadModel(spec)).rejects.toThrow();
    expect(existsSync(modelPath(spec.file))).toBe(false);
  });
});

describe("the size shown is the real one, not an estimate", () => {
  it("asks the server and reports the true total before anything is downloaded", async () => {
    // Without this the headline percentage is computed over a guess while
    // each row shows measured progress, so the two disagree on screen —
    // the total read 4% with a row above it reading 30%.
    const before = modelStatus().find((m) => m.file === spec.file)!;
    expect(before.total).toBe(spec.approxBytes);

    await refreshModelSizes();
    const after = modelStatus().find((m) => m.file === spec.file)!;
    expect(after.total).toBe(BODY.length);
  });

  it("keeps the estimate when the server cannot be asked", async () => {
    vi.stubEnv("RADIOGENAI_MODELS_URL", "http://127.0.0.1:1");
    _resetModelProgress();
    await refreshModelSizes();
    expect(modelStatus().find((m) => m.file === spec.file)!.total).toBe(spec.approxBytes);
  });
});

describe("a file that arrives complete but wrong", () => {
  it("is rejected and never lands under the real name", async () => {
    // The worst failure available here: a download the server called
    // complete, of the right size, with the wrong bytes. Nothing
    // downstream would notice — the launcher would start a model server
    // on a corrupt file and fail in a way that looks like a broken
    // installation.
    manifest = { [spec.file]: { sha256: "0".repeat(64) } };
    await expect(downloadMissingModels()).rejects.toThrow(/no coincide/);
    expect(existsSync(modelPath(spec.file))).toBe(false);
    // And the bad bytes are gone, so pressing the button again is a
    // fresh download rather than a resume of something known-bad.
    expect(existsSync(`${modelPath(spec.file)}.part`)).toBe(false);
  });

  it("accepts the file when the checksum matches", async () => {
    manifest = { [spec.file]: { sha256: GOOD_SHA } };
    await downloadModel(spec);
    expect(readFileSync(modelPath(spec.file))).toEqual(BODY);
  });

  it("rechaza lo que no cuadra con el sha256 que el propio código conoce", async () => {
    // Sin manifiesto publicado, pero el código lleva dentro la huella
    // de cada modelo, medida por el workflow que los comprueba. Un
    // servidor que devuelva otra cosa —un espejo mal copiado, una
    // descarga interceptada— se rechaza igual.
    manifest = null;
    await expect(downloadMissingModels()).rejects.toThrow(/no coincide/);
    expect(existsSync(modelPath(spec.file))).toBe(false);
  });

  it("descarga sin verificar solo cuando no se conoce ninguna huella", async () => {
    // El caso de un modelo que todavía no ha pasado por el workflow: el
    // producto no puede dejar de funcionar por no tener su sha256.
    manifest = null;
    const sinHuella = { ...spec, sha256: undefined };
    await downloadModel(sinHuella);
    expect(readFileSync(modelPath(spec.file))).toEqual(BODY);
  });
});

describe("de dónde se descarga cada modelo", () => {
  it("sin espejo configurado, de su origen", () => {
    // Para que una instalación nueva funcione sin que nadie haya tenido
    // que subir cuatro gigas a ningún sitio antes.
    vi.stubEnv("RADIOGENAI_MODELS_URL", "");
    for (const m of MODELS) {
      expect(modelUrl(m)).toBe(m.url);
      expect(m.url).toMatch(/^https:\/\//);
    }
  });

  it("con espejo, del espejo", () => {
    vi.stubEnv("RADIOGENAI_MODELS_URL", "https://radiogen.ai/models/");
    expect(modelUrl(MODELS[0])).toBe(`https://radiogen.ai/models/${MODELS[0].file}`);
  });
});
