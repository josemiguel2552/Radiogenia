import { plegar } from "./informe-local";

/**
 * Puntos de la conclusión que parecen repetir los datos clínicos en vez de
 * hallazgos del estudio. Comprobación determinista, de respaldo de la regla
 * del prompt: un punto se señala cuando al menos dos de sus palabras de
 * contenido vienen de los datos clínicos y no aparecen en los hallazgos, y
 * esas palabras son la mitad o más de las suyas.
 */
const VACIAS = new Set(("sin con para por los las del una uno unos unas que como mas muy este esta estos estas entre sobre tras desde hasta " +
  "the with without and for from this that these those into over under after " +
  "sem com para pelo pela dos das uma umas que como mais muito este esta entre sobre").split(" "));

const raiz = (w: string) => w.slice(0, 6);
function palabras(t: string): string[] {
  return plegar(t).split(/[^a-z0-9]+/).filter((w) => w.length >= 5 && !VACIAS.has(w) && !/^\d+$/.test(w)).map(raiz);
}

export function puntosDeContextoClinico(conclusion: string, hallazgos: string, clinica: string): { punto: number; texto: string; palabras: string[] }[] {
  if (!clinica.trim()) return [];
  const enHallazgos = new Set(palabras(hallazgos));
  const enClinica = new Set(palabras(clinica));
  const puntos = conclusion.split("\n").map((l) => l.trim()).filter(Boolean);
  const res: { punto: number; texto: string; palabras: string[] }[] = [];
  puntos.forEach((linea, i) => {
    const ws = [...new Set(palabras(linea.replace(/^\d+[.)]\s*/, "")))];
    if (!ws.length) return;
    const ajenas = ws.filter((w) => enClinica.has(w) && !enHallazgos.has(w));
    if (ajenas.length >= 2 && ajenas.length / ws.length >= 0.5) res.push({ punto: i + 1, texto: linea, palabras: ajenas });
  });
  return res;
}

/** Aviso legible para la revisión de la conclusión. */
export function avisoContextoClinico(lang: string, puntos: number[]): string {
  const lista = puntos.join(", ");
  if (lang === "en") return `Point(s) ${lista} seem to repeat the clinical data rather than findings described in the study. Clinical data only guide the conclusion; check and remove them if they are not findings.`;
  if (lang === "pt") return `O(s) ponto(s) ${lista} parece(m) repetir os dados clínicos e não achados descritos no exame. Os dados clínicos só orientam a conclusão; verifique e retire-os se não forem achados.`;
  return `El/los punto(s) ${lista} parece(n) repetir los datos clínicos y no hallazgos descritos en el estudio. Los datos clínicos solo orientan la conclusión; revísalo y quítalo si no es un hallazgo.`;
}
