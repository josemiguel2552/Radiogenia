import { describe, it, expect } from "vitest";
import { appendFileSync, readFileSync } from "fs";
import { leerConclusion, montarConclusion, ordenCanonico } from "../informe-ia-local";
import { gravedad, hallazgosConclusion } from "../informe-local";
import { mensajesVariante, VARIANTES, type Mensaje } from "../revision-local";

const F = ["Quiste renal simple izquierdo de 12 mm.", "Derrame pleural derecho de 20 mm.", "Defecto de repleción en la arteria lobar inferior derecha."];

it("las variantes solo añaden instrucciones al prompt de siempre", () => {
  const [base, estricta, breve] = VARIANTES.map((v) => mensajesVariante(F, v));
  expect(estricta[0].content.startsWith(base[0].content)).toBe(true);
  expect(breve[0].content.startsWith(estricta[0].content)).toBe(true);
  expect(breve[1]).toEqual(base[1]);
});

describe("cada hallazgo se entiende solo", () => {
  const textos = (d: string) => hallazgosConclusion(d).map((h) => h.texto);
  it("lo que continúa la frase anterior va con ella", () => {
    expect(textos("Scattered pulmonary nodules up to 5 mm.\nMultiple hypodense hepatic lesions, the largest 42 mm. Additional smaller lesions measure between 8 and 20 mm.")).toEqual([
      "Scattered pulmonary nodules up to 5 mm.",
      "Multiple hypodense hepatic lesions, the largest 42 mm; additional smaller lesions measure between 8 and 20 mm.",
    ]);
    expect(textos("Bazo con infartos. Una de ellas presenta realce periférico.")).toHaveLength(1);
  });
  it("lo que nombra su órgano sigue aparte, y no se une a una frase normal", () => {
    expect(textos("Hepatic lesion of 42 mm. Additional renal lesion of 12 mm.")).toHaveLength(2);
    expect(textos("Hepatic lesion of 42 mm. No ascites. Additional smaller lesions up to 9 mm.")).toHaveLength(2);
  });
  it("el título con lado se conserva; los títulos no son hallazgos", () => {
    expect(textos("**Chest:**\nNodule in the right lung of 6 mm.\n**Left lower limb:**\nThe posterior tibial artery is occluded.")).toEqual([
      "Nodule in the right lung of 6 mm.", "Left lower limb: the posterior tibial artery is occluded.",
    ]);
  });
  it("la altura vertebral sin nivel va con la frase que lo dice", () => {
    expect(textos("Lesions involving T7 and T11. Mild pathological loss of vertebral body height, without significant retropulsion.")).toHaveLength(1);
    expect(textos("The superior mesenteric artery remains patent and is not encased.")).toEqual([]);
  });
  it("«There is no…» es normalidad", () => {
    expect(textos("There is no bowel obstruction. The iliac arteries remain patent. Aortic aneurysm of 78 mm.")).toEqual(["Aortic aneurysm of 78 mm."]);
  });
});

describe("la redacción de la IA se corrige, no se tira", () => {
  const d = "Distal oesophageal thickening of 22 mm over 70 mm.\nMultiple hepatic lesions, the largest measuring 26 mm.\nA 9 mm irregular subpleural nodule in the right upper lobe.";
  const monta = (ia: string) => montarConclusion(d, leerConclusion(ia, 3), "en")!;
  it("admite que falte una medida secundaria", () => {
    expect(monta("[1,2] Distal oesophageal thickening over 70 mm with multiple hepatic lesions up to 26 mm.")).toBe("1. Distal oesophageal thickening over 70 mm with multiple hepatic lesions up to 26 mm.");
  });
  it("añade el hallazgo que dice cubrir y no nombra", () => {
    expect(monta("[1,2,3] Distal oesophageal thickening over 70 mm with multiple hepatic lesions up to 26 mm.")).toMatch(/up to 26 mm; a 9 mm irregular subpleural nodule/);
  });
  it("quita solo lo inventado", () => {
    expect(monta("[1] Distal oesophageal thickening of 22 mm over 70 mm, suspicious for carcinoma.")).toBe("1. Distal oesophageal thickening of 22 mm over 70 mm.");
  });
  it("no acepta un lado cambiado ni una medida nueva", () => {
    expect(monta("[3] A 9 mm irregular subpleural nodule in the left upper lobe.")).toMatch(/right upper lobe/);
    expect(monta("[3] A 12 mm irregular subpleural nodule in the right upper lobe.")).toMatch(/9 mm/);
  });
  it("no acepta un nivel vertebral ni un segmento que no se dictó ahí", () => {
    const v = "Mild loss of vertebral body height.\nFracture of T9 with retropulsion.\nLesion in hepatic segment VI of 20 mm.";
    const m = (ia: string) => montarConclusion(v, leerConclusion(ia, 3), "en")!;
    expect(m("[1] Mild loss of vertebral body height at T9.")).not.toMatch(/height at T9/);
    expect(m("[3] Lesion in hepatic segment IV of 20 mm.")).toMatch(/segment VI /);
    expect(m("[2] Fracture of T9 with retropulsion.")).toMatch(/Fracture of T9 with retropulsion/);
  });
  it("lo grave olvidado no desplaza a lo grave que la IA puso primero", () => {
    const g = "Ruptured aortic aneurysm of 78 mm.\nAcute rib fracture.";
    expect(montarConclusion(g, leerConclusion("[1] Ruptured aortic aneurysm of 78 mm.", 2), "en")).toBe("1. Ruptured aortic aneurysm of 78 mm.\n2. Acute rib fracture.");
  });
});

describe("etiquetas de gravedad", () => {
  it.each([
    ["Severe bilateral hydroureteronephrosis.", 0],
    ["Posterior cortical retropulsion measuring approximately 6 mm.", 0],
    ["Bilateral pulmonary contusions.", 0],
    ["Mild compression of L4 without significant retropulsion.", 1],
    ["The mass encases the superior mesenteric artery.", 0],
    ["Non-displaced fractures of the left ribs.", 0],
    ["Non-obstructing calculus in the left kidney.", 1],
    ["Background chronic small vessel ischaemic changes.", 1],
    ["Aneurysm with extensive mural thrombus.", 1],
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
      for (const variante of VARIANTES.filter((v) => !process.env.REVISION_VARIANTES || process.env.REVISION_VARIANTES.split(",").includes(v))) {
        const { texto, ...coste } = await preguntar(mensajesVariante(frases, variante));
        appendFileSync(SALIDA!, JSON.stringify({ variante, linea: c.linea, respuesta: texto, ...coste }) + "\n");
      }
    }
    expect(casos.length).toBeGreaterThan(0);
  }, 0);
});
