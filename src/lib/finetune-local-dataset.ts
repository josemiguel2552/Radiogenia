/**
 * Ejemplos de entrenamiento para el modelo de la versión instalada, sacados
 * de informes reales del radiólogo (dictado → informe final).
 *
 * El modelo local no redacta el informe: decide (a qué sección va cada
 * frase; qué hallazgos van a la conclusión, cómo se agrupan y en qué orden).
 * Así que no se le enseña con el informe completo, sino con esas dos tareas
 * EXACTAMENTE en el formato en que la app se las pide, construido con los
 * mismos promptColocar/promptConclusion. Entrenar con otro formato enseñaría
 * algo que la app nunca pregunta.
 *
 * Las conclusiones de los informes traen además recomendaciones y escalas
 * (Fleischner, Lung-RADS, "se recomienda TC en 3 meses"). En la app eso va
 * en su panel propio y el filtro de fidelidad lo rechaza en la conclusión,
 * así que se quita del objetivo: si no, el modelo aprendería a escribir lo
 * que luego se tira.
 */

import { hallazgos, plegar, pulir, inventa, organos, type Hallazgo, type Seccion } from "./informe-local";
import { promptColocar, promptConclusion, unirFrases } from "./informe-ia-local";

export interface ParInforme { dictado: string; informe: string }
export interface EjemploChat { messages: { role: "system" | "user" | "assistant"; content: string }[] }

/** El dictado sin la cabecera del estudio ni el rótulo "Hallazgos:". */
export function limpiarDictado(d: string): string {
  const lineas = d.replace(/\r/g, "").split("\n");
  // Primera línea: el título del estudio ("Informe de TC de tórax…") si no
  // es ella misma un hallazgo con punto.
  if (lineas.length > 1 && /^(informe|tc|rm|eco|rx|resonancia|tomograf|mamograf|screening|proporciona)/i.test(lineas[0].trim()) && !/\./.test(lineas[0].slice(-1))) {
    lineas.shift();
  }
  return lineas.join("\n").replace(/^\s*hallazgos\s*:\s*/im, "").trim();
}

/**
 * Las frases del dictado que son hallazgos de verdad. Los dictados de
 * ejemplo traen encabezados ("MEDIASTINO:"), medidas sueltas
 * ("Dimensiones: 15 x 14 x 12"), referencias al estudio previo e incluso
 * restos de instrucciones ("Eres un asistente…"). Con eso dentro, el
 * objetivo enseñaba a agrupar encabezados.
 */
export function frasesUtiles(dictado: string): Hallazgo[] {
  const fuera = (t: string) =>
    /:\s*$/.test(t)                                              // encabezado
    || /^[^a-záéíóúñ]{3,60}[:;]?$/.test(t)                         // TODO EN MAYÚSCULAS
    || /^(eres un|ejemplo de|proporciona|you are|estudio (previo|actual)|t[eé]cnica|indicaci|motivo)/i.test(t)
    || /^(dimensiones|espesor|volumen|di[aá]metros?)\s*:/i.test(t)
    || t.replace(/[^a-záéíóúñ]/gi, "").length < 8;
  return hallazgos(dictado).filter((h) => !fuera(h.texto.trim())).map((h, idx) => ({ ...h, idx }));
}

/** Lo que hay después de "CONCLUSIÓN". */
export function extraerConclusion(informe: string): string {
  const partes = informe.split(/CONCLUSI[OÓ]N\s*:?/i);
  return partes.length > 1 ? partes[partes.length - 1].trim() : "";
}

const RECOMENDACION = /recomiend|recomenda|se sugiere|sugiere|seguimiento|control (con|en|evolutivo)|valorar|revalorar|correlaci[oó]n|gu[ií]as?\b|fleischner|lung-?rads|bi-?rads|pi-?rads|ti-?rads|li-?rads|o-?rads|bosniak|categor[ií]a|\(\s*[A-Z][a-z]+[^)]*\d{4}\s*\)|biopsia|pet\/?tc|no se requiere/i;

/** Los puntos de la conclusión, sin recomendaciones ni escalas. */
export function puntosLimpios(conclusion: string): string[] {
  const puntos: string[] = [];
  for (const bloque of conclusion.split(/\n(?=\s*\d+\s*[.)])/)) {
    // Las sub-viñetas ("   - Se recomienda…") son recomendación.
    const principal = bloque.split(/\n\s*[-•]/)[0].replace(/^\s*\d+\s*[.)]\s*/, "").replace(/\s+/g, " ").trim();
    const frases = principal.split(/(?<=\.)\s+/).filter((f) => f && !RECOMENDACION.test(f));
    const t = frases.join(" ").trim();
    if (t.replace(/[.;,\s]/g, "").length > 3) puntos.push(t);
  }
  return puntos;
}

const palabras = (s: string) => new Set(plegar(s).split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 6)));

/** Cuánto de un hallazgo dictado aparece en un punto de la conclusión (0–1). */
export function parecido(punto: string, h: Hallazgo): number {
  const p = palabras(punto);
  const w = [...palabras(h.texto)];
  if (!w.length) return 0;
  let s = w.filter((x) => p.has(x)).length / w.length;
  if (h.nucleo && plegar(punto).includes(h.nucleo)) s += 0.2;
  if (h.organos.some((o) => organos(punto).some((x) => x.id === o))) s += 0.15;
  return s;
}

/** Tarea de conclusión: "[i,j] texto" a partir del dictado y la conclusión real. */
export function ejemploConclusion(par: ParInforme): EjemploChat | null {
  const dictado = limpiarDictado(par.dictado);
  const pat = frasesUtiles(dictado).filter((h) => !h.normal);
  if (!pat.length) return null;
  // Un punto que solo dice que el estudio es normal no enseña nada: la app
  // ya responde "Sin hallazgos significativos" sin preguntar al modelo.
  const puntos = puntosLimpios(extraerConclusion(par.informe)).filter((p) => !/normalidad|\bnormal(es)?\b|sin (hallazgos|alteraciones)/i.test(p));
  const usados = new Set<number>();
  const lineas: string[] = [];
  for (const p of puntos) {
    const grupo = pat
      .map((h, i) => ({ i, s: parecido(p, h) }))
      // Un hallazgo entra en el punto si comparte su núcleo o su órgano,
      // no solo palabras sueltas ("derecho", "lóbulo").
      .filter((x) => x.s >= 0.5 && !usados.has(x.i)
        && ((pat[x.i].nucleo && plegar(p).includes(pat[x.i].nucleo!)) || pat[x.i].organos.some((o) => organos(p).some((y) => y.id === o))))
      .map((x) => x.i);
    if (!grupo.length) continue;                        // punto sin hallazgo dictado: interpretación
    grupo.forEach((i) => usados.add(i));
    // Si el punto real añade interpretación no dictada, el objetivo es lo
    // dictado: es lo que la app aceptaría.
    const texto = inventa(p, dictado) ? unirFrases(grupo.map((i) => pat[i])) : pulir(p);
    lineas.push(`[${grupo.map((i) => i + 1).join(",")}] ${texto}`);
  }
  if (!lineas.length) return null;
  const { system, user } = promptConclusion(pat.map((h) => h.texto));
  return { messages: [{ role: "system", content: system }, { role: "user", content: user }, { role: "assistant", content: lineas.join("\n") }] };
}

/** Las secciones del informe final: "Hígado:\n…" o "Hígado: …". */
export function seccionesDelInforme(informe: string): { seccion: Seccion; cuerpo: string }[] {
  const cuerpo = informe.split(/CONCLUSI[OÓ]N/i)[0];
  const out: { seccion: Seccion; cuerpo: string }[] = [];
  const re = /(?:^|\n)\s*([A-ZÁÉÍÓÚÑ][^:\n]{2,60}):\s*\n?([^\n]*(?:\n(?![A-ZÁÉÍÓÚÑ][^:\n]{2,60}:)[^\n]*)*)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cuerpo))) {
    const nombre = m[1].trim();
    if (/^(hallazgos|informe|t[eé]cnica|findings|clinical|indicaci)/i.test(nombre)) continue;
    out.push({ seccion: { clave: nombre, etiqueta: nombre }, cuerpo: m[2].trim() });
  }
  return out;
}

/** Tarea de colocación: "frase=sección", según dónde la puso el radiólogo. */
export function ejemploColocacion(par: ParInforme): EjemploChat | null {
  const secs = seccionesDelInforme(par.informe);
  if (secs.length < 3) return null;
  const hs = frasesUtiles(limpiarDictado(par.dictado));
  if (hs.length < 2) return null;
  const lineas: string[] = [];
  hs.forEach((h, i) => {
    let mejor = -1, puntos = 0;
    secs.forEach((s, j) => {
      const p = parecido(s.cuerpo, h);
      if (p > puntos) { puntos = p; mejor = j; }
    });
    if (mejor >= 0 && puntos >= 0.5) lineas.push(`${i + 1}=${mejor + 1}`);
  });
  if (lineas.length < 2) return null;
  const { system, user } = promptColocar(hs.map((h) => h.texto), secs.map((s) => s.seccion));
  return { messages: [{ role: "system", content: system }, { role: "user", content: user }, { role: "assistant", content: lineas.join("\n") }] };
}

/** Informes en inglés: la app pregunta en español. */
export function esIngles(par: ParInforme): boolean {
  return /\b(the|with|without|scan|no evidence|findings)\b/i.test(par.dictado.slice(0, 300)) && !/\b(con|sin|del|los|las)\b/i.test(par.dictado.slice(0, 300));
}
