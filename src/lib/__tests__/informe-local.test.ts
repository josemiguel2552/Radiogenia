import { describe, it, expect } from "vitest";
import { DEFAULT_TEMPLATES } from "../templates";
import {
  anclarConclusion, conclusionLocal, hallazgosLocales, hallazgos, organos, partirFrases, inventa,
} from "../informe-local";

const abdomen = DEFAULT_TEMPLATES.find((t) => t.id === 16)!.template;

// El dictado real del radiólogo que destapó los errores.
const DICTADO = [
  "quiste hepatico",
  "quistes renales.",
  "Lesión adrenal izquierda de 23 mm.",
  "Nódulo pulmonar de 4 mm en el lóbulo inferior izquierdo.",
  "Engrosamiento colónico irregular que infiltra al omento mayor",
  "No se identifica líquido libre o colecciones intraabdominales.",
].join("\n");

const linea = (txt: string, etiqueta: RegExp) =>
  txt.split("\n").find((l) => etiqueta.test(l)) || "";

describe("anatomía", () => {
  it("adrenal no es renal", () => {
    expect(organos("Lesión adrenal izquierda").map((o) => o.id)).toEqual(["suprarrenal"]);
    expect(organos("quistes renales").map((o) => o.id)).toEqual(["rinon"]);
    expect(organos("Engrosamiento colónico que infiltra al omento")[0].id).toBe("intestino");
  });
  it("parte el dictado en frases", () => {
    expect(partirFrases(DICTADO)).toHaveLength(6);
  });
});

describe("hallazgos locales", () => {
  for (const modo of ["dictation_only", "structured", "compact"] as const) {
    it(`coloca cada hallazgo en su sección (${modo})`, () => {
      const out = hallazgosLocales({ plantilla: abdomen, dictado: DICTADO, modo, lang: "es", modalidad: "CT" });
      expect(linea(out, /suprarrenal/i)).toMatch(/adrenal izquierda de 23 mm/i);
      expect(linea(out, /ri[ñn]ones/i)).toMatch(/quistes renales/i);
      expect(linea(out, /ri[ñn]ones/i)).not.toMatch(/adrenal/i);
      expect(linea(out, /h[íi]gado/i)).toMatch(/quiste hepatico/i);
      expect(linea(out, /t[óo]rax/i)).toMatch(/nódulo pulmonar de 4 mm/i);
      expect(linea(out, /est[óo]mago|intestin/i)).toMatch(/engrosamiento colónico irregular/i);
      expect(linea(out, /perito/i)).toMatch(/líquido libre/i);
      // Nada se pierde.
      for (const f of partirFrases(DICTADO)) expect(out.toLowerCase()).toContain(f.replace(/\.$/, "").toLowerCase().slice(0, 15));
    });
  }

  it("estructurado rellena el resto con normalidad", () => {
    const out = hallazgosLocales({ plantilla: abdomen, dictado: DICTADO, modo: "structured", lang: "es", modalidad: "CT" });
    expect(out.split("\n").length).toBeGreaterThanOrEqual(14);
    expect(linea(out, /bazo/i).length).toBeGreaterThan(10);
  });

  it("solo dictado incluye solo lo dictado", () => {
    const out = hallazgosLocales({ plantilla: abdomen, dictado: DICTADO, modo: "dictation_only", lang: "es", modalidad: "CT" });
    expect(out).not.toMatch(/bazo/i);
  });

  it("solo hallazgos cierra con un párrafo para el resto", () => {
    const out = hallazgosLocales({ plantilla: abdomen, dictado: DICTADO, modo: "compact", lang: "es", modalidad: "CT" });
    expect(out.split("\n").pop()).toMatch(/^El resto de las estructuras evaluadas \(.*bazo.*\)/i);
  });

  it("lo que no encaja va a Otros hallazgos", () => {
    const out = hallazgosLocales({ plantilla: abdomen, dictado: "Cambios postquirúrgicos en pared abdominal.", modo: "dictation_only", lang: "es", modalidad: "CT" });
    expect(out).toMatch(/Otros hallazgos\*\*: Cambios postquirúrgicos/);
  });

  it("encuentra secciones que la tabla no conoce por sus palabras", () => {
    const rodilla = "****FINDINGS****\n**Medial meniscus**: {x}\n**Lateral meniscus**: {y}\n****CONCLUSION****\n{conclusion}";
    const out = hallazgosLocales({ plantilla: rodilla, dictado: "Rotura del menisco medial.", modo: "dictation_only", lang: "es", modalidad: "MR" });
    expect(out).toMatch(/medial/i);
    expect(out).toMatch(/Rotura del menisco medial/);
  });
});

describe("conclusión anclada", () => {
  const MODELO = [
    "1. Nódulo adrenal izquierdo de 23 mm sospechoso de malignidad.",
    "2. Quiste hepático.",
    "3. Nódulo pulmonar de 4 mm en el lóbulo inferior izquierdo.",
  ].join("\n");

  it("corrige el caso real", () => {
    const out = anclarConclusion(MODELO, DICTADO);
    expect(out).not.toMatch(/malignidad/i);
    expect(out).toMatch(/Lesión adrenal izquierda de 23 mm/);
    expect(out.split("\n")[0]).toMatch(/^1\. Engrosamiento colónico irregular que infiltra al omento mayor/);
    expect(out).not.toMatch(/líquido libre/i);
  });

  it("respeta un punto fiel del modelo", () => {
    const out = anclarConclusion("1. Nódulo pulmonar de 4 mm en lóbulo inferior izquierdo.", "Nódulo pulmonar de 4 mm en el lóbulo inferior izquierdo.");
    expect(out).toBe("1. Nódulo pulmonar de 4 mm en lóbulo inferior izquierdo.");
  });

  it("permite la interpretación si la dictó el radiólogo", () => {
    expect(inventa("Lesión adrenal sospechosa de malignidad.", "Lesión adrenal sospechosa de malignidad.")).toBe(false);
  });

  it("sin patología dictada deja la conclusión", () => {
    expect(anclarConclusion("1. Estudio sin hallazgos.", "No se identifica líquido libre.")).toBe("1. Estudio sin hallazgos.");
  });

  it("marca normalidad", () => {
    expect(hallazgos(DICTADO).filter((h) => h.normal)).toHaveLength(1);
  });
});

const TORAX_DICT = [
  "Nódulo pulmonar en segmento anterior del lóbulo superior derecho de 8 mm",
  "Pequeño derrame pleural derecho.",
  "Adenopatía hiliar interlobar superior derecha de 18 mm de eje corto.",
  "Quiste hepáticos y pancreáticos.",
  "Engrosamiento pleural derecho, probablemente benigno.",
  "Fractura de 8º arco costal derecho.",
  "Arteria pulmonar principal derecha dilatada, de 38 mm.",
  "Tiroides aumentado de tamaño.",
  "Adenopatías axilares izquierdas.",
  "Derrame pericárdico mínimo",
].join("\n");
const torax = DEFAULT_TEMPLATES.find((t) => t.id === 14)!.template;

describe("caso real de tórax", () => {
  const out = hallazgosLocales({ plantilla: torax, dictado: TORAX_DICT, modo: "dictation_only", lang: "es", modalidad: "CT" });
  it("coloca cada hallazgo en su campo", () => {
    expect(linea(out, /^\*\*Pleura\*\*/)).toMatch(/Pequeño derrame pleural derecho\. Engrosamiento pleural/);
    expect(linea(out, /par[ée]nquima/i)).toMatch(/^[^:]*: Nódulo pulmonar[^.]*\.$/);
    expect(linea(out, /arterias pulmonares/i)).toMatch(/Arteria pulmonar principal derecha dilatada/);
    expect(linea(out, /pared/i)).toMatch(/Adenopatías axilares izquierdas/);
    expect(linea(out, /ganglios/i)).toMatch(/hiliar/);
    expect(linea(out, /ganglios/i)).not.toMatch(/axilar/);
    expect(linea(out, /abdomen/i)).toMatch(/Quiste hepáticos y pancreáticos/);
    expect(linea(out, /pericardio/i)).toMatch(/Derrame pericárdico mínimo/);
    expect(linea(out, /tiroides/i)).toMatch(/Tiroides aumentado/);
    expect(linea(out, /[óo]se/i)).toMatch(/Fractura/);
    expect(out).not.toMatch(/Otros hallazgos/);
  });
  it("la conclusión filtra lo incidental y ordena por gravedad", () => {
    const c = conclusionLocal(TORAX_DICT, "es").split("\n");
    expect(c).toEqual([
      "1. Adenopatía hiliar interlobar superior derecha de 18 mm de eje corto.",
      "2. Fractura de 8º arco costal derecho.",
      "3. Adenopatías axilares izquierdas.",
      "4. Nódulo pulmonar en segmento anterior del lóbulo superior derecho de 8 mm.",
      "5. Pequeño derrame pleural derecho.",
      "6. Arteria pulmonar principal derecha dilatada, de 38 mm.",
      "7. Tiroides aumentado de tamaño.",
    ]);
  });
  it("abdomen: lo relevante primero, sin quistes", () => {
    expect(conclusionLocal(DICTADO, "es").split("\n")).toEqual([
      "1. Engrosamiento colónico irregular que infiltra al omento mayor.",
      "2. Lesión adrenal izquierda de 23 mm.",
      "3. Nódulo pulmonar de 4 mm en el lóbulo inferior izquierdo.",
    ]);
  });
  it("todo incidental: va todo; nada patológico: sin hallazgos", () => {
    expect(conclusionLocal("Quiste renal simple.", "es")).toBe("1. Quiste renal simple.");
    expect(conclusionLocal("No se identifica líquido libre.", "es")).toBe("1. Sin hallazgos significativos.");
  });
});

describe("caso real de cabeza a pelvis", () => {
  const plantilla = DEFAULT_TEMPLATES.find((t) => /cabeza, cuello, t[óo]rax, abdomen y pelvis/i.test(t.title))!.template;
  const D = [
    "Colectomía subtotal estable.",
    "Pequeña cantidad de líquido libre intraabdominal dentro de limites fisiológicos.",
    "No se identifican nódulos pulmonares.",
    "Pequeño quiste en seno maxilar derecho.",
    "No se identifican lesiones ocupantes de espacio intracraneal.",
    "Hígado de morfología normal, con múltiples quistes.",
    "Adenopatías hiliares derechas.",
    "Pequeña consolidacion pulmonar en el lóbulo superior derecho.",
    "Mínimo derrame pleural derecho",
  ].join("\n");
  const out = hallazgosLocales({ plantilla, dictado: D, modo: "dictation_only", lang: "es", modalidad: "CT" });
  it("coloca cada hallazgo en su campo", () => {
    expect(linea(out, /supratentorial/i)).toMatch(/lesiones ocupantes de espacio intracraneal/);
    expect(linea(out, /supratentorial/i)).not.toMatch(/pulmonar/);
    expect(linea(out, /senos paranasales/i)).toMatch(/seno maxilar/);
    expect(linea(out, /par[ée]nquima pulmonar/i)).toMatch(/No se identifican nódulos pulmonares\. Pequeña consolidacion/);
    expect(linea(out, /mediastino/i)).toMatch(/Adenopatías hiliares/);
    expect(linea(out, /cervical/i)).toBe("");
    expect(linea(out, /est[óo]mago|intestino/i)).toMatch(/Colectomía subtotal/);
    expect(out).not.toMatch(/Otros hallazgos/);
  });
  it("conclusión: lo relevante y el antecedente quirúrgico al final", () => {
    expect(conclusionLocal(D, "es").split("\n")).toEqual([
      "1. Adenopatías hiliares derechas.",
      "2. Pequeña consolidacion pulmonar en el lóbulo superior derecho.",
      "3. Colectomía subtotal estable.",
    ]);
  });
});

describe("frases que empiezan por una medida", () => {
  it("conservan el número; las viñetas y la numeración de lista se quitan", () => {
    expect(partirFrases("12 mm de lesión hepática.\n1. Quiste renal.\n2) Derrame.\n- Nódulo de 4 mm.")).toEqual([
      "12 mm de lesión hepática.", "Quiste renal.", "Derrame.", "Nódulo de 4 mm.",
    ]);
  });
});

describe("Reformular sin alucinar", () => {
  it("acepta una reescritura fiel y rechaza cambios de hallazgo, medidas, interpretación u omisiones", async () => {
    const { reescrituraFiel } = await import("../informe-local");
    const o = "1. Lesión adrenal izquierda de 23 mm.\n2. Adenopatías hiliares bilaterales.\n3. Quiste hepático.";
    expect(reescrituraFiel(o, "1. Adenopatías hiliares bilaterales.\n2. Lesión adrenal izquierda de 23 mm.\n3. Quiste hepático.")).toBe(true);
    expect(reescrituraFiel(o, "1. Nódulo adrenal izquierdo de 23 mm.\n2. Adenopatías hiliares bilaterales.\n3. Quiste hepático.")).toBe(false);
    expect(reescrituraFiel(o, "1. Lesión adrenal izquierda de 25 mm.\n2. Adenopatías hiliares bilaterales.\n3. Quiste hepático.")).toBe(false);
    expect(reescrituraFiel(o, "1. Lesión adrenal izquierda de 23 mm, sospechosa de malignidad.\n2. Adenopatías hiliares bilaterales.\n3. Quiste hepático.")).toBe(false);
    expect(reescrituraFiel(o, "1. Lesión adrenal izquierda de 23 mm.\n2. Adenopatías hiliares bilaterales.")).toBe(false);
    expect(reescrituraFiel(o, "1. Lesión adrenal izquierda de 23 mm.\n2. Adenopatías hiliares bilaterales.", "Quiste hepático.")).toBe(true);
  });
});
