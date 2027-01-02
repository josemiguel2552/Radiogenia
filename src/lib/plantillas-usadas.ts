/**
 * Las plantillas que más se usan en este ordenador. Solo se guarda el
 * identificador y cuántas veces, nunca nada del informe.
 */
const CLAVE = "radiogenai_plantillas_usadas";
/** Lleva el `detail` con el id: el panel de informes la selecciona. */
export const USAR_PLANTILLA = "radiogenai:usar-plantilla";

export const USO_CAMBIADO = "radiogenai:uso-plantillas";

type Uso = Record<string, { n: number; t: number }>;

function leer(): Uso {
  try {
    const v = JSON.parse(localStorage.getItem(CLAVE) || "{}");
    return v && typeof v === "object" && !Array.isArray(v) ? v : {};
  } catch { return {}; }
}

export function anotarUso(id: string) {
  const uso = leer();
  uso[id] = { n: (uso[id]?.n || 0) + 1, t: Date.now() };
  try { localStorage.setItem(CLAVE, JSON.stringify(uso)); window.dispatchEvent(new Event(USO_CAMBIADO)); } catch { /* sin sitio: no pasa nada */ }
}

/** De más a menos usada; a igualdad, la más reciente. */
export function masUsadas(max = 6): string[] {
  return Object.entries(leer()).sort(([, a], [, b]) => b.n - a.n || b.t - a.t).slice(0, max).map(([id]) => id);
}
