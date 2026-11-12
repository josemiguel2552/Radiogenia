import { describe, it, expect } from "vitest";
import { hashToken, nuevoToken, validarEstudio } from "../evaluacion";

const estudio = () => ({
  nombre: "Prueba",
  casos: [{ id: "C001", hallazgos: ["Nódulo de 9 mm."], conclusiones: [{ codigo: "A", texto: "1. Nódulo.", versiones: ["base", "ajuste2"] }, { codigo: "B", texto: "1. Nódulo de 9 mm.", versiones: ["referencia"] }] }],
  evaluadores: [{ nombre: "R1", casos: ["C001"] }],
});

describe("evaluación ciega", () => {
  it("acepta un estudio bien formado y rechaza los incompletos", () => {
    expect(validarEstudio(estudio())).toBeNull();
    const e1 = estudio(); e1.casos[0].conclusiones = e1.casos[0].conclusiones.slice(0, 1);
    expect(validarEstudio(e1)).toMatch(/al menos 2/);
    const e2 = estudio(); e2.evaluadores[0].casos = ["C999"];
    expect(validarEstudio(e2)).toMatch(/inexistente/);
    const e3 = estudio(); e3.casos[0].conclusiones[1].codigo = "A";
    expect(validarEstudio(e3)).toMatch(/repetidos/);
  });
  it("los enlaces son largos y únicos, y solo se guarda su hash", () => {
    const a = nuevoToken(), b = nuevoToken();
    expect(a).not.toBe(b);
    expect(a.length).toBeGreaterThanOrEqual(30);
    expect(hashToken(a)).toMatch(/^[0-9a-f]{64}$/);
  });
});
