import { NextResponse } from "next/server";
import { allModelsReady, downloadMissingModels, modelStatus, refreshModelSizes } from "@/lib/local-models";
import { claveAjusteDeLicencia } from "@/lib/local-license";
import { isLocalMode } from "@/lib/local-mode";

/**
 * The first-run model download, driven by the setup screen.
 *
 * GET reports progress; POST starts the download and returns immediately.
 * It does NOT await it: a 5 GB download would hold the request open for
 * half an hour, and every proxy, browser and runtime in the path would
 * time it out long before it finished. The screen polls GET instead.
 */

export const dynamic = "force-dynamic";

let running: Promise<void> | null = null;

export async function GET() {
  if (!isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });
  // Cached after the first answer, so this costs one HEAD per model for
  // the whole session and the figures on screen are real, not estimates.
  await refreshModelSizes();
  return NextResponse.json({
    models: modelStatus(Boolean(claveAjusteDeLicencia())),
    ready: allModelsReady(),
    downloading: running !== null,
  });
}

export async function POST() {
  if (!isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });

  // One download at a time. Two in parallel would halve each other's
  // bandwidth and interleave writes into the same partial files.
  if (!running) {
    running = downloadMissingModels(undefined, claveAjusteDeLicencia())
      .catch(() => { /* the failure is in modelStatus(), which the screen reads */ })
      .finally(() => { running = null; });
  }
  return NextResponse.json({ started: true, models: modelStatus(Boolean(claveAjusteDeLicencia())) }, { status: 202 });
}
