import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClinicalReferenceData } from "../chatbot-knowledge";
import { buildEspecialLocalPrompt } from "../prompts";
import { createLocalClient } from "../supabase/local-store";
import { DEFAULT_TEMPLATES } from "../templates";
import { frasesDeHallazgos, leerSistemas, leerSugerencias, plantillasRelevantes, promptClasificar, promptRevisar, sistemasPosibles, trocearGuia, ultimosTurnos } from "../herramientas-local";

const TODOS = ["BI-RADS", "Bosniak", "CAD-RADS", "LI-RADS", "O-RADS", "PI-RADS", "TI-RADS", "TNM", "Fazekas", "Fisher", "ASPECTS"];
/** Aproximación prudente: el español de estos prompts ronda 3,3 caracteres por token. */
const tokens = (p: { system: string; user: string }) => (p.system.length + p.user.length) / 3;
const MAXIMO = 8192;

describe("las peticiones caben en el modelo del ordenador", () => {
  const largo = "Pulmones: Masa espiculada de 42 mm en el lóbulo superior derecho con adenopatías.\n".repeat(80);
  it.each(["es", "en", "pt"] as const)("%s: clasificar con todos los sistemas y un informe muy largo", (lang) => {
    const p = promptClasificar({ lang, base: buildClinicalReferenceData(lang), sistemas: TODOS, findings: largo, conclusion: "1. Masa pulmonar." })!;
    expect(tokens(p) + 700).toBeLessThan(MAXIMO);
  });
  it.each(["es", "en", "pt"] as const)("%s: revisar, RECIST y RM cardíaca", (lang) => {
    expect(tokens(promptRevisar({ lang, findings: largo, conclusion: "1. Tromboembolismo pulmonar agudo y diverticulitis aguda con apendicitis aguda y pancreatitis aguda." })!) + 900).toBeLessThan(MAXIMO);
    const dictation = "x".repeat(3000);
    expect(tokens(buildEspecialLocalPrompt({ dictation, outputLanguage: lang, cardiacTechniques: ["cine", "lge", "mapping", "stress", "strain"] })) + 3000).toBeLessThan(MAXIMO);
    expect(tokens(buildEspecialLocalPrompt({ dictation, outputLanguage: lang, recistConfig: { isBaseline: false } as never })) + 3000).toBeLessThan(MAXIMO);
  });
  it("las plantillas: completas las que se piden y nunca la lista entera", () => {
    const lista = DEFAULT_TEMPLATES.map((t) => `- [X] ${t.title}: campos=${t.template.slice(0, 500).replace(/\n/g, " ")}`).join("\n");
    const r = plantillasRelevantes(lista, "una ecografía de tiroides");
    expect(r.length).toBeLessThan(8000);
    expect(r.split("\n")[0]).toMatch(/tiroid/i);
  });
  it("una guía larga se reparte sin perder nada", () => {
    const g = Array.from({ length: 400 }, (_, i) => `Recomendación ${i}: control a los 6 meses del hallazgo.`).join("\n");
    const t = trocearGuia(g);
    expect(t.every((x) => x.length <= 8000)).toBe(true);
    expect(t.join("\n")).toBe(g);
  });
  it("de una conversación larga quedan los últimos turnos", () => {
    const m = Array.from({ length: 30 }, (_, i) => ({ content: `${i}`.padEnd(500) }));
    const u = ultimosTurnos(m);
    expect(u.at(-1)).toBe(m.at(-1));
    expect(u.length).toBeLessThan(16);
  });
});

describe("qué sistemas se plantean", () => {
  it("por lo que el informe describe, no por lo que nombra como normal", () => {
    expect(sistemasPosibles("Tiroides: Normal.\nPróstata: Sin alteraciones.\nRiñones: Quiste de 20 mm con tabiques.", "1. Quiste con tabiques.")).toEqual(["Bosniak"]);
    expect(sistemasPosibles("Hígado: Normal.\nRiñones: Sin hidronefrosis.", "1. Sin hallazgos.")).toEqual([]);
    expect(sistemasPosibles("Encéfalo: Hemorragia subaracnoidea en cisternas basales.", "1. Hemorragia subaracnoidea.")).toContain("Fisher");
  });
  it("el TNM lleva la tabla del tumor primario y no la de la metástasis", () => {
    const p = promptClasificar({ lang: "es", base: buildClinicalReferenceData("es"), sistemas: ["TNM"], findings: "Pulmones: Masa de 42 mm en el lóbulo superior derecho.\nHígado: Metástasis hepáticas múltiples.", conclusion: "1. Masa pulmonar derecha." })!;
    expect(p.user).toMatch(/LUNG CANCER TNM/);
    expect(p.user).not.toMatch(/HEPATOCELLULAR/);
  });
  it("lee la respuesta con viñetas, minúsculas o sin guion", () => {
    expect(leerSistemas("- TNM\n- li rads\n", TODOS)).toEqual(["LI-RADS", "TNM"]);
    expect(leerSistemas("NINGUNO", TODOS)).toEqual([]);
  });
});

describe("revisar informe", () => {
  it("solo va la patología descrita; un informe normal no pregunta al modelo", () => {
    expect(promptRevisar({ lang: "es", findings: "Colon: Engrosamiento del sigma.", conclusion: "1. Diverticulitis aguda de sigma." })!.user).toMatch(/diverticulit/i);
    expect(promptRevisar({ lang: "es", findings: "Hígado: Normal.", conclusion: "1. Estudio sin hallazgos." })).toBeNull();
  });
  it("descarta preguntas repetidas o sin opciones", () => {
    const o = [{ label: "Sí", insertText: "a" }, { label: "No", insertText: "b" }];
    expect(leerSugerencias(JSON.stringify([{ question: "¿Absceso?", section: "Colon", options: o }, { question: "¿absceso?", section: "", options: o }, { question: "x", options: [] }]))).toHaveLength(1);
    expect(leerSugerencias("no es json")).toEqual([]);
  });
});

it("los hallazgos escritos a mano se leen como frases", () => {
  expect(frasesDeHallazgos("**Hígado**: Lesión de 22 mm. Vena porta permeable.\nBazo: Normal.")).toBe("Lesión de 22 mm.\nVena porta permeable.\nNormal.");
});

describe("almacén local", () => {
  beforeEach(() => { process.env.ENCRYPTION_KEY = "0".repeat(64); process.env.RADIOGENAI_LOCAL_STORE = join(mkdtempSync(join(tmpdir(), "rg-")), "s.json"); });
  /* eslint-disable-next-line @typescript-eslint/no-explicit-any */
  const db = () => createLocalClient() as any;

  it("guardar una frase de normalidad no borra las demás", async () => {
    const poner = (s: string, phrase: string) => db().from("prueba_frases").upsert({ user_id: "u", modality: "TC", section_label: s, phrase }, { onConflict: "user_id,modality,section_label" });
    await poner("Hígado", "a"); await poner("Bazo", "b"); await poner("Hígado", "c");
    const { data } = await db().from("prueba_frases").select("*");
    expect(data.map((r: { section_label: string; phrase: string }) => [r.section_label, r.phrase])).toEqual([["Hígado", "c"], ["Bazo", "b"]]);
  });
  it("ignoreDuplicates respeta lo que ya había", async () => {
    await db().from("prueba_dup").upsert({ k: 1, v: "viejo" }, { onConflict: "k" });
    await db().from("prueba_dup").upsert({ k: 1, v: "nuevo" }, { onConflict: "k", ignoreDuplicates: true });
    expect((await db().from("prueba_dup").select("*")).data[0].v).toBe("viejo");
  });
  it("rangos, recuento y borrado por lista", async () => {
    await db().from("prueba_num").insert([1, 2, 3, 4].map((n) => ({ id: `${n}`, n, u: "x" })));
    expect((await db().from("prueba_num").select("*").gte("n", 2).lt("n", 4)).data).toHaveLength(2);
    const c = await db().from("prueba_num").select("id", { count: "exact", head: true }).eq("u", "x");
    expect(c.count).toBe(4);
    await db().from("prueba_num").delete().in("id", ["1", "2"]);
    expect((await db().from("prueba_num").select("*")).data.map((r: { n: number }) => r.n)).toEqual([3, 4]);
  });
});
