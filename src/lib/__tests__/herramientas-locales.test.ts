import { beforeEach, describe, expect, it } from "vitest";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildClinicalReferenceData } from "../chatbot-knowledge";
import { cardioLocal, cardioParaConcluir, promptRecist, recistConclusion, recistLocal } from "../especiales-local";
import { partirFrases } from "../informe-local";
import { createLocalClient } from "../supabase/local-store";
import { DEFAULT_TEMPLATES } from "../templates";
import { frasesDeHallazgos, leerClasificacion, leerSugerencias, plantillasRelevantes, promptClasificar, promptRevisar, renumerar, sistemasPosibles, trocearGuia, ultimosTurnos } from "../herramientas-local";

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
  it.each(["es", "en", "pt"] as const)("%s: revisar y RECIST", (lang) => {
    expect(tokens(promptRevisar({ lang, findings: largo, conclusion: "1. Tromboembolismo pulmonar agudo y diverticulitis aguda con apendicitis aguda y pancreatitis aguda." })!) + 900).toBeLessThan(MAXIMO);
    expect(tokens(promptRecist(Array(40).fill("Lesión diana hepática de 20 mm en el segmento VI."), false, "x".repeat(20000))) + 1200).toBeLessThan(MAXIMO);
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
  it("una esteatosis no es LI-RADS ni una próstata grande PI-RADS; una masa pulmonar sí es TNM", () => {
    expect(sistemasPosibles("Hígado: Esteatosis difusa.\nPróstata: Aumentada de tamaño.", "1. Esteatosis hepática.")).toEqual([]);
    expect(sistemasPosibles("Pulmones: Masa espiculada de 42 mm en el lóbulo superior derecho.", "1. Masa pulmonar.")).toEqual(["TNM"]);
  });
  it("con metástasis el estadio es IV y las líneas de relleno se van", () => {
    expect(leerClasificacion("TNM [colon]: stage IIIC\n  T3: fat\n  M1a: liver metastases\n[System]: [category] — [data]")).toBe("TNM [colon]: stage IVA\n  T3: fat\n  M1a: liver metastases");
    expect(leerClasificacion("- [Sistema]: Bosniak III — Quiste.")).toBe("- Bosniak III — Quiste.");
    expect(leerClasificacion("NO_CLASSIFICATIONS")).toBeNull();
  });
});

describe("RM cardíaca: solo lo dictado y las cuentas", () => {
  const D = "Varón 80 kg, 175 cm, frecuencia 70. Ventrículo izquierdo volumen telediastólico 200 ml, telesistólico 120 ml. Hipocinesia inferolateral. Ventrículo derecho normal. Realce tardío subendocárdico inferolateral. No hay derrame pericárdico.";
  const r = cardioLocal(D, "es", ["contrast"]);
  it("calcula bien y no inventa", () => {
    expect(r).toMatch(/Fracción de eyección calculada: 40 %/);
    expect(r).toMatch(/Volumen sistólico calculado: 80 ml/);
    expect(r).toMatch(/Gasto cardíaco calculado: 5,6 l\/min/);
    expect(r).toMatch(/Du Bois\): 1,96 m²/);
    expect(r).toMatch(/Realce tardío: Realce tardío subendocárdico inferolateral\./);
    expect(r).toMatch(/Ventrículo derecho: Ventrículo derecho normal\.$/m);
    expect(r).not.toMatch(/Masa|Grosor|Aurículas/);
  });
  it("no pierde ninguna frase dictada", () => {
    for (const f of partirFrases(D)) expect(r).toContain(f.trim().replace(/\.$/, ""));
  });
  it("no mezcla ventrículos ni toma un diámetro por un volumen", () => {
    const x = cardioLocal("Diámetro telediastólico del VI 52 mm. VTD 150 ml y VTS 60 ml. Ventrículo derecho con VTD 160 ml y VTS 80 ml. FEVI 60%.", "es");
    expect(x.split("\n").find((l) => l.startsWith("Ventrículo derecho"))).toMatch(/calculada: 50 %/);
    expect(x.split("\n").find((l) => l.startsWith("Ventrículo izquierdo"))).not.toMatch(/eyección calculada/);
  });
  it("a la conclusión llega la fracción de eyección y no el peso", () => {
    const c = cardioParaConcluir(D, "es");
    expect(c).toMatch(/ventrículo izquierdo del 40 %/);
    expect(c).toMatch(/subendocárdico/);
    expect(c).not.toMatch(/80 kg|200 ml/);
  });
});

describe("RECIST: el modelo lee, el programa calcula", () => {
  const F = ["Lesión diana pulmonar lóbulo superior derecho 20 mm, antes 30.", "Lesión diana hepática segmento VI 15 mm, antes 25.", "Suma basal 55 mm, nadir 55 mm.", "Sin lesiones nuevas.", "Lesión no diana ósea L3 estable."];
  const J = (o: object = {}) => JSON.stringify({ frases: ["diana", "diana", "comparacion", "nueva", "no_diana"], dianas: [{ lugar: "Pulmón", ganglio: false, actual: 20, basal: null, previa: 30 }, { lugar: "Hígado", ganglio: false, actual: 15, basal: null, previa: 25 }], suma_basal: 55, suma_nadir: 55, suma_previa: null, ...o });
  it("respuesta parcial con sus cuentas", () => {
    const r = recistLocal(J(), F, { basal: false, lang: "es" })!;
    expect(r).toMatch(/Actual 35 mm; Basal 55 mm; Nadir 55 mm/);
    expect(r).toMatch(/-36,4 % respecto al basal/);
    expect(r).toMatch(/global RECIST 1\.1: PR\.$/);
    expect(recistConclusion(r, "es")).toMatch(/^1\. Respuesta global RECIST 1\.1: PR\./);
  });
  it("un número que nadie dictó no entra, y entonces no se calcula", () => {
    const r = recistLocal(J({ dianas: [{ lugar: "Pulmón", ganglio: false, actual: 99, basal: null, previa: 30 }] }), F, { basal: false, lang: "es" })!;
    expect(r).not.toMatch(/99/);
    expect(r).toMatch(/No calculable/);
  });
  it("una lesión nueva es progresión aunque las diana bajen; si no se mencionan, se dice", () => {
    expect(recistLocal(J(), F.with(3, "Nueva lesión hepática de 12 mm en el segmento II."), { basal: false, lang: "es" })).toMatch(/global RECIST 1\.1: PD/);
    expect(recistLocal(J(), F.with(3, "Resto sin cambios."), { basal: false, lang: "es" })).toMatch(/PR \(si no hay lesiones nuevas\)/);
  });
  it("progresión respecto al nadir y ganglio de eje corto", () => {
    const f = ["Ganglio diana mediastínico 24 mm, previo 15.", "Suma basal 30 mm, nadir 15 mm.", "Sin lesiones nuevas."];
    const j = JSON.stringify({ frases: ["diana", "comparacion", "nueva"], dianas: [{ lugar: "Ganglio mediastínico", ganglio: true, actual: 24, basal: null, previa: 15 }], suma_basal: 30, suma_nadir: 15, suma_previa: null });
    expect(recistLocal(j, f, { basal: false, lang: "es" })).toMatch(/Respuesta de las lesiones diana: PD/);
  });
  it("basal: la suma y nada de respuesta", () => {
    const r = recistLocal(JSON.stringify({ frases: ["diana", "diana"], dianas: [{ lugar: "Pulmón", ganglio: false, actual: 20, basal: null, previa: null }, { lugar: "Hígado", ganglio: false, actual: 31, basal: null, previa: null }], suma_basal: null, suma_nadir: null, suma_previa: null }), ["Diana pulmonar 2 cm.", "Diana hepática 31 mm."], { basal: true, lang: "es" })!;
    expect(r).toMatch(/Suma de diámetros: 51 mm/);
    expect(r).not.toMatch(/global/);
  });
});

it("reordenar vuelve a numerar", () => {
  expect(renumerar("2 . Tromboembolismo.\n1. Quiste.\n3. Hernia.")).toBe("1. Tromboembolismo.\n2. Quiste.\n3. Hernia.");
});

describe("revisar informe", () => {
  it("solo va la patología descrita; un informe normal no pregunta al modelo", () => {
    expect(promptRevisar({ lang: "es", findings: "Colon: Engrosamiento del sigma.", conclusion: "1. Diverticulitis aguda de sigma." })!.user).toMatch(/diverticulit/i);
    expect(promptRevisar({ lang: "es", findings: "Hígado: Normal.", conclusion: "1. Estudio sin hallazgos." })).toBeNull();
  });
  it("las frases salen de la pregunta: con sí, con no y sin datos inventados", () => {
    const r = leerSugerencias(JSON.stringify([
      { question: "¿Hay un absceso pericólico?", section: "Colon" }, { question: "¿Hay absceso pericólico?", section: "Colon" },
      { question: "¿Hay signos de sobrecarga derecha (ratio VD/VI > 1)?", section: "" }, { question: "¿Cuál es el grado?", section: "x" },
    ]));
    expect(r.map((x) => x.options.map((o) => o.insertText))).toEqual([["Absceso pericólico.", "Sin absceso pericólico.", ""], ["Signos de sobrecarga derecha.", "Sin signos de sobrecarga derecha.", ""]]);
    expect(r[1].section).toBe("—");
    expect(leerSugerencias('[{"question":"Is there a fistula?","section":"Colon"}]', "en")[0].options[1].insertText).toBe("No fistula.");
    expect(leerSugerencias("no es json")).toEqual([]);
  });
});

it("la T de pulmón es la del tamaño si no hay invasión, y el estadio el de la tabla", () => {
  const mal = "TNM de pulmón: estadio IIIB\nT3: tumor > 5–7 cm — masa de 42 mm (4,2 cm) en el lóbulo superior derecho\nN2: paratraqueal\nM0: no\n\n[Estadificación]: IIIB";
  const bien = leerClasificacion(mal, ["TNM"], "Masa de 42 mm que no invade la pared torácica.")!;
  expect(bien).toMatch(/estadio IIIA \(N2a\) \/ IIIB \(N2b\)\nT2b: > 4–5 cm — Masa de 42 mm/);
  expect(bien).not.toMatch(/Estadificación/);
  expect(leerClasificacion(mal, ["TNM"], "Masa de 42 mm que invade la pared torácica.")).toMatch(/estadio IIIA \(N2a\) \/ IIIB \(N2b\)\nT3/);
});
it("metástasis en un solo órgano es M1a aunque sean varias", () => {
  const r = "TNM [colon]: stage IVB\n  T3: pericolic fat\n  N1b: two nodes\n  M1b: >1 organ/site — three liver metastases, largest 24 mm\n[COLORECTAL CANCER TNM STAGING]: stage IVB — T3 N1b M1b.";
  const uno = "Lymph nodes: Two enlarged pericolic lymph nodes.\nLiver: Three hypodense liver metastases, the largest 24 mm.\nLungs: No nodules.";
  expect(leerClasificacion(r, ["TNM"], uno)).toBe("TNM [colon]: stage IVA\n  T3: pericolic fat\n  N1b: two nodes\n  M1a — three liver metastases, largest 24 mm");
  for (const mas of ["Lungs: Two lung metastases.", "Lungs: A 9 mm nodule in the lung.", "Peritoneum: Peritoneal implants."])
    expect(leerClasificacion(r, ["TNM"], `${uno}\n${mas}`)).toMatch(/stage IVB[^]*M1b/);
});
it("no clasifica lo que no se pidió, ni metástasis con LI-RADS", () => {
  expect(leerClasificacion("- LI-RADS: LR-5 — lesión.\n- TNM de hígado: estadio I\n  T1: x", ["LI-RADS"])).toBe("- LI-RADS: LR-5 — lesión.");
  expect(sistemasPosibles("Hígado: Tres metástasis hepáticas de hasta 24 mm.\nColon: Masa de sigma de 5 cm.", "1. Masa de sigma.")).toEqual(["TNM"]);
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
