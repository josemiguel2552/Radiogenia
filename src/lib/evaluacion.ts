/**
 * Evaluación ciega de conclusiones por radiólogos.
 *
 * Los evaluadores entran con un enlace secreto (/evaluacion/<token>). Solo
 * se guarda el hash del token. La API de los evaluadores nunca devuelve qué
 * versión es cada conclusión: esa clave solo la ve el administrador.
 */
import { createHash, randomBytes } from "crypto";

export const ESCALAS = ["correccion", "exhaustividad", "priorizacion", "agrupacion", "global"] as const;
export type Escala = (typeof ESCALAS)[number];

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function nuevoToken(): string {
  return randomBytes(24).toString("base64url");
}

/** Formato del fichero que sube el administrador (generado fuera, con los casos anonimizados). */
export interface EstudioSubido {
  nombre: string;
  casos: { id: string; hallazgos: string[]; conclusiones: { codigo: string; texto: string; versiones: string[] }[] }[];
  evaluadores: { nombre: string; casos: string[] }[];
}

/** Comprueba el fichero antes de guardarlo. Devuelve el primer problema, o null. */
export function validarEstudio(e: EstudioSubido): string | null {
  if (!e || typeof e.nombre !== "string" || !e.nombre.trim()) return "Falta el nombre del estudio.";
  if (!Array.isArray(e.casos) || !e.casos.length) return "No hay casos.";
  const ids = new Set<string>();
  for (const c of e.casos) {
    if (!c.id || ids.has(c.id)) return `Caso sin id o repetido: ${c.id}`;
    ids.add(c.id);
    if (!Array.isArray(c.hallazgos) || !c.hallazgos.length) return `El caso ${c.id} no tiene hallazgos.`;
    if (!Array.isArray(c.conclusiones) || c.conclusiones.length < 2) return `El caso ${c.id} necesita al menos 2 conclusiones.`;
    const cods = new Set(c.conclusiones.map((x) => x.codigo));
    if (cods.size !== c.conclusiones.length) return `Códigos repetidos en ${c.id}.`;
    if (c.conclusiones.some((x) => !Array.isArray(x.versiones) || !x.versiones.length)) return `Conclusión sin versión en ${c.id}.`;
  }
  if (!Array.isArray(e.evaluadores) || !e.evaluadores.length) return "No hay evaluadores.";
  for (const ev of e.evaluadores) {
    if (!ev.nombre?.trim()) return "Evaluador sin nombre.";
    for (const id of ev.casos || []) if (!ids.has(id)) return `Caso asignado inexistente: ${id}`;
  }
  return null;
}
