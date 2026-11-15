import { describe, it, expect } from "vitest";
import { DEFAULT_TEMPLATES } from "../templates";
import { hallazgos, hallazgosLocales, secciones } from "../informe-local";
import {
  decidirSeccion, leerColocacion, expandirAbreviaturas, leerConclusion, promptConclusion, leerNumeros, montarConclusion, montarNarrativo, promptColocar,
} from "../informe-ia-local";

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
const secs = secciones(plantilla, "es");
const idx = (re: RegExp) => secs.findIndex((s) => re.test(s.etiqueta)) + 1;
const linea = (t: string, re: RegExp) => t.split("\n").find((l) => re.test(l)) || "";

describe("lectura de respuestas", () => {
  it("colocación tolera formatos y descarta basura", () => {
    const m = leerColocacion("<think></think>\n1=3\n2: 4\n3 -> 99\nfoo\n1=5", 3, 10);
    expect([...m]).toEqual([[0, 2], [1, 3]]);
  });
  it("números sin repetidos ni fuera de rango", () => {
    expect(leerNumeros("7, 8, 1, 7, 42", 9)).toEqual([6, 7, 0]);
  });
  it("el prompt lleva frases y secciones numeradas", () => {
    const p = promptColocar(["a", "b"], secs.slice(0, 2));
    expect(p.user).toMatch(/SECCIONES:\n1\. .*\n2\. /);
    expect(p.user).toMatch(/FRASES:\n1\. a\n2\. b/);
  });
});

describe("la IA decide, la anatomía corrige lo evidente", () => {
  it("una IA que se equivoca como la de 4B no descoloca el informe", () => {
    const hs = hallazgos(D);
    // Lo que hizo el modelo de 4B: hiliares a "Cráneo y senos", nódulos a "Partes blandas cervicales"…
    const malo = new Map<number, number>([
      [6, idx(/senos paranasales/i) - 1],
      [2, idx(/cervicales/i) - 1],
      [4, idx(/pericardio/i) - 1],
    ]);
    const out = hallazgosLocales({
      plantilla, dictado: D, modo: "dictation_only", lang: "es", modalidad: "CT",
      colocar: (h, ss) => decidirSeccion(h, ss, malo.get(h.idx)),
    });
    expect(hs).toHaveLength(9);
    expect(linea(out, /mediastino/i)).toMatch(/Adenopatías hiliares/);
    expect(linea(out, /senos/i)).not.toMatch(/Adenopatías/);
    expect(linea(out, /par[ée]nquima pulmonar/i)).toMatch(/No se identifican nódulos pulmonares/);
    expect(linea(out, /supratentorial/i)).toMatch(/intracraneal/);
    // Cada frase, una sola vez.
    for (const f of hs) expect(out.split(f.texto.replace(/\.$/, "")).length - 1).toBe(1);
  });
  it("respeta a la IA cuando no contradice la anatomía", () => {
    const h = hallazgos("Colectomía subtotal estable.")[0];
    const otro = secs.findIndex((s) => /peritoneo/i.test(s.etiqueta));
    // Peritoneo no es intestino: corrige.
    expect(decidirSeccion(h, secs, otro)?.etiqueta).toMatch(/est[óo]mago|intestino/i);
    const sinOrgano = hallazgos("Cambios postquirúrgicos.")[0];
    expect(decidirSeccion(sinOrgano, secs, otro)?.etiqueta).toMatch(/peritoneo/i);
  });
});

describe("conclusión y narrativo", () => {
  const TEP = [
    "Nódulo pulmonar de 8 mm en el segmento superior del lóbulo inferior derecho.",
    "Pequeño derrame pleural izquierdo.",
    "Adenopatías hiliares bilaterales.",
    "Pequeña consolidación basal derecha.",
    "Defecto de repleción en rama lobar superior derecha sospechosa de tromboembolismo pulmonar agudo.",
    "Signos de sobrecarga de cavidades derechas.",
    "Adenopatías supraclaviculares izquierdas.",
    "Calcificaciones coronarias severas",
  ].join("\n");
  it("agrupa y resume lo que redacta bien la IA", () => {
    const r = "<think></think>\n[5,6] Defecto de repleción en rama lobar superior derecha sospechoso de tromboembolismo pulmonar agudo, con signos de sobrecarga de cavidades derechas.\n" +
      "[3,7] Adenopatías hiliares bilaterales y supraclaviculares izquierdas.\n[1] Nódulo pulmonar de 8 mm en el lóbulo inferior derecho.";
    const c = montarConclusion(TEP, leerConclusion(r, 8), "es")!.split("\n");
    expect(c).toEqual([
      "1. Defecto de repleción en rama lobar superior derecha sospechoso de tromboembolismo pulmonar agudo, con signos de sobrecarga de cavidades derechas.",
      "2. Adenopatías hiliares bilaterales y supraclaviculares izquierdas.",
      "3. Nódulo pulmonar de 8 mm en el lóbulo inferior derecho.",
    ]);
  });
  it("si un punto inventa o cambia medidas, va lo dictado", () => {
    const r = "[1] Nódulo pulmonar de 12 mm sospechoso de malignidad.\n[3,7] Adenopatías hiliares y supraclaviculares, probable linfoma.";
    const c = montarConclusion(TEP, leerConclusion(r, 8), "es")!.split("\n");
    // La IA se dejó el TEP: va el primero, delante de lo que sí eligió.
    expect(c[0]).toMatch(/^1\. Defecto de repleción/);
    expect(c[1]).toBe("2. Nódulo pulmonar de 8 mm en el segmento superior del lóbulo inferior derecho.");
    expect(c[2]).toBe("3. Adenopatías hiliares bilaterales y supraclaviculares izquierdas.");
    expect(c.join(" ")).not.toMatch(/malignidad|linfoma/);
  });
  it("lo grave olvidado se añade; sin respuesta, null", () => {
    const pat = hallazgos(D).filter((h) => !h.normal);
    const i = pat.findIndex((h) => /consolidacion/.test(h.texto));
    const c = montarConclusion(D, [{ grupo: [i], texto: "Pequeña consolidación pulmonar en el lóbulo superior derecho." }], "es")!;
    expect(c).toMatch(/^1\. Adenopatías hiliares derechas\./);
    expect(montarConclusion(D, [], "es")).toBeNull();
  });
  it("narrativo: todas las frases, nada se pierde", () => {
    const n = montarNarrativo(D, [6, 7])!.split("\n");
    expect(n[0]).toMatch(/^Adenopatías hiliares/);
    expect(n).toHaveLength(9);
  });
});

describe("angioTC pulmonar real", () => {
  it("sobrecarga derecha a corazón y supraclaviculares a ganglios", () => {
    const pl = DEFAULT_TEMPLATES.find((t) => t.title === "AngioTC pulmonar")!.template;
    const out = hallazgosLocales({ plantilla: pl, dictado: "Signos de sobrecarga de cavidades derechas.\nAdenopatías supraclaviculares izquierdas.", modo: "dictation_only", lang: "es", modalidad: "CT" });
    expect(out).not.toMatch(/Otros hallazgos/);
    expect(linea(out, /coraz/i)).toMatch(/sobrecarga/);
  });
});

describe("prompt de conclusión", () => {
  it("lleva ejemplos y etiqueta cada hallazgo con su importancia", () => {
    const p = promptConclusion([
      "Defecto de repleción en rama lobar superior derecha sospechosa de tromboembolismo pulmonar agudo.",
      "Signos de sobrecarga de cavidades derechas.",
      "Calcificaciones coronarias severas",
    ]);
    expect(p.system).toMatch(/EJEMPLO 1[\s\S]*EJEMPLO 3/);
    expect(p.user).toMatch(/1\. Defecto[^\n]*\[grave\]/);
    expect(p.user).toMatch(/2\. Signos[^\n]*\[relevante\]/);
    expect(p.user).toMatch(/3\. Calcificaciones[^\n]*\[incidental\]/);
  });
  it("los ejemplos pasan la comprobación de fidelidad", () => {
    // Si los ejemplos que imitará el modelo no pasasen el filtro, el
    // filtro tiraría justo las conclusiones que queremos.
    const ej = promptConclusion(["x"]).system.split("EJEMPLO ").slice(1);
    for (const e of ej) {
      const [h, c] = e.split("CONCLUSIÓN:");
      const frases = h.split("\n").filter((l) => /^\d+\. /.test(l)).map((l) => l.replace(/^\d+\. /, "").replace(/ \[\w+\]$/, ""));
      const dictado = frases.join("\n");
      const out = montarConclusion(dictado, leerConclusion(c, frases.length), "es")!;
      const esperado = c.trim().split("\n").map((l, i) => `${i + 1}. ${l.replace(/^\[[\d,]+\] /, "")}`);
      expect(out.split("\n").slice(0, esperado.length)).toEqual(esperado);
    }
  });
});

describe("Editar (IA): las frases elegidas, todas y sin inventar", () => {
  const elegidas = "Adenopatías hiliares bilaterales.\nPequeño derrame pleural izquierdo.\nCalcificaciones coronarias severas";
  it("no omite ninguna aunque la IA lo intente", () => {
    const r = "[1] Adenopatías hiliares bilaterales sugestivas de sarcoidosis.";
    const c = montarConclusion(elegidas, leerConclusion(r, 3), "es", true)!.split("\n");
    expect(c).toEqual([
      "1. Adenopatías hiliares bilaterales.",
      "2. Pequeño derrame pleural izquierdo.",
      "3. Calcificaciones coronarias severas.",
    ]);
  });
  it("acepta abreviaturas habituales: TEP, LID", () => {
    const TEP = "Nódulo pulmonar de 8 mm en el segmento superior del lóbulo inferior derecho.\nPequeño derrame pleural izquierdo.\nAdenopatías hiliares bilaterales.\nPequeña consolidación basal derecha.\nDefecto de repleción en rama lobar superior derecha sospechosa de tromboembolismo pulmonar agudo.\nSignos de sobrecarga de cavidades derechas.\nAdenopatías supraclaviculares izquierdas.\nCalcificaciones coronarias severas";
    const r = "[5,6] TEP agudo en rama lobar superior derecha con signos de sobrecarga de cavidades derechas.\n[3,7] Adenopatías hiliares bilaterales y supraclaviculares izquierdas.\n[1] Nódulo de 8 mm en el LID.";
    const c = montarConclusion(TEP, leerConclusion(r, 8), "es")!.split("\n");
    expect(c[0]).toBe("1. TEP agudo en rama lobar superior derecha con signos de sobrecarga de cavidades derechas.");
    expect(c[2]).toBe("3. Nódulo de 8 mm en el LID.");
  });
  it("el prompt avisa de que van todas", () => {
    expect(promptConclusion(["a"], true).system).toMatch(/TODOS deben aparecer/);
    expect(promptConclusion(["a"]).system).not.toMatch(/TODOS deben aparecer/);
  });
});

describe("sin IA también se agrupa lo evidente", () => {
  it("adenopatías de varias regiones en un punto", async () => {
    const { conclusionLocal } = await import("../informe-local");
    const c = conclusionLocal("Adenopatías hiliares bilaterales.\nAdenopatías axilares izquierdas.\nFractura de 8º arco costal derecho.", "es");
    expect(c.split("\n")).toEqual([
      "1. Adenopatías hiliares bilaterales y axilares izquierdas.",
      "2. Fractura de 8º arco costal derecho.",
    ]);
  });
  it("expande abreviaturas solo para comprobar", () => {
    expect(expandirAbreviaturas("TEP en LSD")).toBe("tromboembolismo pulmonar en lóbulo superior derecho");
  });
});

describe("prompt compacto para el modelo ajustado", () => {
  it("mismas reglas y formato, sin los ejemplos", () => {
    const largo = promptConclusion(["Nódulo de 8 mm.", "Quiste renal."]);
    const corto = promptConclusion(["Nódulo de 8 mm.", "Quiste renal."], false, true);
    expect(corto.system).not.toMatch(/EJEMPLO/);
    expect(corto.system.length).toBeLessThan(largo.system.length / 3);
    expect(corto.user).toBe(largo.user);
  });
});

describe("ordenCanonico", () => {
  it("da la misma pregunta con los hallazgos en cualquier orden", async () => {
    const { ordenCanonico, promptConclusion } = await import("../informe-ia-local");
    const a = ["Quiste renal simple de 1 cm.", "Tromboembolismo pulmonar en arteria lobar inferior derecha.", "Cambios degenerativos de la columna."];
    const b = [a[2], a[0], a[1]];
    const pa = promptConclusion(ordenCanonico(a).map((i) => a[i]), false, true).user;
    const pb = promptConclusion(ordenCanonico(b).map((i) => b[i]), false, true).user;
    expect(pa).toBe(pb);
    expect(ordenCanonico(a)[0]).toBe(1);
  });
  it("devuelve los grupos a la numeración original", async () => {
    const { deshacerOrden } = await import("../informe-ia-local");
    expect(deshacerOrden([{ grupo: [0, 2], texto: "x" }], [1, 2, 0])).toEqual([{ grupo: [1, 0], texto: "x" }]);
  });
});
