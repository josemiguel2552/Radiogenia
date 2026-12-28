/**
 * Variantes de la conclusión local EN EVALUACIÓN: la app todavía no las usa.
 *   - etiquetas: el prompt de siempre, con las etiquetas de gravedad corregidas;
 *   - estricta: además, instrucciones para acertar el primer punto y no
 *     incluir nunca lo incidental;
 *   - filtrada: además, lo incidental ni siquiera se le enseña al modelo
 *     (si hay algo más importante). Es la única que lo GARANTIZA.
 *
 * Antes se probaron tres dobles revisiones (reglas, repaso siempre y repaso
 * dirigido): ninguna mejoró al modelo; ver la publicación comparacion-revision.
 */
import { gravedad } from "./informe-local";
import { promptConclusion } from "./informe-ia-local";

export type Mensaje = { role: "system" | "user" | "assistant"; content: string };
export const VARIANTES = ["etiquetas", "estricta", "filtrada"] as const;
export type Variante = (typeof VARIANTES)[number];

const ESTRICTAS =
  "\nPRIMER PUNTO: el hallazgo que responde al motivo del estudio o que obliga a actuar antes. Si hay alguno [grave], el primer punto es el [grave] más importante; si no, el [relevante] de mayor repercusión. Nunca empieces por algo crónico, estable o ya conocido si hay algo nuevo o activo." +
  "\nPROHIBIDO incluir hallazgos [incidental], ni en un punto propio ni añadidos a otro, salvo que TODOS sean [incidental].";

/** `frases` en orden canónico: lo incidental va al final, así que filtrarlo no cambia la numeración. */
export function mensajesVariante(frases: string[], variante: Variante): Mensaje[] {
  const importan = frases.filter((f) => gravedad(f) < 2);
  const { system, user } = promptConclusion(variante === "filtrada" && importan.length ? importan : frases, false, true);
  return [
    { role: "system", content: variante === "etiquetas" ? system : system + ESTRICTAS },
    { role: "user", content: user },
  ];
}
