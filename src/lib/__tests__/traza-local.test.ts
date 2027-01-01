import { describe, expect, it } from "vitest";
import { trazaLocal } from "../traza-local";

const INFORME = "Hígado: Lesión hipodensa de 22 mm en segmento VI.\nBazo: Tamaño y morfología normales.\nRiñones: Quiste renal izquierdo de 15 mm. Sin hidronefrosis.";

describe("trazabilidad local", () => {
  it("une cada frase dictada con su sección", () => {
    const t = trazaLocal("Lesión hipodensa de 22 mm en segmento VI. Quiste renal izquierdo de 15 mm.", INFORME);
    expect(t.mappings.map((m) => m.section)).toEqual(["Hígado", "Riñones"]);
    expect(t.unmatched).toEqual([]);
    expect(t.hallucinations).toEqual([]);
  });
  it("señala lo dictado que falta", () => {
    const t = trazaLocal("Lesión hipodensa de 22 mm en segmento VI. Quiste renal izquierdo de 15 mm. Derrame pleural derecho.", INFORME);
    expect(t.unmatched.map((u) => u.dictation_fragment)).toEqual(["Derrame pleural derecho."]);
  });
  it("una medida cambiada no cuenta como encontrada, y la nueva se marca", () => {
    const t = trazaLocal("Lesión hipodensa de 20 mm en segmento VI. Quiste renal izquierdo de 15 mm.", INFORME);
    expect(t.unmatched).toHaveLength(1);
    expect(t.hallucinations.map((h) => h.section)).toEqual(["Hígado"]);
  });
  it("la normalidad de la plantilla no es un añadido; un hallazgo sí", () => {
    const t = trazaLocal("Quiste renal izquierdo de 15 mm.", INFORME.replace("Tamaño y morfología normales", "Nódulo esplénico sospechoso"));
    expect(t.hallucinations.map((h) => h.section)).toEqual(["Hígado", "Bazo"]);
  });
});
