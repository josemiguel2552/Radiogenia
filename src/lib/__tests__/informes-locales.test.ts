import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { _resetLocalStore, borrarInformesLocales, contarInformesLocales, createLocalClient } from "@/lib/supabase/local-store";

const TEXTO = "Nódulo inventado de 9 mm";
let store = "";

describe("informes guardados en la versión instalada", () => {
  beforeEach(() => {
    store = join(mkdtempSync(join(tmpdir(), "rg-inf-")), "radiogenia.json");
    vi.stubEnv("RADIOGENAI_LOCAL", "1");
    vi.stubEnv("RADIOGENAI_LOCAL_STORE", store);
    vi.stubEnv("ENCRYPTION_KEY", "0".repeat(64));
    _resetLocalStore();
  });
  afterEach(() => { vi.unstubAllEnvs(); vi.resetModules(); _resetLocalStore(); });

  it("borra todo texto clínico y conserva plantillas y frases", async () => {
    const db = createLocalClient();
    await db.from("reports").insert({ raw_dictation: TEXTO, findings_text: TEXTO });
    await db.from("report_metrics").insert({ final_findings_text: TEXTO });
    await db.from("audit_logs").insert({ metadata: { raw_dictation: TEXTO } });
    await db.from("style_samples").insert({ findings_text: TEXTO });
    await db.from("style_patterns").insert({ phrase: TEXTO });
    await db.from("user_templates").insert({ name: "Mi plantilla" });
    await db.from("normality_phrases").insert({ phrase: "Normal." });
    writeFileSync(`${store}.broken-1`, TEXTO);
    expect(contarInformesLocales()).toBe(1);
    expect(borrarInformesLocales()).toBe(1);
    const disco = readFileSync(store, "utf8");
    expect(disco).not.toContain(TEXTO);
    expect(disco).toContain("Mi plantilla");
    expect(disco).toContain("Normal.");
    expect(existsSync(`${store}.broken-1`)).toBe(false);
  });

  it("otra carga del módulo no devuelve al disco lo borrado", async () => {
    await createLocalClient().from("reports").insert({ raw_dictation: TEXTO });
    vi.resetModules();
    const otra = await import("@/lib/supabase/local-store");
    expect(otra.contarInformesLocales()).toBe(1);
    borrarInformesLocales();
    await otra.createLocalClient().from("user_templates").insert({ name: "x" });
    expect(readFileSync(store, "utf8")).not.toContain(TEXTO);
  });

  it("la ruta no existe fuera de la versión instalada", async () => {
    vi.stubEnv("RADIOGENAI_LOCAL", "");
    const { GET, DELETE } = await import("@/app/api/local/informes/route");
    expect((await GET()).status).toBe(404);
    expect((await DELETE()).status).toBe(404);
  });
});

describe("textos propios de la versión instalada", () => {
  it.each([["", "Seleccione una plantilla"], ["1", "Elige una plantilla"]])("escritorio=%s → %s", async (v, esperado) => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_RADIOGENAI_DESKTOP", v);
    const { translate } = await import("@/lib/i18n");
    await import("@/lib/i18n-local");
    await import("@/lib/i18n-dashboard");
    expect(translate("es", "dash.select_template")).toBe(esperado);
    vi.unstubAllEnvs();
  });
});
