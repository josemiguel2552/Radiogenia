import { describe, it, expect } from "vitest";
import { appendFileSync, readFileSync } from "fs";
import { ordenCanonico } from "../informe-ia-local";
import { gravedad } from "../informe-local";
import { mensajesVariante, VARIANTES, type Mensaje } from "../revision-local";

const F = ["Quiste renal simple izquierdo de 12 mm.", "Derrame pleural derecho de 20 mm.", "Defecto de repleción en la arteria lobar inferior derecha."];

describe("variantes", () => {
  const canon = (fs: string[]) => ordenCanonico(fs).map((i) => fs[i]);
  it("la filtrada no enseña lo incidental y conserva la numeración", () => {
    const user = (v: (typeof VARIANTES)[number]) => mensajesVariante(canon(F), v)[1].content;
    expect(user("estricta")).toMatch(/3\. Quiste/);
    expect(user("filtrada")).not.toMatch(/Quiste/);
    expect(user("filtrada")).toMatch(/1\. Defecto[^\n]*\n2\. Derrame/);
  });
  it("si todo es incidental, lo enseña", () => {
    expect(mensajesVariante([F[0]], "filtrada")[1].content).toMatch(/Quiste/);
  });
});

describe("etiquetas de gravedad", () => {
  it.each([
    ["Acute occlusion of the superior mesenteric artery.", 0],
    ["Thrombus in the left atrial appendage.", 0],
    ["Portal vein thrombosis.", 0],
    ["Contained rupture of the aortic aneurysm.", 0],
    ["Subdural hematoma of 8 mm.", 0],
    ["Hematoma subdural agudo.", 0],
    ["No se descarta malignidad.", 0],
    ["No significant change in the pancreatic mass.", 0],
    ["Masa pancreática sin cambios.", 0],
    ["Fractura aguda de L1 y fractura antigua de D12.", 0],
    ["Stable subcentimetre mediastinal lymphadenopathy.", 1],
    ["Minimal consolidative change in the lingula.", 1],
    ["Honeycombing in both lower lobes.", 1],
    ["Mínimo derrame pleural izquierdo.", 2],
    ["Residual ground-glass opacities.", 1],
    ["Hernia discal L4-L5.", 1],
    ["Dilated bile duct without obstructing lesion.", 1],
    ["Healed fractures of the left ribs.", 2],
    ["Fracturas costales antiguas consolidadas.", 2],
    ["Hiatal hernia.", 2],
    ["Hernia de hiato.", 2],
    ["Diverticulosis de sigma.", 2],
    ["Quiste renal simple de 30 mm.", 2],
  ])("%s → %i", (f, g) => expect(gravedad(f)).toBe(g));
});

/* ── Generación con el modelo: solo en el flujo comparar-revision.yml ──── */
const URL_MODELO = process.env.REVISION_URL, DATOS = process.env.REVISION_DATOS, SALIDA = process.env.REVISION_SALIDA;
const REALES = Number(process.env.REVISION_REALES || 0);
const [PARTE, PARTES] = (process.env.REVISION_PARTE || "0/1").split("/").map(Number);

async function preguntar(messages: Mensaje[]) {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${URL_MODELO}/v1/chat/completions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(280_000),
        body: JSON.stringify({ messages, temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false } }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      return { texto: String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), segundos: (Date.now() - t0) / 1000, tokens: Number(d.usage?.completion_tokens || 0) };
    } catch (e) { if (i >= 2) throw e; }
  }
}

describe.skipIf(!URL_MODELO || !DATOS || !SALIDA)("variantes de la conclusión", () => {
  it("genera las tres por caso", async () => {
    const casos = readFileSync(DATOS!, "utf8").split("\n").filter(Boolean)
      .map((l, linea) => ({ linea, user: (JSON.parse(l) as { messages: Mensaje[] }).messages[1].content }))
      .filter((c) => c.linea < REALES && c.user.includes("CONCLUSIÓN:")).filter((_, i) => i % PARTES === PARTE);
    for (const c of casos) {
      const dictadas = [...c.user.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((m) => m[1]);
      const frases = ordenCanonico(dictadas).map((i) => dictadas[i]);
      for (const variante of VARIANTES) {
        const { texto, ...coste } = await preguntar(mensajesVariante(frases, variante));
        appendFileSync(SALIDA!, JSON.stringify({ variante, linea: c.linea, respuesta: texto, ...coste }) + "\n");
      }
    }
    expect(casos.length).toBeGreaterThan(0);
  }, 0);
});
