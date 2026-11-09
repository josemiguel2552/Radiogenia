/**
 * La IA de la versión descargable: decide, no redacta.
 *
 * Con un modelo pequeño en el ordenador, pedirle que reescriba el informe
 * entero salió mal tres veces en pruebas reales: repetía una frase en diez
 * secciones, cambiaba un hallazgo por otro, inventaba "sospechoso de
 * malignidad". Pero decidir —a qué sección va cada frase, qué es lo
 * importante, en qué orden— lo hace bien, y es lo que de verdad necesita
 * criterio.
 *
 * Así que la IA recibe las frases numeradas y responde SOLO con números.
 * El informe se monta después con las palabras del radiólogo. Tres
 * ventajas: no puede inventar texto, responde en segundos (unos pocos
 * tokens de salida) y si su respuesta no tiene sentido se detecta y se
 * corrige.
 */

import {
  type Hallazgo, type Seccion, hallazgos, secciones, seccionDe, organosDeSeccion, pulir,
} from "./informe-local";
import type { OutputLanguage } from "./types";

/* ── Colocación ──────────────────────────────────────────────────────── */

export function promptColocar(frases: string[], secs: Seccion[]): { system: string; user: string } {
  return {
    system:
      "Eres un radiólogo experto. Asignas cada frase de un dictado radiológico a la sección anatómica de la plantilla donde la escribiría un radiólogo. " +
      "Decide por el órgano o la región de la que habla la frase, no por palabras sueltas: unas adenopatías hiliares van al mediastino, un quiste del seno maxilar a senos paranasales, una frase negativa ('no se identifican nódulos pulmonares') a la sección del órgano que niega. " +
      "Si ninguna sección encaja, usa 0. Responde SOLO con una línea por frase, con el formato número_de_frase=número_de_sección, sin texto adicional.",
    user:
      `SECCIONES:\n${secs.map((s, i) => `${i + 1}. ${s.etiqueta}`).join("\n")}\n\n` +
      `FRASES:\n${frases.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\nRESPUESTA:`,
  };
}

/** "3=7" → frase 3 a la sección 7. Lo que no se entienda se ignora. */
export function leerColocacion(texto: string, nFrases: number, nSecs: number): Map<number, number> {
  const out = new Map<number, number>();
  for (const m of texto.matchAll(/(\d+)\s*(?:=|:|->|→|-)\s*(\d+)/g)) {
    const f = Number(m[1]) - 1, s = Number(m[2]) - 1;
    if (f >= 0 && f < nFrases && s >= -1 && s < nSecs && !out.has(f)) out.set(f, s);
  }
  return out;
}

/**
 * La sección final de cada frase: la de la IA, salvo que contradiga la
 * anatomía de forma evidente — que la sección elegida sea de un órgano
 * concreto y la frase hable de otro distinto. Entonces manda la anatomía.
 * Sin respuesta de la IA para una frase, la anatomía también.
 */
export function decidirSeccion(h: Hallazgo, secs: Seccion[], ia: number | undefined): Seccion | null {
  const porAnatomia = seccionDe(h, secs);
  if (ia === undefined) return porAnatomia;
  const elegida = ia >= 0 ? secs[ia] : null;
  if (!elegida) return porAnatomia;               // la IA dice "ninguna"
  const deLaSeccion = organosDeSeccion(elegida);
  const contradice = deLaSeccion.length > 0 && h.organos.length > 0
    && !h.organos.some((o) => deLaSeccion.includes(o));
  return contradice && porAnatomia ? porAnatomia : elegida;
}

/* ── Selección y orden ───────────────────────────────────────────────── */

export function promptConclusion(frases: string[]): { system: string; user: string } {
  return {
    system:
      "Eres un radiólogo experto redactando la conclusión de un informe. De los hallazgos numerados, elige los que deben ir en la conclusión: los clínicamente relevantes o que cambian el manejo. " +
      "Omite los incidentales banales (quistes simples, hallazgos mínimos o fisiológicos, lo descrito como probablemente benigno), salvo que no haya nada más. Los antecedentes quirúrgicos van al final si son relevantes para el seguimiento. " +
      "Ordénalos de mayor a menor importancia clínica. Responde SOLO con los números separados por comas, sin texto adicional.",
    user: `HALLAZGOS:\n${frases.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\nRESPUESTA:`,
  };
}

export function promptOrdenar(frases: string[]): { system: string; user: string } {
  return {
    system:
      "Eres un radiólogo experto. Ordena los hallazgos numerados como en un informe narrativo: primero el más relevante clínicamente, después los relacionados con él, luego el resto agrupados por región anatómica, y al final los incidentales y las frases de normalidad. " +
      "Incluye TODOS los números una sola vez. Responde SOLO con los números separados por comas, sin texto adicional.",
    user: `HALLAZGOS:\n${frases.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\nRESPUESTA:`,
  };
}

/** "7, 8, 1" → [6, 7, 0], sin repetidos ni números fuera de rango. */
export function leerNumeros(texto: string, n: number): number[] {
  const out: number[] = [];
  for (const m of texto.matchAll(/\d+/g)) {
    const i = Number(m[0]) - 1;
    if (i >= 0 && i < n && !out.includes(i)) out.push(i);
  }
  return out;
}

/**
 * La conclusión con lo que eligió la IA, en su orden, con las palabras
 * del radiólogo. Lo grave (infiltra, adenopatías, fracturas…) que la IA
 * se haya dejado se añade: es el error que no se puede permitir.
 */
export function montarConclusion(dictado: string, eleccion: number[], lang: OutputLanguage): string | null {
  const hs = hallazgos(dictado).filter((h) => !h.normal);
  if (!hs.length || !eleccion.length) return null;
  const elegidos = eleccion.map((i) => hs[i]).filter(Boolean);
  for (const h of hs) if (h.gravedad === 0 && !elegidos.includes(h)) elegidos.push(h);
  void lang;
  return elegidos.map((h, i) => `${i + 1}. ${pulir(h.texto)}`).join("\n");
}

/** Para el modo narrativo: todas las frases, en el orden de la IA. */
export function montarNarrativo(dictado: string, orden: number[]): string | null {
  const hs = hallazgos(dictado);
  if (!hs.length || !orden.length) return null;
  const todos = [...orden.map((i) => hs[i]).filter(Boolean)];
  for (const h of hs) if (!todos.includes(h)) todos.push(h);   // nada se pierde
  return todos.map((h) => pulir(h.texto)).join("\n");
}

export { hallazgos, secciones };
