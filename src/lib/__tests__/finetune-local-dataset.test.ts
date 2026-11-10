import { describe, it, expect } from "vitest";
import { ejemploConclusion, frasesUtiles, limpiarDictado, puntosLimpios } from "../finetune-local-dataset";

describe("ejemplos de entrenamiento para el modelo local", () => {
  it("quita encabezados, medidas sueltas y restos de instrucciones del dictado", () => {
    const f = frasesUtiles("MEDIASTINO:\nDimensiones: 15 x 14 x 12\nEres un asistente experto.\nAdenopatías mediastínicas de 15 mm.").map((h) => h.texto);
    expect(f).toEqual(["Adenopatías mediastínicas de 15 mm."]);
  });
  it("quita la cabecera del estudio y el rótulo de hallazgos", () => {
    expect(limpiarDictado("Informe de TC de tórax sin contraste\n\nHallazgos:Nódulo de 8 mm.")).toBe("Nódulo de 8 mm.");
  });
  it("quita recomendaciones y escalas de la conclusión", () => {
    expect(puntosLimpios("1. Nódulo pulmonar de 10 mm. Se recomienda TC en 3 meses según Fleischner.\n   - Seguimiento.\n2. Quiste renal.")).toEqual(["Nódulo pulmonar de 10 mm.", "Quiste renal."]);
  });
  it("produce la tarea con el mismo formato que pide la app", () => {
    const e = ejemploConclusion({
      dictado: "Hallazgos: Adenopatías hiliares bilaterales.\nAdenopatías axilares izquierdas.\nPequeño quiste renal.",
      informe: "Mediastino: …\n\nCONCLUSIÓN:\n1. Adenopatías hiliares bilaterales y axilares izquierdas.\n   - Se recomienda correlación clínica.",
    })!;
    expect(e.messages[1].content).toMatch(/HALLAZGOS:\n1\. Adenopatías hiliares/);
    expect(e.messages[2].content).toBe("[1,2] Adenopatías hiliares bilaterales y axilares izquierdas.");
  });
});

describe("casos ya estructurados por sección", () => {
  it("separa frases por sección, sin fechas ni recomendaciones", async () => {
    const { frasesPorSeccion } = await import("../finetune-local-dataset");
    const f = frasesPorSeccion("Findings:\nLiver: 12 mm hepatic lesion (13/09/2024). Follow-up recommended.\nSpleen: Normal size.");
    expect(f).toEqual([
      { texto: "12 mm hepatic lesion.", seccion: "Liver" },
      { texto: "Normal size.", seccion: "Spleen" },
    ]);
  });
  it("enseña a agrupar y omitir con el formato de la app", async () => {
    const { ejemplosEstructurado } = await import("../finetune-local-dataset");
    const e = ejemplosEstructurado(
      "Findings:\nPleura: Large right pleural effusion.\nLung parenchyma: Complete collapse of the right lower lobe.\nHeart: Mild coronary artery calcification.\nBones: Normal.",
      "1. Large right pleural effusion with complete collapse of the right lower lobe.",
    );
    expect(e.conclusion!.messages[2].content).toBe("[1,2] Large right pleural effusion with complete collapse of the right lower lobe.");
    expect(e.colocacion!.messages[2].content.split("\n")).toHaveLength(4);
  });
});
