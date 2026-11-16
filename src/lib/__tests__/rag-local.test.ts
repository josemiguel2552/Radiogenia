import { describe, it, expect } from "vitest";
import { buildKnowledgeBase } from "../chatbot-knowledge";
import { trocear, indexar, buscar, cifrasSinRespaldo, esCharla, sugerencias, promptBot, promptConsulta } from "../rag-local";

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

describe("Radiogen Bot local: respuestas más flexibles", () => {
  it("reconoce saludos y preguntas sobre el propio bot", () => {
    expect(esCharla("Hola")).toBe(true);
    expect(esCharla("¿qué puedes hacer?".replace("¿", ""))).toBe(true);
    expect(esCharla("hola, ¿cómo sigo un nódulo pulmonar de 7 mm en un fumador de 60 años con antecedentes?")).toBe(false);
  });
  it("ofrece los temas más cercanos en vez de un «no sé» seco", () => {
    const t = sugerencias("es", ["FLEISCHNER 2017", "LUNG-RADS"]);
    expect(t).toMatch(/temas más cercanos/);
    expect(t).toMatch(/- FLEISCHNER 2017/);
  });
  it("en el segundo intento avisa de las cifras sin respaldo", () => {
    const fr = buscar(ix, "nódulo pulmonar 7 mm", 3).map((r) => r.trozo);
    expect(promptBot("¿seguimiento?", "", fr, "es", ["4 meses"]).system).toMatch(/4 meses/);
    expect(promptBot("¿seguimiento?", "", fr, "es").system).not.toMatch(/ATENCIÓN/);
  });
  it("la reformulación pide solo términos de búsqueda", () => {
    expect(promptConsulta("¿qué hago con un bulto en el riñón?", "").system).toMatch(/palabras clave/);
  });
  it("una pregunta coloquial encuentra la guía si se añaden los términos de la reformulación", () => {
    const q = "¿qué hago con un bulto quístico en el riñón? Bosniak renal cyst quiste renal clasificación";
    expect(top(q)).toMatch(/Bosniak/i);
  });
});

describe("charla y respuesta general", () => {
  it("a un agradecimiento responde «de nada», no con la presentación", async () => {
    const { respuestaCharla, esCharla } = await import("../rag-local");
    expect(esCharla("¡Muchas gracias!")).toBe(true);
    expect(respuestaCharla("gracias", "es")).toMatch(/^De nada/);
    expect(respuestaCharla("hola", "es")).toMatch(/Radiogen Bot/);
  });
  it("una pregunta que empieza por «vale» no es charla", async () => {
    const { esCharla } = await import("../rag-local");
    expect(esCharla("vale, ¿y si mide 9 mm?")).toBe(false);
    expect(esCharla("ok y en un fumador")).toBe(false);
  });
  it("la respuesta general no puede llevar cifras y propone los temas cercanos", async () => {
    const { generalSinCifras, promptGeneral } = await import("../rag-local");
    expect(generalSinCifras("Es un concepto general sin guía en la base.")).toBe(true);
    expect(generalSinCifras("Seguimiento a los 6 meses.")).toBe(false);
    expect(promptGeneral("¿qué es un quiste de Tarlov?", "", "es", ["Bosniak"]).system).toContain("Bosniak");
  });
});
