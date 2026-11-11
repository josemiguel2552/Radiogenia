import { describe, it, expect, vi, afterEach } from "vitest";

describe("nivel del modelo local", () => {
  afterEach(() => { delete process.env.RADIOGENAI_NIVEL; vi.resetModules(); });
  it("por defecto, 9B y su ajuste", async () => {
    const { MODELS } = await import("@/lib/local-models");
    expect(MODELS.map((m) => m.file)).toEqual(["radiogenia-ajuste-2.gguf", "radiogenia-report-9b.gguf", "radiogenia-voice-q5.bin"]);
  });
  it("con gráfica grande, 27B y su ajuste, sin descargar el 9B", async () => {
    process.env.RADIOGENAI_NIVEL = "27b";
    vi.resetModules();
    const { MODELS } = await import("@/lib/local-models");
    expect(MODELS.map((m) => m.file)).toEqual(["radiogenia-ajuste-27b.gguf", "radiogenia-report-27b.gguf", "radiogenia-voice-q5.bin"]);
  });
});
