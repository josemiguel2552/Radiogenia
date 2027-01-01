/**
 * Mide "Corregir errores" con el modelo de verdad. Solo corre en
 * probar-correccion.yml (CORRECCION_URL). Los dictados son inventados y sus
 * resultados se pueden ver en el registro.
 * Cada error se escribe {mal|bien}.
 */
import { describe, expect, it } from "vitest";
import { aplicarCorreccion, aplicarElecciones, cambioClaro, corregirDictado, juntarDudas, promptCorreccionIA, promptElegir, sospechosas, type Duda, type Veredicto } from "../correccion-dictado";
import { elegirLocal } from "../ia-local-llamada";
import { type Caso, CONTEXTO, CONTEXTO2, CONTEXTO3, CONTEXTO4, LIMPIOS, LIMPIOS2, LIMPIOS3, CONTEXTO5, LIMPIOS4, LIMPIOS5 } from "./correccion-casos";

const URL_MODELO = process.env.CORRECCION_URL;
const CASOS: [string, string, string][] = [
  ["es", "TC", "{Ígado|Hígado} de tamaño normal con {esteatocis|esteatosis} difusa. {Besícula|Vesícula} con litiasis de 8 mm. Páncreas sin {alteraciónes|alteraciones}. Bazo {omogéneo|homogéneo}."],
  ["es", "TC", "Nódulo {pulmonal|pulmonar} de 6 mm en el {lóbulo medio derecha|lóbulo medio derecho}. Derrame {pleurar|pleural} izquierdo. No se observan {adenopatillas|adenopatías} mediastínicas. {Cardio mejilla|Cardiomegalia} leve."],
  ["es", "RM", "Protrusión {discar|discal} L4-L5 que contacta con la {raid|raíz} L5 izquierda. {Estenocis|Estenosis} de canal moderada. {Cono medular|Cono medular} de señal normal. Cambios {de generativos|degenerativos} facetarios."],
  ["es", "RM", "Rotura del {ligamiento|ligamento} cruzado anterior. Menisco {ínter no|interno} con rotura del cuerno posterior. Derrame {articulado|articular} moderado. {Edima|Edema} óseo en el cóndilo femoral externo."],
  ["es", "Ecografía", "Riñón derecho con {ectacia|ectasia} pielocalicial grado II. Cálculo {obstructibo|obstructivo} de 7 mm en el {uréter dista|uréter distal}. {Vegija|Vejiga} poco distendida. No hay líquido libre."],
  ["es", "TC", "{Divertículos sis|Diverticulosis} de colon izquierdo sin signos de {diverticulites|diverticulitis}. {Apéndise|Apéndice} normal. Pequeña hernia {iliar|hiatal}. Aorta {abdominar|abdominal} de 21 mm."],
  ["es", "TC", "No se observa hemorragia {intra craneal|intracraneal}. {Sistema ventricula|Sistema ventricular} de tamaño normal. Línea media {sentrada|centrada}. Hipodensidad de la sustancia blanca {peri ventricular|periventricular}. {Zenos|Senos} paranasales libres."],
  // Sin errores: no hay que tocar nada.
  ["es", "TC", "Hígado de tamaño normal, sin lesiones focales. Vía biliar no dilatada. Nódulo suprarrenal izquierdo de 14 mm. Riñones sin hidronefrosis. Sin adenopatías retroperitoneales."],
  ["en", "CT", "The {lever|liver} is normal in size. There is a 9 mm {stown|stone} in the {gall bladder|gallbladder}. No {bile dock|bile duct} dilatation. Small {higher tall|hiatal} hernia. Mild {spondy lotic|spondylotic} changes."],
  ["en", "CT", "{Ground last|Ground-glass} opacities in both lower lobes. Small right {plural|pleural} effusion. No {new mothorax|pneumothorax}. Enlarged {high lar|hilar} lymph nodes measuring up to 14 mm. The heart {are|is} normal in size."],
  ["en", "MRI", "There is a disc {bold|bulge} at L4-L5 with mild {cannel|canal} stenosis. No {court|cord} signal abnormality. Right {for aminal|foraminal} narrowing at L5-S1. Normal {vertical|vertebral} body heights."],
  ["pt", "TC", "{Figado|Fígado} de dimensões normais. {Visícula|Vesícula} biliar sem cálculos. Nódulo {pulmorar|pulmonar} de 7 mm no lobo superior direito. Sem derrame {pleurau|pleural}. Rins sem {idronefrose|hidronefrose}."],
];
// Escritos después de ajustar el método, para no medirlo solo con los de arriba.
const NUEVOS: [string, string, string][] = [
  ["es", "TC", "{Trombo embolio|Tromboembolismo} pulmonar en arterias {segmentares|segmentarias} derechas. {Bronco grama|Broncograma} aéreo en el lóbulo inferior izquierdo. {Trakea|Tráquea} centrada. Cayado {aórtica|aórtico} de 34 mm."],
  ["es", "RM", "Lesión {iper intensa|hiperintensa} en T2 en el {lóbulo temporar|lóbulo temporal} izquierdo de 22 mm con {real se|realce} en anillo. {Hipófosis|Hipófisis} de tamaño normal. {Cere velo|Cerebelo} sin lesiones."],
  ["es", "TC", "{Fratura|Fractura} no desplazada de la {rama isquio pubiana|rama isquiopubiana} derecha. {Artro sis|Artrosis} coxofemoral bilateral. Próstata {aumentado|aumentada} de tamaño. {Begiga|Vejiga} sin alteraciones."],
  ["es", "TC", "{Atelecta sia|Atelectasia} {laminal|laminar} en la língula. {Bulas|Bullas} apicales bilaterales. Ganglio {para aórtico|paraaórtico} de 9 mm. {Glándula tiroide|Glándula tiroides} {heterogénia|heterogénea}."],
  ["en", "CT", "{Diverticular sis|Diverticulosis} of the sigmoid colon without {diver tick you lightest|diverticulitis}. The {spline|spleen} is enlarged at 14 cm. {A cites|Ascites} is absent. No {hydro necrosis|hydronephrosis}."],
  ["pt", "RM", "Hérnia {discau|discal} em L5-S1 com compressão da {rais|raiz} S1 direita. Canal {vertebrau|vertebral} de calibre normal. {Medula espinau|Medula espinal} sem alterações de sinal."],
];
const malo = (t: string) => t.replace(/\{([^|]*)\|[^}]*\}/g, "$1"), bueno = (t: string) => t.replace(/\{[^|]*\|([^}]*)\}/g, "$1");
const tok = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim().split(" ");
const cuenta = (l: string[]) => l.reduce((m, w) => m.set(w, (m.get(w) || 0) + 1), new Map<string, number>());

async function pedir(p: { system: string; user: string }, max: number, escala: number) {
  const r = await fetch(`${URL_MODELO}/v1/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ messages: [{ role: "system", content: p.system }, { role: "user", content: p.user }], temperature: 0, max_tokens: max, lora: [{ id: 0, scale: escala }], chat_template_kwargs: { enable_thinking: false } }),
  });
  return (await r.json()).choices?.[0]?.message?.content || "";
}

type Modo = "ahora" | "nuevo" | "nuevo sin ajuste";
async function corregir(modo: Modo, entrada: string, lang: string, mod: string): Promise<{ texto: string; dudas: string[] }> {
  if (modo === "ahora") {
    const r = aplicarCorreccion(entrada, (await pedir(promptCorreccionIA(entrada, lang, mod), 500, 1)).trim());
    return { texto: corregirDictado(r.texto, lang), dudas: r.descartados.map((d) => `${d.mal}→${d.bien}`) };
  }
  const v: Veredicto[] = [];
  for (const sospecha of sospechosas(entrada, lang)) {
    const q = promptElegir(sospecha, entrada, lang, mod), p = await elegirLocal(q, q.opciones.length + 1, URL_MODELO, { lora: [{ id: 0, scale: 0 }] });
    if (p) v.push({ sospecha, opciones: q.opciones, p });
  }
  const e = aplicarElecciones(entrada, v);
  const r = aplicarCorreccion(e.texto, (await pedir(promptCorreccionIA(e.texto, lang, mod), 500, modo === "nuevo" ? 1 : 0)).trim(), (c) => cambioClaro(c, e.dudas, e.texto));
  const dudas: Duda[] = juntarDudas(r.texto, e.dudas, r.descartados);
  return { texto: corregirDictado(r.texto, lang), dudas: dudas.map((d) => `${d.mal}→${d.opciones.join("/")}`) };
}

const GRUPOS: Record<string, Caso[]> = { conocidos: CASOS, nuevos: NUEVOS, contexto: CONTEXTO, contexto2: CONTEXTO2, contexto3: CONTEXTO3, contexto4: CONTEXTO4, limpios: [...LIMPIOS, ...LIMPIOS2], limpios3: LIMPIOS3, contexto5: CONTEXTO5, limpios4: LIMPIOS4, limpios5: LIMPIOS5 };
describe.skipIf(!URL_MODELO)("corregir errores con el modelo", () => {
  const grupo = process.env.CORRECCION_GRUPO || "contexto";
  it.each((process.env.CORRECCION_MODOS || "nuevo").split(",") as Modo[])(`${grupo}: %s`, async (modo) => {
    let total = 0, arreglados = 0, avisados = 0, acertada = 0, estropeados = 0, falsas = 0, seg = 0;
    for (const [lang, mod, c] of GRUPOS[grupo]) {
      const entrada = corregirDictado(malo(c), lang), t0 = Date.now();
      const { texto: salida, dudas } = await corregir(modo, entrada, lang, mod);
      seg += (Date.now() - t0) / 1000;
      const hay = cuenta(tok(salida)), ideal = cuenta(tok(bueno(c))), era = cuenta(tok(entrada));
      const errores = [...c.matchAll(/\{([^|]*)\|([^}]*)\}/g)].map((m) => [tok(m[1]).join(" "), tok(m[2]).join(" ")]).filter(([a, b]) => a !== b);
      const enDuda = (a: string) => dudas.some((d) => a.split(" ").some((w) => tok(d.split("→")[0]).includes(w)));
      const fallos: string[] = [];
      for (const [a, b] of errores) {
        total++;
        if (b && ` ${tok(salida).join(" ")} `.includes(` ${b} `)) arreglados++;
        else if (enDuda(a)) {
          avisados++;
          if (b && dudas.some((d) => b.split(" ").some((w) => w.length > 3 && tok(d.split("→")[1]).includes(w)))) acertada++;
        }
        else fallos.push(`${a}→${b}`);
      }
      const malas = new Set(errores.flatMap(([a]) => a.split(" ")));
      const f = dudas.filter((d) => !tok(d.split("→")[0]).some((w) => malas.has(w)));
      falsas += f.length;
      const raras = [...hay].filter(([w, n]) => n > Math.max(ideal.get(w) || 0, era.get(w) || 0)).map(([w]) => w);
      estropeados += raras.length;
      console.log(`[${modo}] ${salida}${dudas.length ? `\n   dudas: ${dudas.join(" | ")}` : ""}${fallos.length ? `\n   SE ESCAPA: ${fallos.join(" | ")}` : ""}${f.length ? `\n   FALSA ALARMA: ${f.join(" | ")}` : ""}${raras.length ? `\n   PALABRAS NUEVAS: ${raras.join(", ")}` : ""}`);
    }
    console.log(`RESULTADO ${grupo} · ${modo}: ${arreglados} arreglados + ${avisados} avisados (${acertada} con la buena entre las opciones) de ${total} · falsas alarmas ${falsas} · palabras equivocadas nuevas ${estropeados} · ${Math.round(seg / GRUPOS[grupo].length)} s por dictado`);
    expect(seg).toBeGreaterThan(0);
  });
});
