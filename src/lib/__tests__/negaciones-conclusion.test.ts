import { describe, it, expect } from "vitest";
import { negacionesNoDictadas, frasesRepetidas, limpiarPunto, montarConclusion, leerConclusion } from "../informe-ia-local";

describe("negativas en la conclusión", () => {
  const dictado = "Moderate atheromatous changes in the infrarenal aorta with chronic dissection flaps and focal aneurysmal dilatation measuring up to 33 x 37 mm.\nNo CT evidence of acute pulmonary embolism.\nDilated main pulmonary arteries measuring up to 35 mm.";

  it("quita la negativa que el radiólogo no dictó", () => {
    const p = "Moderate atheromatous changes in the infrarenal aorta with chronic dissection flaps and focal aneurysmal dilatation (33 x 37 mm). No CT evidence of active bleeding or hematoma.";
    expect(negacionesNoDictadas(p, dictado)).toEqual(["No CT evidence of active bleeding or hematoma."]);
    expect(limpiarPunto(p, dictado)).not.toMatch(/bleeding/);
    expect(limpiarPunto(p, dictado)).toMatch(/33 x 37 mm/);
  });

  it("mantiene la negativa dictada", () => {
    expect(negacionesNoDictadas("No CT evidence of acute pulmonary embolism.", dictado)).toEqual([]);
    expect(negacionesNoDictadas("No pulmonary embolism.", dictado)).toEqual([]);
  });

  it("en español, igual", () => {
    const d = "Defecto de repleción en arteria segmentaria del lóbulo inferior derecho compatible con tromboembolismo pulmonar agudo.\nSin signos de sobrecarga del ventrículo derecho.";
    expect(negacionesNoDictadas("TEP segmentario en el lóbulo inferior derecho, sin signos de sobrecarga del ventrículo derecho.", d)).toEqual([]);
    expect(negacionesNoDictadas("TEP segmentario en el lóbulo inferior derecho. Sin derrame pleural.", d)).toEqual(["Sin derrame pleural."]);
  });

  it("no confunde palabras que empiezan por no", () => {
    expect(negacionesNoDictadas("Nodule of 8 mm in the right upper lobe. Nondisplaced fracture.", "Nodule of 8 mm in the right upper lobe.\nNondisplaced fracture.")).toEqual([]);
  });

  it("corta el bucle de frases repetidas", () => {
    const f = "No associated contrast extravasation or active bleeding on this single phase CT scan.";
    const d = "Medium sized right retroperitoneal hematoma.\n" + f;
    const p = "Medium sized right retroperitoneal hematoma. " + Array(8).fill(f).join(" ") + " No associated contrast extravasation or active bleeding on this single";
    expect(frasesRepetidas(p)).toBe(true);
    expect(limpiarPunto(p, d)).toBe("Medium sized right retroperitoneal hematoma. " + f);
  });

  it("la conclusión montada ya no lleva la negativa inventada", () => {
    const d = "Engrosamiento parietal irregular del colon sigmoide de 25 mm.\nDiverticulosis sigmoidea.";
    const ia = leerConclusion("[1] Engrosamiento parietal irregular del colon sigmoide de 25 mm, sin signos de perforación.", 2);
    const c = montarConclusion(d, ia, "es")!;
    expect(c).toMatch(/colon sigmoide/);
    expect(c).not.toMatch(/perforaci/);
  });
});
