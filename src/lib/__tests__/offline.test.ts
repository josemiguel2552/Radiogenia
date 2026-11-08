import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { createServer, type Server } from "http";
import { isAllowedLocalTarget, installLocalNetworkGuard } from "@/lib/local-network-guard";

/**
 * The promise the downloadable version makes: once installed, it talks to
 * nobody. These tests are that promise, because auditing the code for
 * outbound calls does not scale — the report flow touches dozens of
 * modules and several SDKs make requests without saying so.
 */

const ROOT = join(__dirname, "../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");

describe("what counts as this machine", () => {
  beforeEach(() => vi.stubEnv("RADIOGENAI_MODELS_URL", "https://models.example.com/x"));
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    "http://localhost:3000/api/reports",
    "http://127.0.0.1:8178/v1/audio/transcriptions",
    "http://127.0.0.2:11434/v1/chat/completions",   // the whole loopback range
    "http://[::1]:3000/",
    "/api/reports",                                  // relative never leaves
  ])("allows %s", (url) => {
    expect(isAllowedLocalTarget(url)).toBe(true);
  });

  it.each([
    "https://api.openai.com/v1/chat/completions",
    "https://xyz.supabase.co/rest/v1/profiles",
    "https://api.stripe.com/v1/subscriptions",
    "https://api.resend.com/emails",
    "https://www.googletagmanager.com/gtag/js",
    "https://fonts.googleapis.com/css2?family=Roboto",
  ])("blocks %s", (url) => {
    expect(isAllowedLocalTarget(url)).toBe(false);
  });

  it("deja pasar el origen de los modelos cuando no hay espejo", async () => {
    // El guardián lee la misma lista que la descarga. Si no, el día que
    // cambie un modelo el síntoma sería una descarga bloqueada por el
    // propio guardián, que es de los fallos más difíciles de leer.
    vi.stubEnv("RADIOGENAI_MODELS_URL", "");
    const { MODELS } = await import("@/lib/local-models");
    for (const m of MODELS) expect(isAllowedLocalTarget(m.url)).toBe(true);
    expect(isAllowedLocalTarget("https://example.invalid/x")).toBe(false);
  });

  it("allows the model host, and only for the download", () => {
    expect(isAllowedLocalTarget("https://models.example.com/radiogenia-report.gguf")).toBe(true);
    // The same allowance must not quietly cover anything else that happens
    // to be reachable: it is one host, named by the variable that
    // configures the download.
    expect(isAllowedLocalTarget("https://other.example.com/x")).toBe(false);
    expect(isAllowedLocalTarget("https://models.example.com/x", false)).toBe(false);
  });
});

describe("the guard actually stops a request", () => {
  let server: Server;
  let port = 0;

  beforeEach(async () => {
    server = createServer((_req, res) => res.end("ok"));
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
    installLocalNetworkGuard();
  });
  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
  });

  it("lets a call to this machine through", async () => {
    const res = await fetch(`http://127.0.0.1:${port}/anything`);
    expect(await res.text()).toBe("ok");
  });

  it("refuses a call to the internet, with a message that says why", async () => {
    // Not a timeout and not a DNS failure: an immediate, explicit refusal,
    // so a call added later fails in development instead of phoning home
    // from a radiologist's computer.
    await expect(fetch("https://api.openai.com/v1/models")).rejects.toThrow(/bloqueado|api\.openai\.com/);
  });

  it("refuses a Request object as well as a string", async () => {
    await expect(fetch(new Request("https://api.stripe.com/v1/x"))).rejects.toThrow(/bloqueado/);
  });
});

describe("the page itself asks for nothing outside", () => {
  it("loads no webfont over the network", () => {
    // A remote @import meant the fonts never arrived at all — Tailwind v4
    // drops it — so every report rendered in a fallback typeface, on the
    // one screen where the typeface is the point. They are self-hosted now.
    expect(read("src/app/globals.css")).not.toContain("fonts.googleapis.com");
    // Ni al compilar. next/font/google descarga en el build, y un build
    // que llama a Google es un build que puede fallar por la red: tumbó
    // el instalador de macOS. Los ficheros están en el repositorio.
    expect(read("src/app/fonts.css")).not.toContain("https://");
    expect(read("src/app/fonts.css")).toContain("url('/fonts/");
  });

  it("creates no Supabase client in the report panel", () => {
    // It threw in the downloadable build, which has no project, and took
    // the whole panel into its error boundary.
    expect(read("src/components/dashboard/dashboard-content.tsx"))
      .not.toContain("@/lib/supabase/client");
  });

  it("keeps the cloud-only panels out of the downloadable build", () => {
    // Phone-as-dictaphone pairs two devices through a hosted realtime
    // service; the account panel is subscription, card and invoices.
    // Neither can work here, and both would reach out trying.
    for (const f of [
      "src/components/dashboard/dashboard-content.tsx",
      "src/components/sidebar/account-tab.tsx",
    ]) {
      expect(`${f}: ${read(f).includes("isDesktopBuild()")}`).toBe(`${f}: true`);
    }
  });

  it("installs the guard from the server's startup hook", () => {
    // In a route it would cover that route. Here it covers every request
    // path, including ones added by someone who never read the guard.
    expect(read("src/instrumentation.ts")).toContain("installLocalNetworkGuard");
  });
});
