/**
 * Segunda pasada sobre la conclusión del modelo local.
 *
 * EN EVALUACIÓN: la app todavía no la usa. Hay tres formas de pedirle al
 * modelo que lo haga mejor, y se comparan entre sí y con no hacer nada:
 *   - reglas: las mismas comprobaciones, escritas en el prompt inicial;
 *   - revisión: siempre se le devuelve su borrador para que lo repase;
 *   - dirigida: el código busca fallos concretos y, solo si los hay, se le
 *     dicen uno a uno. Un modelo pequeño corrige mejor un fallo señalado
 *     que el encargo genérico de "revisa si está bien".
 */
import { hallazgos } from "./informe-local";
import { leerConclusion, negacionesNoDictadas, promptConclusion, puntoFiel, type PuntoIA } from "./informe-ia-local";

export type Mensaje = { role: "system" | "user" | "assistant"; content: string };
export type Variante = "referencia" | "reglas" | "revision" | "dirigida";

const COMPROBACIONES = [
  "Todo hallazgo [grave] aparece, y el primer punto contiene el más grave.",
  "Los hallazgos del mismo proceso, o del mismo órgano y de la misma naturaleza, van juntos en un solo punto.",
  "Ningún hallazgo [incidental] aparece si hay otros más importantes, salvo que cambie el manejo.",
  "Cada lado, órgano, segmento y medida es exactamente el del hallazgo.",
  "No hay ninguna frase negativa (\"sin…\", \"no…\", \"without…\") que no esté escrita en los hallazgos.",
];
const lista = (xs: string[]) => xs.map((x) => `- ${x}`).join("\n");

/** Primera pasada. Con reglas, las comprobaciones van detrás de las instrucciones de siempre. */
export function mensajesConclusion(frases: string[], conReglas = false): Mensaje[] {
  const { system, user } = promptConclusion(frases, false, true);
  return [
    { role: "system", content: conReglas ? `${system}\nAntes de responder, comprueba:\n${lista(COMPROBACIONES)}` : system },
    { role: "user", content: user },
  ];
}

const CIERRE = "Devuelve la conclusión completa con el mismo formato (una línea por punto, los números entre corchetes y después el texto), sin explicaciones. Lo que ya esté bien, déjalo igual.";

export function mensajesRevision(frases: string[], borrador: string): Mensaje[] {
  return [
    ...mensajesConclusion(frases),
    { role: "assistant", content: borrador },
    { role: "user", content: `Revisa tu conclusión frente a los hallazgos y corrige lo que no cumpla:\n${lista(COMPROBACIONES)}\n${CIERRE}` },
  ];
}

/** Los fallos que el código puede señalar con certeza razonable, dichos para el modelo. */
export function fallosDetectados(frases: string[], puntos: PuntoIA[]): string[] {
  const hs = frases.map((f) => hallazgos(f)[0]);
  const dictado = frases.join("\n");
  const fallos: string[] = [];
  const usados = new Set(puntos.flatMap((p) => p.grupo));
  const nums = (is: number[]) => is.map((i) => i + 1).join(", ");
  const de = (g: number) => frases.map((_, i) => i).filter((i) => hs[i]?.gravedad === g);

  const faltan = de(0).filter((i) => !usados.has(i));
  if (faltan.length) fallos.push(`Falta incluir lo grave: hallazgo ${nums(faltan)}.`);
  if (puntos[0] && de(0).length && !puntos[0].grupo.some((i) => hs[i]?.gravedad === 0)) {
    fallos.push(`El primer punto debe contener un hallazgo grave (${nums(de(0))}).`);
  }
  puntos.forEach((p, k) => {
    const negativas = negacionesNoDictadas(p.texto, dictado);
    if (negativas.length) fallos.push(`El punto ${k + 1} afirma algo que no está en los hallazgos: "${negativas.join(" ")}". Quítalo.`);
    else if (!puntoFiel(p.texto, p.grupo.map((i) => hs[i]).filter(Boolean), dictado)) {
      fallos.push(`El punto ${k + 1} no coincide con sus hallazgos (${nums(p.grupo)}): usa solo sus palabras, medidas y lados.`);
    }
  });
  const sobran = [...usados].filter((i) => hs[i]?.gravedad === 2).sort((a, b) => a - b);
  if (sobran.length && [...usados].some((i) => hs[i] && hs[i].gravedad < 2)) {
    fallos.push(`Quita lo incidental sin consecuencia clínica: hallazgo ${nums(sobran)}.`);
  }
  // Dos puntos del mismo órgano suelen ser uno partido en dos.
  const organos = puntos.map((p) => new Set(p.grupo.flatMap((i) => hs[i]?.organos ?? [])));
  for (let a = 0; a < puntos.length; a++) for (let b = a + 1; b < puntos.length; b++) {
    if ([...organos[a]].some((o) => organos[b].has(o))) fallos.push(`Los puntos ${a + 1} y ${b + 1} tratan del mismo órgano: únelos en uno si son el mismo proceso.`);
  }
  if (puntos.length > 4) fallos.push("Hay más de 4 puntos: agrupa los que tengan relación.");
  return fallos;
}

export function mensajesDirigida(frases: string[], borrador: string, fallos: string[]): Mensaje[] {
  return [
    ...mensajesConclusion(frases),
    { role: "assistant", content: borrador },
    { role: "user", content: `Corrige estos fallos de tu conclusión:\n${lista(fallos)}\n${CIERRE}` },
  ];
}

/**
 * El texto con el que quedarse. La corrección solo vale si se puede leer y
 * no pierde nada grave que el borrador sí tenía: revisar no puede empeorar
 * lo que más importa.
 */
export function elegirCorreccion(frases: string[], borrador: string, corregida: string): string {
  const graves = frases.map((f, i) => (hallazgos(f)[0]?.gravedad === 0 ? i : -1)).filter((i) => i >= 0);
  const antes = new Set(leerConclusion(borrador, frases.length).flatMap((p) => p.grupo));
  const ahora = leerConclusion(corregida, frases.length);
  const despues = new Set(ahora.flatMap((p) => p.grupo));
  if (!ahora.length || graves.some((i) => antes.has(i) && !despues.has(i))) return borrador;
  return corregida;
}
