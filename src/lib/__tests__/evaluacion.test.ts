import { describe, it, expect } from "vitest";
import { asignarCasos, hashToken, normalizarErrores, nuevoToken, validarEstudio } from "../evaluacion";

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
  it("cada evaluador nuevo recibe primero los casos menos evaluados", () => {
    const todos = Array.from({ length: 91 }, (_, i) => `C${i}`);
    const asignados: string[][] = [];
    for (let k = 0; k < 4; k++) asignados.push(asignarCasos(todos, asignados, 50));
    const veces = new Map<string, number>();
    for (const l of asignados) for (const c of l) veces.set(c, (veces.get(c) || 0) + 1);
    expect(asignados.every((l) => l.length === 50 && new Set(l).size === 50)).toBe(true);
    expect(Math.min(...todos.map((c) => veces.get(c) || 0))).toBeGreaterThanOrEqual(2);
  });
});

describe("normalizarErrores", () => {
  it("acepta errores conocidos sin repetir", () => {
    expect(normalizarErrores(["lateralidad", "no_dictado", "lateralidad"])).toEqual(["lateralidad", "no_dictado"]);
  });
  it("«ninguno» va solo", () => {
    expect(normalizarErrores(["ninguno"])).toEqual(["ninguno"]);
    expect(normalizarErrores(["ninguno", "otro"])).toBeNull();
  });
  it("rechaza listas vacías, valores desconocidos y no listas", () => {
    expect(normalizarErrores([])).toBeNull();
    expect(normalizarErrores(["inventado"])).toBeNull();
    expect(normalizarErrores("lateralidad")).toBeNull();
  });
});
