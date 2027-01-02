import { describe, expect, it } from "vitest";
import { corregirPulmon, estadioPulmon, sinTNM } from "../tnm-pulmon";

const MODELO = "- TNM de pulmón: estadio IVB\n  T3: > 5–7 cm, o invasión de pared torácica — Masa pulmonar de 47 mm\n  N2: ipsilaterales — adenopatías mediastínicas\n  M1c: múltiples — nódulo suprarrenal y lesión hepática";
const CASO = "Parénquima pulmonar: Masa de 47 mm en el lóbulo inferior izquierdo con infiltración vascular y bronquial periférica, adenopatías hiliares y mediastínicas izquierdas, lesión lítica en el séptimo arco costal izquierdo, nódulo suprarrenal derecho de 18 mm y lesión hepática indeterminada de 14 mm en el segmento 4.\nPleura y diafragma: Mínimo derrame pleural derecho.";
const m0 = (t = "T1a") => `- TNM de pulmón: estadio IA\n  ${t}: x — Masa\n  N0: no\n  M0: no`;
const T = (informe: string, modelo = m0()) => /^\s*(T\d[a-c]?)/m.exec(corregirPulmon(modelo, informe))![1];
const M = (informe: string, modelo = m0()) => /^\s*(M\d[a-c]?\d?)/m.exec(corregirPulmon(modelo, informe))![1];

describe("TNM de pulmón", () => {
  it("una lesión lítica costal aparte es metástasis, no invasión de la pared", () => {
    const r = corregirPulmon(MODELO, `${CASO}\n1. ${CASO.split(": ")[1]}`);
    expect(r).toMatch(/T2b: > 4–5 cm — Masa de 47 mm/);
    expect(r).toMatch(/M1c2:.*lesión lítica en el séptimo arco costal izquierdo; nódulo suprarrenal derecho de 18 mm\. Por caracterizar, no contada: lesión hepática indeterminada/);
    expect(r).toMatch(/estadio IVB/);
    expect(r).not.toMatch(/T3|pared/);
  });
  it.each([
    ["Masa pulmonar de 47 mm que invade la pared torácica.", "T3"],
    ["Masa pulmonar de 47 mm que no invade la pared torácica.", "T2b"],
    ["Masa pulmonar de 47 mm sin signos de invasión de la pared torácica ni del mediastino.", "T2b"],
    ["Masa pulmonar de 47 mm que infiltra la pared torácica, el pericardio y el mediastino.", "T4"],
    ["Masa pulmonar de 47 mm con destrucción del tercer arco costal.", "T3"],
    ["Masa pulmonar de 47 mm en contacto con la pared torácica.", "T2b"],
    ["Masa pulmonar de 25 mm que invade la pleura visceral.", "T2a"],
    ["Masa pulmonar de 47 x 62 mm.", "T3"],
    ["Masa pulmonar de 4,7 cm, previa de 60 mm.", "T2b"],
    ["Masa pulmonar de 47 mm. Nódulo satélite de 6 mm en el mismo lóbulo.", "T3"],
    ["Masa pulmonar de 47 mm con atelectasia laminar basal.", "T2b"],
    ["Masa pulmonar de 47 mm. Masa renal de 90 mm que invade la vena cava.", "T2b"],
    ["A 47 mm lung mass in the right upper lobe invading the chest wall.", "T3"],
    ["A 47 mm lung mass in the right upper lobe, a fourth rib lytic lesion and an adrenal nodule.", "T2b"],
  ])("%s → %s", (informe, t) => expect(T(informe)).toBe(t));
  it.each([
    ["Masa pulmonar de 47 mm. Metástasis hepática única de 20 mm.", "M1b"],
    ["Masa pulmonar de 47 mm con metástasis hepáticas múltiples.", "M1c1"],
    ["Masa pulmonar de 47 mm con metástasis hepáticas, óseas y suprarrenales.", "M1c2"],
    ["Masa pulmonar de 47 mm. Sin metástasis hepáticas ni óseas.", "M0"],
    ["Masa pulmonar de 47 mm. Quiste hepático simple. Nódulo suprarrenal de 10 mm.", "M0"],
    ["Masa pulmonar de 47 mm. Lesión hepática indeterminada de 12 mm.", "M0"],
    ["Masa pulmonar de 47 mm. Fractura costal antigua.", "M0"],
  ])("%s → %s", (informe, m) => expect(M(informe)).toBe(m));
  it("estadios de la 9.ª edición", () => {
    expect([["T1a", "N1"], ["T1b", "N2a"], ["T2a", "N2b"], ["T3", "N2a"], ["T4", "N2"], ["T2b", "N0"]].map(([t, n]) => estadioPulmon(t, n, "M0"))).toEqual(["IIA", "IIB", "IIIB", "IIIA", "IIIB", "IIA"]);
    expect(estadioPulmon("T2b", "N2", "M0")).toBe("IIIA (N2a) / IIIB (N2b)");
  });
  it("un TNM aplicado antes se quita de la conclusión", () => {
    expect(sinTNM(`1. Masa pulmonar.\n2. Ascitis.\n\n${MODELO}`)).toBe("1. Masa pulmonar.\n2. Ascitis.");
    expect(sinTNM("1. Masa pulmonar.\n2. BI-RADS 2.")).toBe("1. Masa pulmonar.\n2. BI-RADS 2.");
  });
});
