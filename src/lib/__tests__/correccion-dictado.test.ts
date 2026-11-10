import { describe, it, expect } from "vitest";
import { corregirDictado } from "../correccion-dictado";

describe("corregirDictado", () => {
  it("corrige errores típicos sin tocar el contenido clínico", () => {
    expect(corregirDictado("nodulo hipo denso en el lobulo derecho de 12 milímetros punto y aparte no hay neumo torax"))
      .toBe("Nódulo hipodenso en el lóbulo derecho de 12 mm.\nNo hay neumotórax.");
    expect(corregirDictado("Quiste de 3 por 2 centímetros")).toBe("Quiste de 3 x 2 cm.");
  });
  it("inglés", () => {
    expect(corregirDictado("hypo dense lesion of 5 millimeters new line no pneumo thorax", "en"))
      .toBe("Hypodense lesion of 5 mm.\nNo pneumothorax.");
  });
  it("deja igual un texto correcto", () => {
    const t = "Hígado de tamaño normal.\nSin adenopatías.";
    expect(corregirDictado(t)).toBe(t);
  });
});

describe("correccionFiel", () => {
  it("acepta arreglar palabras mal oídas y rechaza cambios clínicos", async () => {
    const { correccionFiel } = await import("../correccion-dictado");
    const a = "Imagen nodura en el lóbulo superior derecho de 8 mm. No hay derrame floral.";
    expect(correccionFiel(a, "Imagen nodular en el lóbulo superior derecho de 8 mm. No hay derrame pleural.")).toBe(true);
    expect(correccionFiel(a, "Imagen nodular en el lóbulo superior derecho de 9 mm. No hay derrame pleural.")).toBe(false);
    expect(correccionFiel(a, "Imagen nodular en el lóbulo superior derecho de 8 mm. Hay derrame pleural.")).toBe(false);
    expect(correccionFiel(a, "Imagen nodular sospechosa de malignidad en el lóbulo superior derecho de 8 mm. No hay derrame pleural.")).toBe(false);
  });
});
