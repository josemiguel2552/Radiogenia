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
  type Hallazgo, type Seccion, hallazgos, hallazgosConclusion, secciones, seccionDe, organosDeSeccion, pulir,
  inventa, medidas, organos, plegar, gravedad,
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

/**
 * Ejemplos de conclusiones bien hechas: con un modelo de 8B, enseñar
 * funciona mucho mejor que describir. Cubren lo que fallaba en las
 * pruebas reales: agrupar lo que es un mismo proceso, empezar por lo
 * grave, y callar lo incidental.
 */
const EJEMPLOS_CONCLUSION = `EJEMPLO 1
HALLAZGOS:
1. Quiste hepático simple de 12 mm. [incidental]
2. Engrosamiento parietal irregular de 4 cm en colon sigmoide. [grave]
3. Adenopatías pericólicas de hasta 9 mm. [grave]
4. Lesión hepática hipodensa de 18 mm en el segmento VI. [relevante]
5. Diverticulosis colónica. [incidental]
6. Litiasis biliar. [relevante]
CONCLUSIÓN:
[2,3,4] Engrosamiento parietal irregular de 4 cm en colon sigmoide con adenopatías pericólicas de hasta 9 mm y lesión hepática hipodensa de 18 mm en el segmento VI.
[6] Colelitiasis.

EJEMPLO 2
HALLAZGOS:
1. Granuloma calcificado en el lóbulo superior derecho. [incidental]
2. Consolidación en el lóbulo inferior izquierdo con broncograma aéreo. [relevante]
3. Cambios degenerativos en la columna dorsal. [incidental]
4. Derrame pleural izquierdo moderado. [relevante]
5. Cardiomegalia leve. [relevante]
CONCLUSIÓN:
[2,4] Consolidación en el lóbulo inferior izquierdo con broncograma aéreo y derrame pleural izquierdo moderado.
[5] Cardiomegalia leve.

EJEMPLO 3
HALLAZGOS:
1. Leucoaraiosis periventricular. [incidental]
2. Hipodensidad córtico-subcortical en el territorio de la arteria cerebral media derecha. [relevante]
3. Ocupación parcial del seno maxilar izquierdo. [incidental]
4. Hiperdensidad de la arteria cerebral media derecha. [grave]
5. Pérdida de diferenciación del núcleo lenticular derecho. [relevante]
CONCLUSIÓN:
[4,2,5] Hiperdensidad de la arteria cerebral media derecha con hipodensidad córtico-subcortical en su territorio y pérdida de diferenciación del núcleo lenticular derecho.
[1] Leucoaraiosis periventricular.`;

const ETIQUETA = ["grave", "relevante", "incidental"] as const;

/**
 * Las reglas de la conclusión, sin ejemplos: para el modelo ajustado con
 * casos reales, que ya ha aprendido de cientos de ellos. Repetir los
 * ejemplos en cada caso de entrenamiento triplicaba el tamaño del fichero
 * (y no cabía en el límite de subida) sin enseñar nada nuevo.
 */
const REGLAS_COMPACTAS =
  "Eres un radiólogo experto. Redacta la CONCLUSIÓN a partir de los hallazgos numerados: lo más grave primero; agrupa en un punto lo que es un mismo proceso o de la misma naturaleza; omite lo incidental sin consecuencia clínica salvo que no haya nada más; 1 a 4 puntos breves. Usa solo la información de los hallazgos, sin diagnósticos, causas, probabilidades ni recomendaciones nuevas; conserva medidas y localizaciones. Formato: una línea por punto, con los números agrupados entre corchetes y después el texto.";

/** Para acertar el primer punto y no incluir lo incidental (evaluadas con el ajuste 4). */
const ESTRICTAS =
  "\nPRIMER PUNTO: el hallazgo que responde al motivo del estudio o que obliga a actuar antes. Si hay alguno [grave], el primer punto es el [grave] más importante; si no, el [relevante] de mayor repercusión. Nunca empieces por algo crónico, estable o ya conocido si hay algo nuevo o activo." +
  "\nPROHIBIDO incluir hallazgos [incidental], ni en un punto propio ni añadidos a otro, salvo que TODOS sean [incidental].";

/** «Concisa»: la variante breve ya evaluada con el ajuste 4. */
export const BREVES =
  "\nBREVE: cada punto en una sola frase de 25 palabras como máximo. Sintetiza: el hallazgo, dónde está y su medida principal; no repitas la descripción (realce, márgenes, señal, medidas secundarias) si se entiende sin ella. Lo que es de un mismo proceso cabe en un punto, pero no juntes procesos distintos.";

export function promptConclusion(frases: string[], todas = false, compacto = false, estricto = false, breve = false): { system: string; user: string } {
  const gr = frases.map((f) => gravedad(f));
  if (compacto) {
    return {
      system: REGLAS_COMPACTAS + (todas ? " El radiólogo ha elegido estos hallazgos: TODOS deben aparecer." : estricto ? ESTRICTAS : "") + (breve ? BREVES : ""),
      user: `HALLAZGOS:\n${frases.map((f, i) => `${i + 1}. ${f} [${ETIQUETA[gr[i]]}]`).join("\n")}\nCONCLUSIÓN:`,
    };
  }
  return {
    system:
      "Eres un radiólogo experto redactando la CONCLUSIÓN de un informe a partir de sus hallazgos numerados. Cada hallazgo lleva una etiqueta orientativa de importancia; úsala como pista, pero decide tú con criterio clínico. Una buena conclusión:\n" +
      "- Empieza por lo más grave o urgente.\n" +
      "- AGRUPA en un mismo punto lo que forma parte del mismo proceso (una neoplasia con sus adenopatías y metástasis; un tromboembolismo con la sobrecarga derecha que provoca; una neumonía con su derrame) o de la misma naturaleza (adenopatías de varias regiones).\n" +
      "- OMITE lo incidental y sin consecuencia clínica (quistes simples, granulomas calcificados, cambios degenerativos, hallazgos mínimos o fisiológicos, lo descrito como probablemente benigno), salvo que no haya nada más.\n" +
      "- Es breve: normalmente 1 a 4 puntos, cada uno una sola frase.\n" +
      "- Usa SOLO la información de los hallazgos: no añadas diagnósticos, causas, probabilidades ni recomendaciones que no estén escritos. Conserva medidas y localizaciones.\n" +
      (todas ? "- ATENCIÓN: el radiólogo ha elegido estos hallazgos uno a uno. TODOS deben aparecer en la conclusión; puedes agruparlos y ordenarlos, pero no omitas ninguno.\n" : "") +
      (breve ? `${BREVES.trim()}\n` : "") +
      "Formato: una línea por punto, con los números de los hallazgos que agrupa entre corchetes y después el texto. Sin texto adicional.\n\n" +
      EJEMPLOS_CONCLUSION,
    user: `HALLAZGOS:\n${frases.map((f, i) => `${i + 1}. ${f} [${ETIQUETA[gr[i]]}]`).join("\n")}\nCONCLUSIÓN:`,
  };
}

/**
 * Orden canónico de los hallazgos antes de pedir la conclusión: primero los
 * graves, luego los relevantes y los incidentales; dentro de cada grupo, por
 * texto. Devuelve orden[nuevo] = índice original. El mismo conjunto de
 * hallazgos llega al modelo siempre igual, se dicte en el orden que se dicte,
 * así que la respuesta no depende del orden del dictado.
 */
export function ordenCanonico(frases: string[]): number[] {
  const clave = frases.map((f, i) => ({ i, g: gravedad(f), t: plegar(f).trim() }));
  return clave.sort((a, b) => a.g - b.g || (a.t < b.t ? -1 : a.t > b.t ? 1 : a.i - b.i)).map((x) => x.i);
}

/** Devuelve los grupos de una conclusión pedida en orden canónico a la numeración original. */
export function deshacerOrden<T extends { grupo: number[] }>(puntos: T[], orden: number[]): T[] {
  return puntos.map((p) => ({ ...p, grupo: p.grupo.map((j) => orden[j]).filter((x) => x !== undefined) }));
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
export function puntoFiel(textoIA: string, grupo: Hallazgo[], dictado: string): boolean {
  if (negacionesNoDictadas(textoIA, dictado).length || frasesRepetidas(textoIA)) return false;
  const texto = expandirAbreviaturas(textoIA);
  const permitidas = new Set(grupo.flatMap((h) => h.medidas));
  if (medidas(texto).some((m) => !permitidas.has(m))) return false;
  for (const h of grupo) for (const m of h.medidas) if (!medidas(texto).includes(m)) return false;
  if (inventa(texto, dictado)) return false;
  // Cada hallazgo agrupado tiene que seguir reconocible: su núcleo
  // ("adenopat", "derrame"…) o su órgano.
  const t = plegar(texto);
  return grupo.every((h) => (h.nucleo && t.includes(h.nucleo)) || h.organos.some((o) => organos(texto).some((x) => x.id === o)) || (!h.nucleo && !h.organos.length));
}

/* ── Negativas y repeticiones ───────────────────────────────────────────
 * Una negativa en la conclusión ("No CT evidence of acute pulmonary
 * embolism") es válida si el radiólogo la dictó. La que el modelo añade
 * por su cuenta ("sin signos de sangrado activo") no: tranquiliza sobre
 * algo que nadie ha valorado. Y un modelo puede entrar en bucle y repetir
 * la misma frase decenas de veces.
 */
const NEGACION = /(?<![a-z])(no|sin|without|absence of|ausencia de|descart\w*|not|negative for|negativ\w* para|libre de|free of|no evidence|no signs?)(?![a-z])/;
const VACIAS = new Set("with para como sobre entre desde hasta that this which from into their there these than were have been also when where while more less most very some evidence signos signs datos hallazgos findings seen identified visualiza observa aprecia objetiva present presente ningun ninguna alguno alguna other otro otra significant significativ acute aguda agudo associated asociad this single phase scan study estudio".split(" "));
const frasesDe = (t: string) => t.split(/(?<=[.;])\s+/).map((f) => f.trim()).filter(Boolean);
const raices = (t: string) => plegar(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !VACIAS.has(w)).map((w) => w.slice(0, 6));

/** Frases del punto con una negativa que no está en ninguna frase negativa dictada. */
export function negacionesNoDictadas(punto: string, dictado: string): string[] {
  const dictadas = frasesDe(dictado).filter((f) => NEGACION.test(plegar(f))).map((f) => new Set(raices(f)));
  return frasesDe(punto).filter((f) => {
    const p = plegar(f);
    const m = NEGACION.exec(p);
    if (!m) return false;
    // Lo que se niega: desde la negación hasta la coma o la conjunción que
    // abre otra cosa ("sin cambios y nuevo nódulo…" niega solo "cambios").
    const tramo = p.slice(m.index + m[0].length).split(/[,;:.()]|\s(?:y|and|con|with|e|pero|but|que|which)\s/)[0];
    const negado = raices(tramo).slice(0, 4);
    if (!negado.length) return false;
    return !dictadas.some((d) => negado.filter((w) => d.has(w)).length / negado.length >= 0.6);
  });
}

/** Si el punto repite la misma frase (el modelo ha entrado en bucle). */
export function frasesRepetidas(punto: string): boolean {
  const fs = frasesDe(punto).map((f) => plegar(f).replace(/[^a-z0-9]+/g, " ").trim()).filter((f) => f.length > 15);
  return fs.length > new Set(fs).size;
}

/** El punto sin las negativas no dictadas ni las frases repetidas (ni el resto cortado de un bucle). */
export function limpiarPunto(punto: string, dictado: string): string {
  const fuera = new Set(negacionesNoDictadas(punto, dictado));
  const vistas = new Set<string>();
  const quedan: string[] = [];
  for (const f of frasesDe(punto)) {
    const k = plegar(f).replace(/[^a-z0-9]+/g, " ").trim();
    if (fuera.has(f) || (k.length > 15 && vistas.has(k))) continue;
    // Una frase que es el principio de otra ya dicha: el bucle cortado por el límite de longitud.
    if (k.length > 15 && [...vistas].some((v) => v.startsWith(k))) continue;
    vistas.add(k);
    quedan.push(f);
  }
  return quedan.join(" ").trim();
}

/**
 * Las abreviaturas que un radiólogo escribe en una conclusión. Se
 * expanden SOLO para comprobar el punto (el texto que se muestra es el de
 * la IA): sin esto, "TEP agudo" se rechazaba por no contener
 * "tromboembolismo", que es justo una buena conclusión.
 */
const ABREVIATURAS: [RegExp, string][] = [
  [/\bTEP\b/g, "tromboembolismo pulmonar"],
  [/\bTVP\b/g, "trombosis venosa profunda"],
  [/\bLSD\b/g, "lóbulo superior derecho"],
  [/\bLSI\b/g, "lóbulo superior izquierdo"],
  [/\bLID\b/g, "lóbulo inferior derecho"],
  [/\bLII\b/g, "lóbulo inferior izquierdo"],
  [/\bLM\b/g, "lóbulo medio"],
  [/\bACM\b/g, "arteria cerebral media"],
  [/\bVD\b/g, "ventrículo derecho"],
  // "Segmento VI" es del hígado, no el ventrículo.
  [/(?<![Ss]eg(?:ment|mento|\.)[^.;]{0,25})\bVI\b(?!I)/g, "ventrículo izquierdo"],
  [/\bLOE\b/g, "lesión ocupante de espacio"],
];
export function expandirAbreviaturas(t: string): string {
  return ABREVIATURAS.reduce((acc, [re, largo]) => acc.replace(re, largo), t);
}

/**
 * Las frases de un grupo unidas en un punto, con las palabras dictadas,
 * cuando la redacción de la IA no es fiable. Si empiezan por el mismo
 * sustantivo se funden ("Adenopatías hiliares bilaterales y
 * supraclaviculares izquierdas"); si no, la primera manda y el resto se
 * añade ("…, con signos de sobrecarga…" sería interpretar; "; " no).
 */
export function unirFrases(grupo: Hallazgo[]): string {
  const textos = grupo.map((h) => pulir(aligerar(h.texto)).replace(/\.$/, ""));
  if (textos.length === 1) return `${textos[0]}.`;
  const primeraPalabra = (t: string) => plegar(t.split(/\s+/)[0]);
  const comun = primeraPalabra(textos[0]);
  if (comun.length >= 5 && textos.every((t) => primeraPalabra(t) === comun)) {
    const colas = textos.map((t) => t.split(/\s+/).slice(1).join(" "));
    const ultima = colas.pop()!;
    const y = /\b(the|with|and|of)\b/i.test(textos.join(" ")) ? "and" : "y";
    return `${textos[0].split(/\s+/)[0]} ${colas.join(", ")} ${y} ${ultima}.`;
  }
  const [primera, ...resto] = textos;
  return [primera, ...resto.map((r) => r.charAt(0).toLowerCase() + r.slice(1))].join("; ") + ".";
}

const LADOS: [RegExp, string][] = [[/(?<![a-z])(right|derech[oa]s?)(?![a-z])/, "d"], [/(?<![a-z])(left|izquierd[oa]s?)(?![a-z])/, "i"]];
const ladosDe = (t: string) => LADOS.filter(([re]) => re.test(plegar(t))).map(([, l]) => l);

const BILATERAL = /bilateral|(?<![a-z])(both|ambos|ambas)(?![a-z])/;

/** Si el punto nombra un lado que no está en sus hallazgos ("left" por "right"). */
export function ladoCambiado(punto: string, grupo: Hallazgo[]): boolean {
  const dictado = grupo.map((h) => h.texto).join(" ");
  if (BILATERAL.test(plegar(dictado))) return false;
  const suyos = ladosDe(dictado);
  return ladosDe(punto).some((l) => !suyos.includes(l));
}

/** Niveles vertebrales (T9) y segmentos (VI) que el punto nombra y su dictado no. */
export function nivelInventado(punto: string, grupo: Hallazgo[]): boolean {
  const niveles = (t: string) => {
    const v = [...t.matchAll(/(?<![A-Za-z0-9])([CTDLS])(\d{1,2})(?:\s*[-–\/]\s*[CTDLS]?(\d{1,2}))?(?![\dA-Za-z])/g)]
      .flatMap((m) => [m[2], m[3]].filter(Boolean).map((n) => (m[1] === "D" ? "T" : m[1]) + n));
    const s = [...t.matchAll(/[Ss]egment(?:o|os|s)?\s+((?:[IVX]+[ab]?(?:\s*(?:,|and|y|e|to|a|-)\s*)?)+)/g)].flatMap((m) => m[1].match(/[IVX]+[ab]?/g) ?? []);
    return [...v, ...s.map((x) => "seg" + x)];
  };
  const dictado = grupo.map((h) => h.texto).join(" . ");
  const suyos = new Set(niveles(dictado));
  // "L5-S1" escrito de otra forma, o "T4 to T7": basta con que el número esté.
  return niveles(punto).some((n) => !suyos.has(n) && !(n.startsWith("seg") ? new RegExp(`\\b${n.slice(3)}\\b`) : new RegExp(`\\b${n}\\b`)).test(dictado));
}

/** Qué parte de las palabras con contenido del hallazgo está en el texto. */
function cobertura(h: Hallazgo, texto: string): number {
  const suyas = [...new Set(raices(h.texto))], dichas = new Set(raices(texto));
  return suyas.length ? suyas.filter((w) => dichas.has(w)).length / suyas.length : 1;
}

/**
 * La redacción de la IA, corregida lo mínimo para que sea fiel; null si no
 * se puede y hay que usar las frases dictadas. Antes, una medida secundaria
 * que faltara tiraba el punto entero y salían pegadas todas las frases.
 *   - lo inventado (diagnóstico, medida, lado) se quita por trozos;
 *   - el hallazgo que el punto dice cubrir pero no nombra se añade tal cual;
 *   - resumir y dejar fuera una medida secundaria está permitido; la mayor
 *     del punto, no.
 */
export function repararPunto(textoIA: string, grupo: Hallazgo[], dictado: string): string | null {
  const permitidas = new Set(grupo.flatMap((h) => h.medidas));
  const falso = (t: string) => { const x = expandirAbreviaturas(t); return inventa(x, dictado) || medidas(x).some((m) => !permitidas.has(m)) || ladoCambiado(x, grupo) || nivelInventado(t, grupo); };
  let texto = limpiarPunto(textoIA, dictado);
  if (texto && falso(texto)) texto = texto.split(/(?<=[,;])\s+/).filter((t) => !falso(t)).join(" ").replace(/[,;\s]+$/, "");
  if (!texto || falso(texto) || negacionesNoDictadas(texto, dictado).length) return null;
  const x = expandirAbreviaturas(texto), t = plegar(x), dichas = medidas(x), suyos = organos(x).map((o) => o.id);
  const mayor = Math.max(0, ...permitidas);
  const perdidos = grupo.filter((h) => {
    const nombrado = (h.nucleo && t.includes(h.nucleo)) || h.organos.some((o) => suyos.includes(o)) || (!h.nucleo && !h.organos.length);
    // Con su medida mayor en el texto, está dicho aunque se resuma mucho.
    const suMayor = Math.max(0, ...h.medidas);
    if (!nombrado) return !(suMayor && dichas.includes(suMayor)) && cobertura(h, x) < 0.5;
    // El lado no se puede perder al resumir.
    if (!BILATERAL.test(t) && (BILATERAL.test(plegar(h.texto)) || ladosDe(h.texto).some((l) => !ladosDe(x).includes(l)))) return true;
    if (h.medidas.every((m) => dichas.includes(m))) return false;
    return (h.medidas.includes(mayor) && !dichas.includes(mayor)) || cobertura(h, x) < 0.4;
  });
  if (perdidos.length > grupo.length / 2) return null;
  return pulir([texto.replace(/[.;,\s]+$/, ""), ...perdidos.map((h) => { const f = aligerar(h.texto); return f.charAt(0).toLowerCase() + f.slice(1); })].join("; "));
}

/** "There is a large…" → "a large…": la muletilla del dictado sobra en la conclusión. */
const aligerar = (t: string) => t.replace(/[.;,\s]+$/, "").replace(/^There (?:is|are) (?:also )?(?:an? )?/, "");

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
export function montarConclusion(
  dictado: string,
  puntosIA: PuntoIA[],
  lang: OutputLanguage,
  /** Las frases las eligió el radiólogo ("Editar (IA)"): van todas, sin omitir ninguna. */
  todas = false,
): string | null {
  const hs = todas ? hallazgos(dictado) : hallazgosConclusion(dictado);
  if (!hs.length || !puntosIA.length) return null;
  const lineas: string[] = [];
  const cubiertos = new Set<Hallazgo>();
  let primeroGrave = false;
  for (const p of puntosIA) {
    const grupo = p.grupo.map((i) => hs[i]).filter(Boolean);
    if (!grupo.length) continue;
    grupo.forEach((h) => cubiertos.add(h));
    lineas.push(repararPunto(p.texto, grupo, dictado) ?? unirFrases(grupo));
    if (lineas.length === 1) primeroGrave = grupo.some((h) => h.gravedad === 0);
  }
  // Lo que la IA olvidó. Lo grave va arriba (un TEP no puede quedar en el
  // último punto): delante de todo si la IA no abrió con algo grave, y si
  // abrió bien, justo detrás, sin quitarle el sitio a lo principal. Lo demás
  // elegido por el radiólogo, al final.
  const graves = hs.filter((h) => h.gravedad === 0 && !cubiertos.has(h)).map((h) => pulir(aligerar(h.texto)));
  const resto = todas ? hs.filter((h) => h.gravedad !== 0 && !cubiertos.has(h)).map((h) => pulir(h.texto)) : [];
  lineas.splice(primeroGrave ? 1 : 0, 0, ...graves);
  lineas.push(...resto);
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

/* ── Conclusión por puntuación de cada hallazgo ─────────────────────────
   En lugar de pedir la conclusión entera de golpe, se pregunta por cada
   hallazgo si va a la conclusión y se lee la PROBABILIDAD del «sí». Así
   el orden en que se dictaron no influye, y la selección se decide con
   reglas fijas: lo grave entra siempre; el resto, si supera el umbral. El
   modelo solo agrupa y redacta lo seleccionado, y el orden lo dan la
   gravedad y la puntuación. */

/**
 * Activa la conclusión por puntuación en la versión local (con modelo
 * ajustado). Solo se activa si la evaluación muestra que mejora.
 */
export const CONCLUSION_PUNTUADA = false;

/** Umbral de inclusión, fijado de antemano (no ajustado con los casos de prueba). */
export const UMBRAL_INCLUSION = 0.5;

/** Pregunta de sí/no para el hallazgo i (base 0). El listado va primero para aprovechar la caché del motor. */
export function promptIncluir(frases: string[], i: number): { system: string; user: string } {
  const gr = frases.map((f) => gravedad(f));
  return {
    system:
      "Eres un radiólogo experto. Decide si un hallazgo debe figurar en la CONCLUSIÓN del informe. " +
      "Van a la conclusión los hallazgos patológicos con relevancia para el clínico o que requieren seguimiento o acción. " +
      "No van los hallazgos normales ni los incidentales sin repercusión. Responde solo «sí» o «no».",
    user: `HALLAZGOS:\n${frases.map((f, k) => `${k + 1}. ${f} [${ETIQUETA[gr[k]]}]`).join("\n")}\n\n¿Debe ir el hallazgo ${i + 1} a la conclusión?`,
  };
}

/**
 * Probabilidad de «sí» a partir de las probabilidades del primer token
 * (formato OpenAI: [{ token, logprob }]). null si no hay ni sí ni no.
 */
export function probabilidadSi(top: { token: string; logprob: number }[]): number | null {
  let si = 0, no = 0;
  for (const t of top) {
    const k = t.token.trim().toLowerCase().replace(/[«».,:]/g, "");
    if (["sí", "si", "yes", "sim"].includes(k)) si += Math.exp(t.logprob);
    else if (["no", "não", "nao"].includes(k)) no += Math.exp(t.logprob);
  }
  return si + no > 0 ? si / (si + no) : null;
}

/** Índices seleccionados: lo grave siempre; el resto si p ≥ umbral; si no queda nada, el más probable. */
export function seleccionarPorPuntuacion(probs: (number | null)[], graves: boolean[], umbral = UMBRAL_INCLUSION): number[] {
  const sel = probs.map((p, i) => i).filter((i) => graves[i] || (probs[i] ?? 0) >= umbral);
  if (sel.length || !probs.length) return sel;
  let mejor = 0;
  probs.forEach((p, i) => { if ((p ?? 0) > (probs[mejor] ?? 0)) mejor = i; });
  return [mejor];
}

/**
 * Agrupación del modelo sobre los seleccionados (índices del subconjunto)
 * → puntos con índices originales; lo seleccionado que el modelo no usó va
 * en un punto propio. Orden: gravedad (grave, relevante, incidental) y,
 * a igualdad, probabilidad media.
 */
export function ordenarPuntos(puntosSub: PuntoIA[], sel: number[], rangoGravedad: number[], probs: (number | null)[], frases: string[]): PuntoIA[] {
  const usados = new Set<number>();
  const puntos: PuntoIA[] = [];
  for (const p of puntosSub) {
    const grupo = p.grupo.map((k) => sel[k]).filter((i) => i !== undefined && !usados.has(i));
    if (!grupo.length) continue;
    grupo.forEach((i) => usados.add(i));
    puntos.push({ grupo, texto: p.texto });
  }
  for (const i of sel) if (!usados.has(i)) puntos.push({ grupo: [i], texto: frases[i] });
  const clave = (p: PuntoIA) => [Math.min(...p.grupo.map((i) => rangoGravedad[i])), -p.grupo.reduce((s, i) => s + (probs[i] ?? 0), 0) / p.grupo.length];
  return puntos
    .map((p, k) => ({ p, k, c: clave(p) }))
    .sort((a, b) => a.c[0] - b.c[0] || a.c[1] - b.c[1] || a.k - b.k)
    .map((x) => x.p);
}
