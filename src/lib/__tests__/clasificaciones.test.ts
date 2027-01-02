import { describe, expect, it } from "vitest";
import { buildClinicalReferenceData } from "../chatbot-knowledge";
import { bosniak, estadio, estadioGastricoClinico, lirads, lungRads, oradsRM, pirads, type Tumor } from "../clasificaciones";
import { leerClasificacion } from "../herramientas-local";
import { liradsInforme, tiradsInforme } from "../rads-local";
import { corregirTNM, cuadrarEstadios } from "../tnm-otros";

const base = buildClinicalReferenceData("es");

/** «IIA (T1-T2 N0 or T3 N1)» de la base → cada T y N con su estadio. */
function grupos(titulo: string): [string, string, string][] {
  const bloque = base.slice(base.indexOf(titulo)).split(/\n\s*\n/)[0];
  const linea = bloque.split("\n").find((l) => /^(Clinical stage|Stage) groups?\b|^Stage groupings/.test(l))!;
  const rango = (x: string, l: "T" | "N") => {
    const m = new RegExp(`${l}(\\d)((?:mi|[a-z])?)(?:-${l}(\\d)([a-z]?))?`).exec(x);
    if (!m) return [];
    if (!m[3]) return [`${l}${m[1]}${m[2]}`];
    if (m[1] === m[3]) return [`${l}${m[1]}${m[2]}`, `${l}${m[3]}${m[4]}`];
    return Array.from({ length: +m[3] - +m[1] + 1 }, (_, i) => `${l}${+m[1] + i}${+m[1] + i === +m[3] ? m[4] : +m[1] + i === +m[1] ? m[2] : ""}`);
  };
  return [...linea.matchAll(/\b([0IV]+[A-C]?\d?) \(([^)]+)\)/g)].flatMap(([, e, c]) =>
    c.split(/ or | \/ /).flatMap((x) => rango(x, "T").flatMap((t) => rango(x, "N").map((n): [string, string, string] => [t, n, e]))));
}

describe("la base y las funciones dicen lo mismo", () => {
  it.each<[Tumor, string]>([
    ["pulmon", "LUNG CANCER TNM"], ["mama", "BREAST CANCER TNM"], ["colon", "COLORECTAL CANCER TNM"], ["estomago", "GASTRIC CANCER TNM"],
    ["rinon", "RENAL CELL CARCINOMA TNM"], ["vejiga", "BLADDER (UROTHELIAL)"], ["pancreas", "PANCREATIC (EXOCRINE)"], ["higado", "HEPATOCELLULAR CARCINOMA (HCC) TNM"],
    ["vesicula", "GALLBLADDER CANCER TNM"], ["laringe", "LARYNGEAL CANCER TNM"],
  ])("%s", (tumor, titulo) => {
    const g = grupos(titulo);
    expect(g.length).toBeGreaterThan(4);
    for (const [t, n, e] of g) {
      const r = estadio(tumor, t, n, "M0");
      // «T4» sin letra es ambiguo donde T4a y T4b se separan.
      if (r !== null) expect(`${t} ${n} ${r}`).toBe(`${t} ${n} ${e}`);
    }
  });
});

describe("escalas", () => {
  it("LI-RADS: de 10 a 19 mm, lavado o crecimiento es LR-5 y la cápsula sola LR-4", () => {
    expect([lirads(true, 15, ["washout"]), lirads(true, 15, ["growth"]), lirads(true, 15, ["capsule"]), lirads(true, 15, []), lirads(true, 15, ["capsule", "washout"])]).toEqual(["LR-5", "LR-5", "LR-4", "LR-3", "LR-5"]);
    expect([lirads(true, 9, ["washout", "capsule"]), lirads(true, 20, []), lirads(true, 20, ["capsule"])]).toEqual(["LR-4", "LR-4", "LR-5"]);
    expect([lirads(false, 30, ["washout", "capsule"]), lirads(false, 30, []), lirads(false, 15, ["washout"])]).toEqual(["LR-4", "LR-3", "LR-3"]);
  });
  it("PI-RADS: la zona transicional también sube de 2 a 3", () => {
    expect([pirads("tz", 2, 4, null), pirads("tz", 2, 3, null), pirads("tz", 3, 5, null), pirads("tz", 3, 4, null), pirads("tz", 1, 5, null)]).toEqual([3, 2, 4, 3, 1]);
    expect([pirads("pz", 5, 3, true), pirads("pz", 5, 3, false), pirads("pz", 2, 4, null), pirads("pz", 2, 3, null)]).toEqual([4, 3, 4, null]);
  });
  it("Bosniak 2019: la calcificación y el tabique fino que realza son II", () => {
    const b = { septos: "none", pared: "thin", realce: false, nodulo: false, calcio: false } as const;
    expect([bosniak(b), bosniak({ ...b, calcio: true }), bosniak({ ...b, septos: "few_thin", realce: true }), bosniak({ ...b, septos: "many_thin", realce: true }),
      bosniak({ ...b, pared: "min_thick", realce: true }), bosniak({ ...b, pared: "thick_irreg", realce: true }), bosniak({ ...b, nodulo: true })]).toEqual(["I", "II", "II", "IIF", "IIF", "III", "IV"]);
  });
  it("O-RADS RM: la curva decide, y el sólido oscuro es un 2", () => {
    expect([oradsRM({ tipo: "solid", oscuro: true }), ...(["1", "2", "3"] as const).map((curva) => oradsRM({ tipo: "solid", oscuro: false, curva })), oradsRM({ tipo: "solid", oscuro: false }), oradsRM({ tipo: "cystic", quiste: "multilocular" })]).toEqual([2, 3, 4, 5, null, 3]);
  });
  it("Lung-RADS: nódulos nuevos y en crecimiento", () => {
    const s = (mm: number, x = {}) => lungRads({ tipo: "solid", mm, ...x });
    expect([3, 5, 7, 8].map((mm) => s(mm, { nuevo: true }))).toEqual(["2", "3", "4A", "4B"]);
    expect([s(7, { crece: true }), s(9, { crece: true }), s(9), s(16), s(7, { sospechoso: true }), s(5, { sospechoso: true })]).toEqual(["4A", "4B", "4A", "4B", "4X", "2"]);
    expect([lungRads({ tipo: "partsolid", mm: 10, solido: 5 }), lungRads({ tipo: "partsolid", mm: 10, solido: 5, nuevo: true }), lungRads({ tipo: "partsolid", mm: 10 })]).toEqual(["3", "4B", null]);
  });
  it("el estadio gástrico por imagen es el clínico", () => {
    expect([["T2", "N1"], ["T3", "N0"], ["T3", "N2"], ["T4b", "N0"]].map(([t, n]) => estadioGastricoClinico(t, n, "M0"))).toEqual(["IIA", "IIB", "III", "IVA"]);
  });
});

describe("TI-RADS", () => {
  const ti = (x: string, l: "es" | "en" | "pt" = "es") => tiradsInforme(x, l);
  it("suma lo que describe el informe", () => {
    expect(ti("Lóbulo derecho: Nódulo sólido hipoecoico de 18 mm, más alto que ancho, de bordes lobulados, con microcalcificaciones.\n1. Nódulo tiroideo derecho sólido e hipoecoico de 18 mm con microcalcificaciones."))
      .toBe("- TI-RADS: TR5 — 12 puntos (sólido 2 + hipoecoico 2 + más alto que ancho 3 + margen lobulado o irregular 2 + microcalcificaciones 3). PAAF indicada (18 mm, ≥ 1,0 cm).");
    expect(ti("Nódulo tiroideo sólido isoecoico de 12 mm, de bordes lisos, sin microcalcificaciones.")).toMatch(/TR3 — 3 puntos.*no requiere PAAF/);
    expect(ti("Nódulo tiroideo sólido hipoecoico de 12 mm, más ancho que alto. No presenta calcificaciones.")).toMatch(/TR4 — 4 puntos.*Control ecográfico; PAAF solo desde 1,5 cm/);
    expect(ti("Thyroid: Spongiform nodule of 25 mm in the left lobe.", "en")).toMatch(/TR1 — 0 points.*No FNA/);
    expect(ti("Solid, markedly hypoechoic thyroid nodule of 8 mm, taller than wide.", "en")).toMatch(/TR5 — 8 points.*follow-up; FNA only from 1\.0 cm/);
  });
  it("calla si no se sabe a qué nódulo pertenece o falta un rasgo", () => {
    expect(ti("Nódulo sólido hipoecoico de 18 mm en el lóbulo derecho. Nódulo quístico de 9 mm en el izquierdo.")).toBeNull();
    expect(ti("Nódulo tiroideo de 18 mm.")).toBeNull();
    expect(ti("Nódulo tiroideo sólido hipoecoico de 18 mm, TI-RADS 4.")).toBeNull();
  });
});

it("LI-RADS del informe", () => {
  expect(liradsInforme("Hígado: Lesión de 15 mm en el segmento VIII con hiperrealce arterial no periférico y lavado en fase portal.")).toBe("LR-5");
  expect(liradsInforme("Hígado: Lesión de 15 mm en el segmento VIII con hiperrealce arterial no periférico y cápsula, sin lavado.")).toBe("LR-4");
  expect(liradsInforme("Liver: 25 mm lesion in segment VI without arterial hyperenhancement, with washout.")).toBe("LR-4");
  expect(liradsInforme("Hígado: Lesión de 25 mm en el segmento VI con realce arterial en anillo.")).toBeNull();
  expect(liradsInforme("Hígado: Lesión de 25 mm en el segmento VI.")).toBeNull();
});

describe("TNM de otros tumores", () => {
  const bloque = (organo: string, e: string, t: string, n: string, m: string) => `- TNM de ${organo}: estadio ${e}\n  ${t}: x — dato\n  ${n}: x — dato\n  ${m}: x — dato`;
  const ver = (r: string) => `${/estadio (\S+)/.exec(r)![1]} ${[..."TNM"].map((l) => new RegExp(`^\\s*(${l}\\S*):`, "m").exec(r)![1]).join(" ")}`;
  it.each([
    ["mama: lesión costal aparte", bloque("mama", "IIIB", "T4a", "N0", "M0"), "Mama: Masa de 24 mm en la mama derecha.\nHueso: Lesión lítica en el cuarto arco costal derecho.", "IV T2 N0 M1"],
    ["mama: invade la pared", bloque("mama", "IIIB", "T4a", "N0", "M0"), "Masa de 24 mm en la mama derecha que infiltra la pared torácica.", "IIIB T4a N0 M0"],
    ["mama: piel normal", bloque("mama", "IIIB", "T4b", "N1", "M0"), "Masa de 24 mm en la mama derecha. Piel conservada. Sin afectación de la pared torácica.", "IIB T2 N1 M0"],
    ["mama: axilares sin decir fijas", bloque("mama", "IIIA", "T2", "N2a", "M0"), "Masa de 24 mm en la mama derecha. Dos adenopatías axilares derechas de 14 mm.", "IIB T2 N1 M0"],
    ["mama: axilares fijas", bloque("mama", "IIIA", "T2", "N2a", "M0"), "Masa de 24 mm en la mama derecha. Conglomerado de adenopatías axilares derechas.", "IIIA T2 N2a M0"],
    ["mama: supraclavicular", bloque("mama", "IIIC", "T2", "N3c", "M0"), "Masa de 24 mm en la mama derecha. Adenopatías axilares y supraclaviculares derechas.", "IIIC T2 N3c M0"],
    ["mama: contacto no es invasión", bloque("mama", "IIIB", "T4a", "N0", "M0"), "Masa de 24 mm en la mama derecha en contacto con la pared torácica.", "IIA T2 N0 M0"],
    ["riñón: suprarrenal aparte", bloque("riñón", "IV", "T4", "N0", "M0"), "Masa renal derecha de 52 mm. Vena renal permeable. Nódulo suprarrenal izquierdo de 12 mm indeterminado.", "I T1b N0 M0"],
    ["riñón: trombo en la vena", bloque("riñón", "III", "T3a", "N0", "M0"), "Masa renal derecha de 52 mm con trombosis tumoral de la vena renal.", "III T3a N0 M0"],
    ["páncreas: solo contacto venoso", bloque("páncreas", "III", "T4", "N0", "M0"), "Masa de 28 mm en la cabeza del páncreas, sin contacto con la arteria mesentérica superior ni el tronco celíaco.", "IB T2 N0 M0"],
    ["páncreas: rodea la arteria", bloque("páncreas", "III", "T4", "N0", "M0"), "Masa de 28 mm en la cabeza del páncreas que engloba la arteria mesentérica superior.", "III T4 N0 M0"],
    ["colon: grasa no es peritoneo", bloque("colon", "IIB", "T4a", "N0", "M0"), "Masa de colon sigmoide que se extiende a la grasa pericólica. Sin signos de afectación peritoneal.", "IIA T3 N0 M0"],
    ["colon: metástasis escritas", bloque("colon", "IIA", "T3", "N0", "M0"), "Masa de sigma con extensión a la grasa pericólica. Metástasis hepáticas múltiples.", "IVA T3 N0 M1a"],
    ["colon: peritoneo", bloque("colon", "IIA", "T3", "N0", "M0"), "Masa de sigma. Implantes peritoneales.", "IVC T3 N0 M1c"],
    ["colon: lesión indeterminada", bloque("colon", "IVA", "T3", "N0", "M1a"), "Masa de sigma con extensión a la grasa pericólica. Lesión hepática indeterminada de 9 mm.", "IIA T3 N0 M0"],
    ["colon: ganglios y grasa", bloque("colon", "IIIC", "T3", "N1b", "M0"), "Masa de sigma con dos adenopatías.", "IIIB T3 N1b M0"],
    ["hígado: satélites no son M1", bloque("hígado", "IIIA", "T3", "N0", "M0"), "Hepatocarcinoma de 60 mm con metástasis hepáticas satélite.", "IIIA T3 N0 M0"],
    ["estómago", bloque("estómago", "IIIA", "T4a", "N1", "M0"), "Masa gástrica que alcanza la serosa.", "III T4a N1 M0"],
  ])("%s", (_, b, informe, sale) => expect(ver(corregirTNM(b, informe))).toBe(sale));
  it("dos tumores medidos: la T es la del modelo", () => {
    const b = bloque("mama", "IIIA", "T3", "N1", "M0");
    expect(corregirTNM(b, "Masa de 24 mm en la mama derecha. Masa de 60 mm en la mama izquierda.")).toBe(b);
  });
  it("el esófago, el tiroides y la próstata no se estadifican sin su dato", () => {
    for (const [o, e] of [["esófago", "III"], ["tiroides", "II"], ["próstata", "IIB"]]) expect(corregirTNM(bloque(o, e, "T2", "N0", "M0"), "Informe.")).toContain(`estadio ${e}`);
  });
});

describe("web: el estadio sale de su T, N y M", () => {
  it("corrige el que no cuadra y respeta los condicionales", () => {
    expect(cuadrarEstadios("- TNM pulmón: IIB\n  T1c: x\n  N1: x\n  M0: x\n- LI-RADS: LR-3 — control")).toBe("- TNM pulmón: IIA\n  T1c: x\n  N1: x\n  M0: x\n- LI-RADS: LR-3 — control");
    const c = "- TNM pulmón: IIB (IVA si se confirma)\n  T3: x\n  N0: x\n  M1a SI el derrame se confirma maligno";
    expect(cuadrarEstadios(c)).toBe(c);
    expect(cuadrarEstadios("- TNM colon: IIIB\n  T3: x\n  N1b: x\n  M1a: x")).toMatch(/^- TNM colon: IVA\n/);
  });
  it("no toca las demás escalas", () => {
    const t = "- BI-RADS: 4B — biopsia\n- Fazekas: 2 — confluencia inicial";
    expect(cuadrarEstadios(t)).toBe(t);
  });
});

it("la herramienta local usa las reglas", () => {
  expect(leerClasificacion("- TI-RADS: TR5 — 7 puntos (solid 2 + very hypoechoic 3). PAAF", ["TI-RADS"], "Nódulo tiroideo sólido hipoecoico de 18 mm con microcalcificaciones.")).toMatch(/TR5 — 7 puntos \(sólido 2 \+ hipoecoico 2 \+ microcalcificaciones 3\)/);
  expect(leerClasificacion("- LI-RADS: LR-4 — lavado", ["LI-RADS"], "Hígado: Lesión de 15 mm en el segmento VIII con hiperrealce arterial y lavado portal.")).toBe("- LI-RADS: LR-5 — lavado");
});

it("web: un título que ya matiza el N2 no se repite", () => {
  const t = "- TNM pulmón: IIIA (N2a) / IIIB (N2b)\n  T2b: x\n  N2: x\n  M0: x";
  expect(cuadrarEstadios(t)).toBe(t);
  expect(cuadrarEstadios("- TNM pulmón: IIIA\n  T2b: x\n  N2: x\n  M0: x")).toMatch(/^- TNM pulmón: IIIA \(N2a\) \/ IIIB \(N2b\)\n/);
});

it.each(["colangiocarcinoma hepático", "neuroendocrino de páncreas", "GIST gástrico", "cáncer de cabeza y cuello", "glándula suprarrenal", "pelvis renal", "canal anal"])("no usa la tabla de otro tumor: %s", (x) => {
  const t = `- TNM ${x}: IIIB\n  T2: x\n  N1: x\n  M0: x`;
  expect(cuadrarEstadios(t)).toBe(t);
});

it("sin sistemas colados ni órganos que el informe no nombra", () => {
  const r = leerClasificacion("TNM [kidney]: stage I\n  T1b: x — mass\n  N0: no\n  M0: no lesions in liver or brain\n[System]: TI-RADS — 52 mm solid mass.", ["TNM"], "A 52 mm solid mass in the right kidney. Liver: Normal. Indeterminate 12 mm left adrenal nodule.", "en")!;
  expect(r).not.toMatch(/TI-RADS|brain/);
  expect(r).toMatch(/M0: no proven metastasis\. To be characterised, not counted: Indeterminate 12 mm left adrenal nodule/);
  const p = leerClasificacion("TNM de pulmón: estadio IIIA\n  T2b: x\n  N2a: x\n  M0: sin lesiones en hígado o cerebro", ["TNM"], "Masa pulmonar de 42 mm. Hígado: Normal.")!;
  expect(p).toMatch(/M0: sin metástasis demostradas/);
});
