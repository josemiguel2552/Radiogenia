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

/** Errores frente al dictado que el evaluador puede marcar en cada conclusión. "ninguno" excluye al resto. */
export const ERRORES = ["ninguno", "no_dictado", "lateralidad", "sentido", "omision_grave", "otro"] as const;
export const GRAVEDADES = ["grave", "relevante", "incidental"] as const;

/** Normaliza la lista de errores marcada: solo valores conocidos, sin repetir, y "ninguno" solo. */
export function normalizarErrores(x: unknown): string[] | null {
  if (!Array.isArray(x)) return null;
  const v = [...new Set(x.map(String))].filter((e) => (ERRORES as readonly string[]).includes(e));
  if (!v.length) return null;
  return v.includes("ninguno") ? (v.length === 1 ? v : null) : v;
}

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
  // Los evaluadores son opcionales: se pueden añadir después, uno a uno.
  for (const ev of e.evaluadores || []) {
    if (!ev.nombre?.trim()) return "Evaluador sin nombre.";
    for (const id of ev.casos || []) if (!ids.has(id)) return `Caso asignado inexistente: ${id}`;
  }
  return null;
}

/**
 * Casos para un evaluador nuevo: primero los que menos evaluaciones
 * tienen (a igualdad, al azar), para que cada caso lo valoren al menos dos
 * radiólogos según se van sumando evaluadores. Devuelve el orden en que se
 * le mostrarán, mezclado.
 */
export function asignarCasos(todos: string[], asignados: string[][], n: number, azar: () => number = Math.random): string[] {
  const cuenta = new Map(todos.map((c) => [c, 0]));
  for (const lista of asignados) for (const c of lista) cuenta.set(c, (cuenta.get(c) || 0) + 1);
  const orden = todos.map((c) => ({ c, k: cuenta.get(c) || 0, r: azar() })).sort((a, b) => a.k - b.k || a.r - b.r);
  const elegidos = orden.slice(0, Math.min(n, todos.length)).map((x) => x.c);
  for (let i = elegidos.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [elegidos[i], elegidos[j]] = [elegidos[j], elegidos[i]]; }
  return elegidos;
}
