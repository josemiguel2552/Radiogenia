/**
 * Todas las herramientas de la versión instalada, por sus rutas de verdad y
 * con el modelo de verdad. Solo corre en probar-herramientas.yml
 * (HERRAMIENTAS=1, OLLAMA_URL). Los informes son inventados, así que las
 * respuestas se pueden ver en el registro.
 */
import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { DEFAULT_TEMPLATES } from "../templates";

type Ruta = { POST: (r: NextRequest) => Promise<Response> };
const RUTAS: Record<string, () => Promise<unknown>> = {
  findings: () => import("@/app/api/generate/findings/route"),
  conclusion: () => import("@/app/api/generate/conclusion/route"),
  adjust: () => import("@/app/api/generate/conclusion-adjust/route"),
  sentence: () => import("@/app/api/generate/improve-sentence/route"),
  detect: () => import("@/app/api/generate/classify/detect/route"),
  preflight: () => import("@/app/api/generate/classify/preflight/route"),
  classify: () => import("@/app/api/generate/classify/route"),
  check: () => import("@/app/api/generate/clinical-check/route"),
  bot: () => import("@/app/api/generate/template-bot/route"),
  extract: () => import("@/app/api/recommendations/extract/route"),
};
async function pedir(ruta: string, cuerpo: object): Promise<string> {
  const { POST } = (await RUTAS[ruta]()) as Ruta;
  const r = await POST(new NextRequest("http://127.0.0.1/api", { method: "POST", body: JSON.stringify(cuerpo), headers: { "Content-Type": "application/json" } }));
  return `${r.status === 200 ? "" : `[${r.status}] `}${(await r.text()).trim()}`;
}

const PULMON = {
  findings: "Pulmones: Masa espiculada de 42 mm en el lóbulo superior derecho, que no contacta con la pared torácica.\nMediastino: Adenopatía paratraqueal derecha de 16 mm. Sin adenopatías contralaterales.\nPleura: Sin derrame pleural.\nHígado: Sin lesiones focales.\nSuprarrenales: Normales.",
  conclusion: "1. Masa pulmonar de 42 mm en el lóbulo superior derecho, sospechosa de neoplasia primaria.\n2. Adenopatía paratraqueal derecha de 16 mm.",
};
const COSTAL = {
  findings: "Parénquima pulmonar: Masa de 47 mm en el lóbulo inferior izquierdo con infiltración vascular y bronquial periférica, adenopatías hiliares y mediastínicas izquierdas, lesión lítica en el séptimo arco costal izquierdo, nódulo suprarrenal derecho de 18 mm y lesión hepática indeterminada de 14 mm en el segmento 4.\nPleura y diafragma: Mínimo derrame pleural derecho.\nRiñones: Sin hidronefrosis.",
  conclusion: "1. Masa de 47 mm en el lóbulo inferior izquierdo con infiltración vascular y bronquial periférica, adenopatías hiliares y mediastínicas izquierdas, lesión lítica en el séptimo arco costal izquierdo, nódulo suprarrenal derecho de 18 mm y lesión hepática indeterminada de 14 mm en el segmento 4.",
};
const PARED = {
  findings: "Lungs: A 45 mm right upper lobe mass invading the chest wall. Right hilar lymph node of 14 mm.\nAdrenals: Normal.\nLiver: No focal lesions.",
  conclusion: "1. Right upper lobe lung mass of 45 mm with chest wall invasion and right hilar adenopathy.",
};
const TIROIDES = {
  findings: "Lóbulo tiroideo derecho: Nódulo sólido hipoecoico de 18 mm, más alto que ancho, de bordes lobulados, con microcalcificaciones.\nLóbulo tiroideo izquierdo: Normal.\nGanglios cervicales: Sin adenopatías.",
  conclusion: "1. Nódulo tiroideo derecho sólido e hipoecoico de 18 mm con microcalcificaciones.",
};
const RINON = {
  findings: "Hígado: Normal.\nRiñones: Quiste renal izquierdo de 35 mm con pared gruesa e irregular de 5 mm que realza, sin nódulos murales. Sin hidronefrosis.\nVejiga: Normal.",
  conclusion: "1. Quiste renal izquierdo complejo de 35 mm con pared gruesa que realza.",
};
const HIGADO = {
  findings: "Hígado: Cirrótico. Lesión de 22 mm en el segmento VIII con hiperrealce arterial no periférico y lavado en fase portal. Vena porta permeable.\nBazo: Esplenomegalia de 15 cm.",
  conclusion: "1. Lesión hepática de 22 mm en el segmento VIII con hiperrealce arterial y lavado, en hígado cirrótico.",
};
const MAMA = {
  findings: "Mama derecha: Masa irregular espiculada de 24 mm en el cuadrante superoexterno. Piel y complejo areola-pezón conservados.\nAxila: Dos adenopatías axilares derechas de 14 mm.\nHueso: Lesión lítica en el cuarto arco costal derecho.\nHígado: Lesión indeterminada de 9 mm.",
  conclusion: "1. Masa de 24 mm en la mama derecha sugestiva de carcinoma.\n2. Adenopatías axilares derechas.\n3. Lesión lítica en el cuarto arco costal derecho.",
};
const RENAL = {
  findings: "Kidneys: A 52 mm solid enhancing mass in the right kidney, confined to the kidney. The renal vein is patent.\nAdrenals: Indeterminate 12 mm left adrenal nodule.\nLymph nodes: No lymphadenopathy.\nLungs: Clear.",
  conclusion: "1. Right renal mass of 52 mm suspicious for renal cell carcinoma.\n2. Indeterminate left adrenal nodule.",
};
const HIGADO15 = {
  findings: "Hígado: Cirrótico. Lesión de 15 mm en el segmento VI con hiperrealce arterial no periférico y lavado en fase portal. Sin cápsula.\nBazo: Normal.",
  conclusion: "1. Lesión hepática de 15 mm en el segmento VI con hiperrealce arterial y lavado, en hígado cirrótico.",
};
const COLON = {
  findings: "Colon: Colon sigmoid wall thickening with a 5 cm mass extending through the muscularis into the pericolic fat.\nLymph nodes: Two enlarged pericolic lymph nodes up to 12 mm.\nLiver: Three hypodense liver metastases, the largest 24 mm.",
  conclusion: "1. Sigmoid colon mass with pericolic fat invasion, two pericolic lymph nodes and liver metastases.",
};
const NORMAL = { findings: "Hígado: Normal.\nVesícula biliar: Sin litiasis.\nRiñones: Sin hidronefrosis.", conclusion: "1. Estudio sin hallazgos patológicos significativos." };
const TEP = {
  findings: "Arterias pulmonares: Defectos de repleción en ambas arterias pulmonares principales.\nPulmones: Sin consolidaciones.\nPleura: Mínimo derrame pleural derecho.",
  conclusion: "1. Tromboembolismo pulmonar agudo bilateral de localización central.",
};
const DIVERT = {
  findings: "Colon: Engrosamiento mural del sigma con divertículos y trabeculación de la grasa adyacente.\nRiñones: Sin hidronefrosis.",
  conclusion: "1. Diverticulitis aguda de sigma.",
};
const PANC = {
  findings: "Pâncreas: Aumentado de volume, com edema peripancreático difuso.\nVesícula biliar: Cálculos.\nRins: Normais.",
  conclusion: "1. Pancreatite aguda.",
};

const CONCLUSION = "1. Quiste renal simple izquierdo de 30 mm.\n2. Tromboembolismo pulmonar en arterias lobares derechas.\n3. Nódulo pulmonar de 7 mm en el lóbulo superior izquierdo.\n4. Hernia de hiato pequeña.";
const LISTA = DEFAULT_TEMPLATES.map((t) => `- [PLANTILLA] ${t.title}: campos=${[...t.template.matchAll(/\*\*([^*\n]+?)\*\*\s*:/g)].map((m) => m[1]).join(", ")}`).join("\n");

const PRUEBAS: { n: string; ruta: string; cuerpo: object; bien: RegExp[]; mal?: RegExp[] }[] = [
  { n: "clasificar pulmón", ruta: "classify", cuerpo: { ...PULMON, language: "es" }, bien: [/T2b/, /N2/, /IIIA/], mal: [/Fleischner/i] },
  { n: "clasificar pulmón con lesión costal", ruta: "classify", cuerpo: { ...COSTAL, language: "es", systems: ["TNM"] }, bien: [/T2b/, /N2/, /M1c2[^\n]*costal[^\n]*suprarrenal/, /IVB/], mal: [/T3|T4/] },
  { n: "clasificar pulmón con pared (en)", ruta: "classify", cuerpo: { ...PARED, language: "en", systems: ["TNM"] }, bien: [/T3/, /N1/, /M0/, /IIIA/] },
  { n: "clasificar tiroides", ruta: "classify", cuerpo: { ...TIROIDES, language: "es", systems: ["TI-RADS"] }, bien: [/TR5 — 12 puntos/, /PAAF indicada/] },
  { n: "clasificar mama con lesión costal", ruta: "classify", cuerpo: { ...MAMA, language: "es", systems: ["TNM"] }, bien: [/T2/, /N1/, /M1[^\n]*costal/, /estadio IV\b/], mal: [/T4/] },
  { n: "clasificar riñón con nódulo suprarrenal (en)", ruta: "classify", cuerpo: { ...RENAL, language: "en", systems: ["TNM"] }, bien: [/T1b/, /N0/, /M0/, /stage I\b/], mal: [/T4|M1|RADS/] },
  { n: "clasificar hígado de 15 mm", ruta: "classify", cuerpo: { ...HIGADO15, language: "es", systems: ["LI-RADS"] }, bien: [/LR-5/] },
  { n: "clasificar riñón", ruta: "classify", cuerpo: { ...RINON, language: "es" }, bien: [/Bosniak[^\n]*\bIII\b/i] },
  { n: "clasificar hígado", ruta: "classify", cuerpo: { ...HIGADO, language: "es" }, bien: [/LR-5/] },
  { n: "clasificar colon (en)", ruta: "classify", cuerpo: { ...COLON, language: "en" }, bien: [/T3/, /N1b/, /M1a/, /IVA/], mal: [/LI-RADS/] },
  { n: "clasificar normal", ruta: "classify", cuerpo: { ...NORMAL, language: "es" }, bien: [/null/] },
  { n: "sistemas pulmón", ruta: "detect", cuerpo: { ...PULMON, language: "es" }, bien: [/TNM/], mal: [/RADS|Bosniak|Fisher/] },
  { n: "sistemas hígado", ruta: "detect", cuerpo: { ...HIGADO, language: "es" }, bien: [/LI-RADS/] },
  { n: "sistemas normal", ruta: "detect", cuerpo: { ...NORMAL, language: "es" }, bien: [/"systems":\[\]/] },
  { n: "preguntas hígado", ruta: "preflight", cuerpo: { ...HIGADO, language: "es", systems: ["LI-RADS"] }, bien: [/"questions":\[/] },
  { n: "revisar TEP", ruta: "check", cuerpo: { ...TEP, language: "es" }, bien: [/"label":"(No|Não)"/, /ventr[ií]culo|cavidades derechas|VD|septo|tabique|infarto|tronco/i], mal: [/"suggestions":\[\]/] },
  { n: "revisar diverticulitis", ruta: "check", cuerpo: { ...DIVERT, language: "es" }, bien: [/"label":"(No|Não)"/, /absceso|perforaci|neumoperitoneo|f[ií]stula/i], mal: [/"suggestions":\[\]|\d ?mm/] },
  { n: "revisar pancreatitis (pt)", ruta: "check", cuerpo: { ...PANC, language: "pt" }, bien: [/"label":"(No|Não)"/, /necros|cole[cç]|tromb|pseudo/i], mal: [/"suggestions":\[\]/] },
  { n: "revisar normal", ruta: "check", cuerpo: { ...NORMAL, language: "es" }, bien: [/"suggestions":\[\]/] },
  { n: "ajustar relevancia", ruta: "adjust", cuerpo: { conclusionText: CONCLUSION, outputLanguage: "es", instruction: "Reordena los puntos de mayor a menor relevancia clínica: primero lo que más cambia el manejo o el pronóstico del paciente; después lo importante pero estable; al final lo incidental. No cambies el contenido ni la redacción de cada punto." }, bien: [/^1\. Tromboembolismo[^\n]*\n2\./, /30 mm/, /7 mm/, /[Hh]ernia/] },
  { n: "ajustar un punto", ruta: "adjust", cuerpo: { conclusionText: CONCLUSION, outputLanguage: "es", instruction: "Resume toda la conclusión en un único punto: una o dos frases que integren todos los hallazgos, empezando por el más relevante clínicamente, con una redacción clara y fluida. No omitas ningún hallazgo, no añadas nada que no esté y conserva medidas y localizaciones. Devuelve solo ese punto, sin numerar." }, bien: [/^(1\. )?[^\n]+$/, /[Tt]romboembolismo/] },
  { n: "mejorar frase", ruta: "sentence", cuerpo: { sentence: "se aprecia que se observa un nodulo de 7 mm que está en el lobulo superior izquierdo que no tiene calcio", outputLanguage: "es" }, bien: [/7 mm/, /izquierdo/, /\b(sin|no)\b/i], mal: [/se aprecia que se observa/] },
  { n: "plantillas", ruta: "bot", cuerpo: { language: "es", templates: LISTA, messages: [{ role: "user", content: "Quiero una plantilla de ecografía de tiroides" }] }, bien: [/tiroid/i], mal: [/^\[\d/] },
  { n: "extraer recomendaciones", ruta: "extract", cuerpo: { language: "es", text: "Nódulos sólidos menores de 6 mm en pacientes de bajo riesgo: no requieren seguimiento. Nódulos sólidos de 6 a 8 mm en pacientes de bajo riesgo: TC de control a los 6-12 meses. Nódulos sólidos mayores de 8 mm: considerar TC a los 3 meses, PET-TC o biopsia." }, bien: [/6-12 meses/, /3 meses/] },
  { n: "RECIST seguimiento", ruta: "findings", cuerpo: { dictation: "Lesión diana pulmonar lóbulo superior derecho 20 mm, antes 30. Lesión diana hepática segmento VI 15 mm, antes 25. Suma basal 55 mm, nadir 55 mm. Sin lesiones nuevas. Lesión no diana ósea L3 estable.", template: "", templateName: "TC RECIST 1.1", outputLanguage: "es", recistConfig: { isBaseline: false } }, bien: [/Actual 35 mm/, /-36,4/, /1\.1: PR\./], mal: [/202\d|contraste/] },
  { n: "RM cardíaca", ruta: "findings", cuerpo: { dictation: "Varón 80 kg, 175 cm, frecuencia 70. Ventrículo izquierdo volumen telediastólico 200 ml, telesistólico 120 ml. Hipocinesia inferolateral. Ventrículo derecho normal. Realce tardío subendocárdico inferolateral. No hay derrame pericárdico.", template: "", templateName: "RM cardíaca", outputLanguage: "es", cardiacTechniques: ["contrast"] }, bien: [/80\s*ml/, /40\s*%/, /subendoc/i, /[Hh]ipocinesia/], mal: [/___/] },
  { n: "RECIST seguimiento libre", ruta: "findings", cuerpo: { dictation: "Adenocarcinoma de colon en tratamiento. Nódulo hepático del segmento VII de 3,2 cm, en el basal medía 20 mm y en el previo 18 mm. Adenopatía retroperitoneal de 21 mm de eje corto, basal 16 y previa 14 mm. Nódulo pulmonar nuevo de 9 mm en el lóbulo inferior izquierdo. Metástasis óseas múltiples sin cambios. Riñones normales.", template: "", templateName: "TC RECIST 1.1", outputLanguage: "es", recistConfig: { isBaseline: false } }, bien: [/Actual 53 mm/, /Basal 36 mm/, /1\.1: PD/, /Nuevas|nuevas/, /Riñones normales/] },
  { n: "RECIST basal (en)", ruta: "findings", cuerpo: { dictation: "Target lesion right upper lobe mass 45 mm. Target lesion left adrenal nodule 22 mm. Non-target lesion: small pleural effusion. Mild emphysema.", template: "", templateName: "CT RECIST 1.1", outputLanguage: "en", recistConfig: { isBaseline: true } }, bien: [/67 mm/, /emphysema/, /pleural/], mal: [/Overall/] },
  ...(["detailed", "concise"] as const).map((conclusionStyle) => ({
    n: `conclusión ${conclusionStyle}`, ruta: "conclusion",
    cuerpo: { findingsText: PULMON.findings, outputLanguage: "es", conclusionStyle, clinicalInfo: "", rawDictation: "Masa espiculada de 42 mm en el lóbulo superior derecho que no contacta con la pared torácica. Adenopatía paratraqueal derecha de 16 mm. Quiste renal simple de 20 mm. No hay derrame pleural." },
    bien: [/^1\.[^\n]*(42 mm|superior derecho)/, /16 mm|paratraqueal/],
  })),
  { n: "conclusión sin dictado", ruta: "conclusion", cuerpo: { findingsText: HIGADO.findings, outputLanguage: "es", clinicalInfo: "" }, bien: [/22 mm/, /cirr/i] },
];

describe.skipIf(!process.env.HERRAMIENTAS)("herramientas con el modelo", () => {
  it.each((process.env.HERRAMIENTAS || "").split(",").map(Number))("ajuste %s", async (escala) => {
    await fetch(`${process.env.OLLAMA_URL}/lora-adapters`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify([{ id: 0, scale: escala }]) }).catch(() => {});
    let ok = 0;
    for (const p of PRUEBAS) {
      const t = Date.now();
      const r = await pedir(p.ruta, p.cuerpo).catch((e) => `[EXCEPCIÓN] ${e}`);
      const fallos = [...p.bien.filter((re) => !re.test(r)).map((re) => `falta ${re}`), ...(p.mal ?? []).filter((re) => re.test(r)).map((re) => `sobra ${re}`)];
      if (!fallos.length) ok++;
      console.log(`\n### [ajuste ${escala}] ${p.n} · ${((Date.now() - t) / 1000).toFixed(0)} s · ${fallos.length ? `REVISAR: ${fallos.join("; ")}` : "OK"}\n${r.slice(0, 2500)}`);
    }
    console.log(`\n=== ajuste ${escala}: ${ok}/${PRUEBAS.length}`);
    expect(ok).toBeGreaterThan(0);
  });
});
