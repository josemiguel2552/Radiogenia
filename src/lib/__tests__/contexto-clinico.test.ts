import { describe, it, expect } from "vitest";
import { puntosDeContextoClinico, avisoContextoClinico } from "../contexto-clinico";

describe("puntosDeContextoClinico", () => {
  const hallazgos = "Apéndice de calibre normal. Pequeña cantidad de líquido libre en pelvis. Hígado sin lesiones focales.";
  const clinica = "Mujer de 45 años con antecedente de neoplasia de mama intervenida. Dolor en fosa ilíaca derecha.";
  it("señala un punto que repite los datos clínicos", () => {
    const c = "1. Antecedente de neoplasia de mama intervenida.\n2. Pequeña cantidad de líquido libre en pelvis.";
    const r = puntosDeContextoClinico(c, hallazgos, clinica);
    expect(r.map((x) => x.punto)).toEqual([1]);
  });
  it("no señala puntos basados en los hallazgos aunque respondan a la pregunta clínica", () => {
    const c = "1. Apéndice de calibre normal, sin signos de apendicitis.\n2. Pequeña cantidad de líquido libre en pelvis.";
    expect(puntosDeContextoClinico(c, hallazgos, clinica)).toEqual([]);
  });
  it("sin datos clínicos no hace nada", () => {
    expect(puntosDeContextoClinico("1. Neoplasia de mama.", hallazgos, "")).toEqual([]);
  });
  it("redacta el aviso en el idioma del informe", () => {
    expect(avisoContextoClinico("es", [1])).toMatch(/datos clínicos/);
    expect(avisoContextoClinico("en", [1, 3])).toMatch(/clinical data/);
  });
});
