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

describe("corregir errores, palabra por palabra", () => {
  const T = "Imagen nodura en el lóbulo superior derecho de 8 mm. No hay derrame floral. Enfisima centrolobulillar.";
  it("aplica lo bueno aunque haya algo malo", async () => {
    const { aplicarCorreccion } = await import("../correccion-dictado");
    const r = aplicarCorreccion(T, "Imagen nodular sospechosa en el lóbulo superior izquierdo de 9 mm. No hay derrame pleural. Enfisema centrolobulillar.");
    expect(r.texto).toBe("Imagen nodular en el lóbulo superior derecho de 8 mm. No hay derrame pleural. Enfisema centrolobulillar.");
    expect(r.descartados.map((c) => c.mal)).toEqual(expect.arrayContaining(["derecho", "8"]));
  });
  it("no quita ni añade frases, ni negaciones", async () => {
    const { aplicarCorreccion } = await import("../correccion-dictado");
    expect(aplicarCorreccion(T, "Hay derrame pleural.").texto).toContain("No hay derrame pleural");
    expect(aplicarCorreccion(T, `${T} Se recomienda control.`).texto).toBe(T);
    expect(aplicarCorreccion("Quiste renal de 2,5 cm.\nBazo normal.", "Quiste renal de 2,5 cm. Bazo normal.").texto).toBe("Quiste renal de 2,5 cm.\nBazo normal.");
  });
  it("une palabras partidas y pone la puntuación que falta", async () => {
    const { aplicarCorreccion } = await import("../correccion-dictado");
    // La mayúscula la pone después corregirDictado, como en la app.
    expect(corregirDictado(aplicarCorreccion("Menisco ínter no roto bazo normal", "Menisco interno roto. Bazo normal").texto)).toBe("Menisco interno roto. Bazo normal.");
  });
  it.each([
    ["hipodenso", "hiperdenso"], ["sin derrame", "con derrame"], ["imagen", "metástasis"], ["nódulo", "nódulo sospechoso de malignidad"],
    ["L4", "L5"], ["intrahepática", "extrahepática"], ["lesión", "neoplasia"], ["nódulo", "quiste"], ["diverticulosis", "diverticulitis"], ["superior", "inferior"],
  ])("no acepta %s → %s", async (mal, bien) => {
    const { cambioSeguro } = await import("../correccion-dictado");
    expect(cambioSeguro({ mal, bien }, "Texto.")).toBe(false);
  });
  it.each([["iperdenso", "hiperdenso"], ["colé litiasis", "colelitiasis"], ["bentrículo", "ventrículo"], ["lesiones focal", "lesiones focales"], ["derecga", "derecha"], ["are", "is"]])("acepta %s → %s", async (mal, bien) => {
    const { cambioSeguro } = await import("../correccion-dictado");
    expect(cambioSeguro({ mal, bien }, "Texto.")).toBe(true);
  });
});
