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
  inventa, medidas, organos, plegar,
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
      "Eres un radiólogo experto redactando la CONCLUSIÓN de un informe a partir de sus hallazgos numerados. Una buena conclusión:\n" +
      "- Empieza por lo más grave o urgente.\n" +
      "- AGRUPA en un mismo punto los hallazgos relacionados (p. ej. un tromboembolismo y la sobrecarga derecha que provoca; adenopatías de varias regiones; derrame y consolidación del mismo proceso).\n" +
      "- OMITE lo que no es clínicamente relevante o es incidental banal (quistes simples, hallazgos mínimos o fisiológicos, lo descrito como probablemente benigno), salvo que no haya nada más.\n" +
      "- Es breve: normalmente 2 a 5 puntos.\n" +
      "- Usa SOLO la información de los hallazgos: no añadas diagnósticos, causas, probabilidades ni recomendaciones que no estén escritos. Conserva medidas y localizaciones.\n" +
      "Formato: una línea por punto, empezando con los números de los hallazgos que agrupa entre corchetes y después el texto del punto. Ejemplo:\n" +
      "[3,5] Masa pulmonar de 4 cm en el lóbulo superior derecho con adenopatías mediastínicas.\n" +
      "[1] Fractura del 6º arco costal izquierdo.\n" +
      "Sin texto adicional.",
    user: `HALLAZGOS:\n${frases.map((f, i) => `${i + 1}. ${f}`).join("\n")}\n\nCONCLUSIÓN:`,
  };
}

export interface PuntoIA { grupo: number[]; texto: string }

/** "[5,6] Texto" → { grupo: [4,5], texto }. Ignora lo que no tenga ese formato. */
export function leerConclusion(texto: string, n: number): PuntoIA[] {
  const out: PuntoIA[] = [];
  const usados = new Set<number>();
  for (const linea of texto.replace(/<think>[\s\S]*?<\/think>/g, "").split("\n")) {
    const m = /^\s*(?:\d+[.)]\s*)?\[([\d,\s]+)\]\s*(.+)$/.exec(linea);
    if (!m) continue;
    const grupo = leerNumeros(m[1], n).filter((i) => !usados.has(i));
    if (!grupo.length) continue;
    grupo.forEach((i) => usados.add(i));
    out.push({ grupo, texto: m[2].trim() });
  }
  return out;
}

/**
 * Si el punto redactado por la IA dice lo mismo que sus hallazgos: las
 * medidas son las dictadas y no aparece un diagnóstico o interpretación
 * que el radiólogo no escribió.
 */
export function puntoFiel(texto: string, grupo: Hallazgo[], dictado: string): boolean {
  const permitidas = new Set(grupo.flatMap((h) => h.medidas));
  if (medidas(texto).some((m) => !permitidas.has(m))) return false;
  for (const h of grupo) for (const m of h.medidas) if (!medidas(texto).includes(m)) return false;
  if (inventa(texto, dictado)) return false;
  // Cada hallazgo agrupado tiene que seguir reconocible: su núcleo
  // ("adenopat", "derrame"…) o su órgano.
  const t = plegar(texto);
  return grupo.every((h) => (h.nucleo && t.includes(h.nucleo)) || h.organos.some((o) => organos(texto).some((x) => x.id === o)) || (!h.nucleo && !h.organos.length));
}

/** Las frases de un grupo unidas en un punto, si la redacción de la IA no es fiable. */
export function unirFrases(grupo: Hallazgo[]): string {
  const [primera, ...resto] = grupo.map((h) => pulir(h.texto).replace(/\.$/, ""));
  return [primera, ...resto.map((r) => r.charAt(0).toLowerCase() + r.slice(1))].join("; ") + ".";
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
 * La conclusión de la IA, comprobada punto a punto: lo que no sea fiel
 * se sustituye por las frases dictadas de ese grupo. Lo grave que la IA
 * se haya dejado (infiltra, adenopatías, fracturas…) se añade al final:
 * es el error que no se puede permitir.
 */
export function montarConclusion(dictado: string, puntosIA: PuntoIA[], lang: OutputLanguage): string | null {
  const hs = hallazgos(dictado).filter((h) => !h.normal);
  if (!hs.length || !puntosIA.length) return null;
  const lineas: string[] = [];
  const cubiertos = new Set<Hallazgo>();
  for (const p of puntosIA) {
    const grupo = p.grupo.map((i) => hs[i]).filter(Boolean);
    if (!grupo.length) continue;
    grupo.forEach((h) => cubiertos.add(h));
    lineas.push(puntoFiel(p.texto, grupo, dictado) ? pulir(p.texto) : unirFrases(grupo));
  }
  for (const h of hs) if (h.gravedad === 0 && !cubiertos.has(h)) lineas.push(pulir(h.texto));
  void lang;
  return lineas.length ? lineas.map((l, i) => `${i + 1}. ${l}`).join("\n") : null;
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
