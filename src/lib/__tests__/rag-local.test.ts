import { describe, it, expect } from "vitest";
import { buildKnowledgeBase } from "../chatbot-knowledge";
import { trocear, indexar, buscar, cifrasSinRespaldo } from "../rag-local";

const ix = indexar(trocear(buildKnowledgeBase("es")));
const top = (q: string, k = 3) => buscar(ix, q, k).map((r) => r.trozo.titulo).join(" | ");

describe("Radiogen Bot local: búsqueda en la base", () => {
  it("trocea en fragmentos que caben en el contexto", () => {
    expect(ix.trozos.length).toBeGreaterThan(100);
    expect(Math.max(...ix.trozos.map((t) => t.texto.length))).toBeLessThanOrEqual(1500);
  });
  it("encuentra la guía de cada pregunta", () => {
    expect(top("seguimiento de un nódulo pulmonar sólido de 7 mm de bajo riesgo")).toMatch(/Fleischner/);
    expect(top("quiste renal bosniak IIF")).toMatch(/Bosniak/);
    expect(top("criterios de Wells para TEP")).toMatch(/WELLS SCORE — PULMONARY EMBOLISM/);
    expect(top("lavado adrenal absoluto y relativo")).toMatch(/LAVADO ADRENAL|ADRENAL WASHOUT/);
    expect(top("quiste pancreático de 2 cm")).toMatch(/Fukuoka|PANCREATIC/);
    expect(top("Fazekas")).toMatch(/FAZEKAS/);
  });
  it("no encuentra nada para lo que no está en la base", () => {
    expect(buscar(ix, "receta de paella valenciana", 3)).toHaveLength(0);
  });
  it("detecta cifras inventadas en la respuesta", () => {
    const fr = buscar(ix, "seguimiento de un nódulo pulmonar sólido de 7 mm de bajo riesgo", 6).map((r) => r.trozo);
    expect(cifrasSinRespaldo("Según Fleischner 2017: TC en 6-12 meses.", fr, "nódulo de 7 mm")).toEqual([]);
    expect(cifrasSinRespaldo("Según Fleischner 2017: TC a los 4 meses.", fr, "nódulo de 7 mm")).toContain("4 meses");
  });
});
