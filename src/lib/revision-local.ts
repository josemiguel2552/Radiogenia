/**
 * Variantes de la conclusión local EN EVALUACIÓN: la app todavía no las usa.
 *   - etiquetas: el prompt de siempre, con las etiquetas de gravedad corregidas;
 *   - estricta: además, instrucciones para acertar el primer punto y no
 *     incluir nunca lo incidental;
 *   - breve: además, puntos cortos y solo con la medida principal.
 *
 * Antes se probaron tres dobles revisiones (reglas, repaso siempre y repaso
 * dirigido): ninguna mejoró al modelo; ver la publicación comparacion-revision.
 */
import { promptConclusion } from "./informe-ia-local";

export type Mensaje = { role: "system" | "user" | "assistant"; content: string };
export const VARIANTES = ["etiquetas", "estricta", "breve"] as const;
export type Variante = (typeof VARIANTES)[number];

const ESTRICTAS =
  "\nPRIMER PUNTO: el hallazgo que responde al motivo del estudio o que obliga a actuar antes. Si hay alguno [grave], el primer punto es el [grave] más importante; si no, el [relevante] de mayor repercusión. Nunca empieces por algo crónico, estable o ya conocido si hay algo nuevo o activo." +
  "\nPROHIBIDO incluir hallazgos [incidental], ni en un punto propio ni añadidos a otro, salvo que TODOS sean [incidental].";

const BREVES =
  "\nBREVE: cada punto en una sola frase de 25 palabras como máximo. Sintetiza: el hallazgo, dónde está y su medida principal; no repitas la descripción (realce, márgenes, señal, medidas secundarias) si se entiende sin ella. Lo que es de un mismo proceso cabe en un punto, pero no juntes procesos distintos.";

/** `frases` en orden canónico, como en la app. */
export function mensajesVariante(frases: string[], variante: Variante): Mensaje[] {
  const { system, user } = promptConclusion(frases, false, true);
  return [
    { role: "system", content: system + (variante === "etiquetas" ? "" : ESTRICTAS) + (variante === "breve" ? BREVES : "") },
    { role: "user", content: user },
  ];
}
