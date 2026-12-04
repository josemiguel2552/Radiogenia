/**
 * Evaluación de los modelos locales (base y ajustes finos).
 *
 * NO es un test normal: solo se ejecuta cuando el flujo "Comparar modelos
 * locales" le pasa EVAL_AJUSTE_URL (un llama-server arrancado) y
 * EVAL_AJUSTE_DATOS (los casos de evaluación, descargados de Together; nunca
 * están en el repositorio, que es público). En cualquier otra ejecución se
 * salta.
 *
 * Escribe UNA línea JSON por caso con puntuaciones NUMÉRICAS y metadatos
 * (origen, idioma, complejidad, región, pareja de robustez). Ni las frases
 * ni las respuestas del modelo salen del runner: son casos clínicos. La
 * estadística (intervalos, comparaciones emparejadas, Holm) la calcula el
 * paso de resumen, que reúne los ficheros de las cuatro configuraciones.
 */
import { describe, it } from "vitest";
import { appendFileSync, readFileSync, writeFileSync } from "fs";
import { request as httpRequest } from "http";
import { request as httpsRequest } from "https";
import { deshacerOrden, leerColocacion, leerConclusion, montarConclusion, ordenCanonico, ordenarPuntos, probabilidadSi, promptConclusion, promptIncluir, puntoFiel, seleccionarPorPuntuacion } from "../informe-ia-local";
import { hallazgos, inventa, medidas, plegar } from "../informe-local";

const URL_MODELO = process.env.EVAL_AJUSTE_URL;
const DATOS = process.env.EVAL_AJUSTE_DATOS;
const MODO = process.env.EVAL_AJUSTE_MODO || "base";          // "base" (prompt con ejemplos) | otro (compacto)
const ETIQUETA = process.env.EVAL_AJUSTE_ETIQUETA || MODO;
const N = Number(process.env.EVAL_AJUSTE_N || 1e9);
// Reparto entre varios servidores: "k/n" evalúa solo las líneas con
// línea % n == k. Las métricas completas se recalculan después juntando
// las respuestas de todas las partes (EVAL_AJUSTE_CACHE).
const [PARTE, PARTES] = (process.env.EVAL_AJUSTE_PARTE || "0/1").split("/").map(Number);
// EVAL_AJUSTE_LINEAS="3,17,40": solo esas líneas (para completar lo que faltó).
const LINEAS = process.env.EVAL_AJUSTE_LINEAS ? new Set(process.env.EVAL_AJUSTE_LINEAS.split(",").filter(Boolean).map(Number)) : null;
const enParte = (linea: number) => (LINEAS ? LINEAS.has(linea) : true) && linea % PARTES === PARTE;
const REALES = Number(process.env.EVAL_AJUSTE_REALES || 1e9);
const SALIDA = process.env.EVAL_AJUSTE_SALIDA || "eval-ajuste.json";

type Msg = { role: string; content: string };

// Re-evaluación sin modelo: respuestas guardadas de una ejecución anterior
// (mismo orden de casos), para recalcular métricas corregidas.
const CACHE: Map<number, { respuesta: string; segundos?: number; tokens?: number; probs?: (number | null)[] }> | null = process.env.EVAL_AJUSTE_CACHE
  ? new Map(readFileSync(process.env.EVAL_AJUSTE_CACHE, "utf8").split("\n").filter(Boolean).map((l) => { const x = JSON.parse(l); return [x.linea, x]; }))
  : null;
let lineaActual = -1;

async function preguntar(messages: Msg[], extra: Record<string, unknown> = {}): Promise<{ texto: string; segundos: number; tokens: number; top?: { token: string; logprob: number }[] }> {
  if (CACHE) { const x = CACHE.get(lineaActual); return { texto: x?.respuesta ?? "", segundos: x?.segundos ?? 0, tokens: x?.tokens ?? 0 }; }
  const t0 = Date.now();
  // http y no fetch: fetch corta a los 5 minutos sin respuesta, y un modelo
  // grande en CPU tarda más en las preguntas largas.
  // EVAL_AJUSTE_MODELO / EVAL_AJUSTE_API_KEY: para evaluar en un servidor
  // remoto con API compatible (p. ej., un endpoint dedicado con gráfica).
  const cuerpo = JSON.stringify({ ...(process.env.EVAL_AJUSTE_MODELO ? { model: process.env.EVAL_AJUSTE_MODELO } : {}), messages, temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false }, ...(process.env.EVAL_AJUSTE_SIN_RAZONAR ? { reasoning_effort: "none" } : {}), ...extra });
  const request = URL_MODELO!.startsWith("https:") ? httpsRequest : httpRequest;
  const cabeceras: Record<string, string | number> = { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(cuerpo) };
  if (process.env.EVAL_AJUSTE_API_KEY) cabeceras.Authorization = `Bearer ${process.env.EVAL_AJUSTE_API_KEY}`;
  const intento = () => new Promise<{ ok: boolean; texto: string }>((resolve) => {
    const req = request(`${URL_MODELO}/v1/chat/completions`, { method: "POST", headers: cabeceras }, (res) => {
      let t = ""; res.setEncoding("utf8"); res.on("data", (c) => (t += c)); res.on("end", () => resolve({ ok: (res.statusCode || 0) < 400, texto: t }));
    });
    req.setTimeout(0); req.on("error", () => resolve({ ok: false, texto: "" })); req.end(cuerpo);
  });
  // Un servidor remoto puede fallar puntualmente (saturación): hasta 4
  // intentos, para no contar como respuesta vacía un error de red.
  let res = await intento();
  for (let i = 1; i < 4 && !res.ok; i++) { await new Promise((r) => setTimeout(r, 5000 * i)); res = await intento(); }
  const { ok, texto: bruto } = res;
  const segundos = (Date.now() - t0) / 1000;
  if (!ok) return { texto: "", segundos, tokens: 0 };
  const d = JSON.parse(bruto);
  return {
    texto: String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, ""),
    segundos,
    tokens: Number(d.usage?.completion_tokens || 0),
    top: d.choices?.[0]?.logprobs?.content?.[0]?.top_logprobs,
  };
}

/* ── Métricas elementales ─────────────────────────────────────────────── */

const f1 = (a: Set<number>, b: Set<number>) => {
  if (!a.size && !b.size) return 1;
  const inter = [...a].filter((x) => b.has(x)).length;
  return inter ? (2 * inter) / (a.size + b.size) : 0;
};

/** Índice de Rand ajustado entre dos particiones de los mismos elementos. */
export function ari(a: Map<number, number>, b: Map<number, number>): number {
  const items = [...a.keys()].filter((k) => b.has(k));
  const n = items.length;
  if (n < 2) return 1;
  const c2 = (x: number) => (x * (x - 1)) / 2;
  const tabla = new Map<string, number>(), filas = new Map<number, number>(), cols = new Map<number, number>();
  for (const i of items) {
    const k = `${a.get(i)}|${b.get(i)}`;
    tabla.set(k, (tabla.get(k) || 0) + 1);
    filas.set(a.get(i)!, (filas.get(a.get(i)!) || 0) + 1);
    cols.set(b.get(i)!, (cols.get(b.get(i)!) || 0) + 1);
  }
  const sumIJ = [...tabla.values()].reduce((s, x) => s + c2(x), 0);
  const sumA = [...filas.values()].reduce((s, x) => s + c2(x), 0);
  const sumB = [...cols.values()].reduce((s, x) => s + c2(x), 0);
  const esperado = (sumA * sumB) / c2(n);
  const maximo = (sumA + sumB) / 2;
  return maximo === esperado ? 1 : (sumIJ - esperado) / (maximo - esperado);
}

/** Tau de Kendall entre dos ordenaciones (rango por elemento). */
export function kendall(a: Map<number, number>, b: Map<number, number>): number | null {
  const items = [...a.keys()].filter((k) => b.has(k));
  let c = 0, d = 0;
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const x = Math.sign(a.get(items[i])! - a.get(items[j])!), y = Math.sign(b.get(items[i])! - b.get(items[j])!);
    if (x === 0 || y === 0) continue;
    if (x === y) c++; else d++;
  }
  return c + d ? (c - d) / (c + d) : null;
}

const palabrasDe = (t: string) => plegar(t).split(/[^a-z0-9]+/).filter(Boolean);
/** ROUGE-L (F) entre dos textos, por palabras. */
export function rougeL(a: string, b: string): number {
  const x = palabrasDe(a), y = palabrasDe(b);
  if (!x.length || !y.length) return 0;
  const dp = Array.from({ length: x.length + 1 }, () => new Array(y.length + 1).fill(0));
  for (let i = 1; i <= x.length; i++) for (let j = 1; j <= y.length; j++)
    dp[i][j] = x[i - 1] === y[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  const l = dp[x.length][y.length], p = l / x.length, r = l / y.length;
  return p + r ? (2 * p * r) / (p + r) : 0;
}
/** chrF (n-gramas de caracteres hasta 6, beta 2). */
export function chrF(hip: string, ref: string): number {
  const norm = (t: string) => plegar(t).replace(/\s+/g, " ").trim();
  const h = norm(hip), r = norm(ref);
  let pr = 0, rc = 0, k = 0;
  for (let n = 1; n <= 6; n++) {
    const grams = (t: string) => { const m = new Map<string, number>(); for (let i = 0; i + n <= t.length; i++) { const g = t.slice(i, i + n); m.set(g, (m.get(g) || 0) + 1); } return m; };
    const gh = grams(h), gr = grams(r);
    const th = [...gh.values()].reduce((a, b) => a + b, 0), tr = [...gr.values()].reduce((a, b) => a + b, 0);
    if (!th || !tr) continue;
    let m = 0; for (const [g, c] of gh) m += Math.min(c, gr.get(g) || 0);
    pr += m / th; rc += m / tr; k++;
  }
  if (!k) return 0;
  pr /= k; rc /= k;
  const b2 = 4;
  return pr + rc ? ((1 + b2) * pr * rc) / (b2 * pr + rc) : 0;
}

const esIngles = (t: string) => (t.match(/\b(the|with|of|and|in)\b/gi) || []).length > (t.match(/\b(de|del|con|los|las|en el)\b/gi) || []).length;

/** Región anatómica de una sección (etiqueta en español o inglés). */
export function region(seccion: string): string {
  const s = plegar(seccion);
  if (/cerebr|craneo|ventric|supratent|infratent|senos|orbita|silla|fosa posterior|brain|skull|sinus/.test(s)) return "neuro";
  if (/tiroid|cuello|cervical|parotid|laring|faring|thyroid|neck/.test(s)) return "cabeza-cuello";
  if (/mama|axil|breast/.test(s)) return "mama";
  if (/pulm|pleur|mediast|coraz|pericard|traque|bronqu|esofag|torax|diafrag|arterias pulmonares|lung|pleura|heart|chest|thora|trache|esophag/.test(s)) return "torax";
  if (/uter|ovari|anex|prostat|vesicul seminal|pelv|recto|sigma|ovar|uterus|prostate/.test(s)) return "pelvis";
  if (/higad|bazo|pancrea|rinon|suprarren|vesicula|biliar|periton|retroperit|estomag|intestin|colon|vejiga|porta|aorta abdominal|liver|spleen|pancrea|kidney|adrenal|gallbladder|bowel|bladder|abdom/.test(s)) return "abdomen";
  if (/ose|hueso|vertebr|menisc|ligament|tendon|cartilag|articul|muscul|partes blandas|rodilla|hombro|cadera|disco|bone|spine|joint|tendon|ligament|menisc/.test(s)) return "musculoesqueletico";
  return "otra";
}

/**
 * Gravedad corregida para el análisis de sensibilidad. La regla automática
 * de la app marcaba como graves, entre otros, "Benign (<5 % malignancy)"
 * (por contener "malignancy") y las adenopatías descritas como estables o
 * subcentimétricas. Aquí: un hallazgo es grave si la regla lo dice Y no es
 * benigno/negativo Y no es una adenopatía estable o subcentimétrica.
 */
export function esGraveCorregido(texto: string, etiqueta: string): boolean {
  if (etiqueta !== "grave") return false;
  const t = plegar(texto);
  if (/benign|benigno|no (malignancy|maligno)|<\s*\d+\s*%/.test(t)) return false;
  if (/(adenopat|lymph ?node|lymphadenopath|ganglio)/.test(t) && /(stable|estable|unchanged|sin cambios|subcentimet|reactiv)/.test(t)) return false;
  return true;
}

/* ── Evaluación ────────────────────────────────────────────────────────── */

describe.skipIf(!URL_MODELO || !DATOS)("evaluación de modelos locales", () => {
  it(`configuración ${ETIQUETA}`, async () => {
    const todos = readFileSync(DATOS!, "utf8").split("\n").filter(Boolean)
      .map((l, i) => ({ ...(JSON.parse(l) as { messages: Msg[] }), linea: i, real: i < REALES }));
    const conc = todos.filter((e) => e.messages[1].content.includes("CONCLUSIÓN:")).slice(0, N);
    const col = todos.filter((e) => e.messages[1].content.includes("SECCIONES:")).slice(0, N);
    const filas: Record<string, unknown>[] = [];
    const seleccion = new Map<number, Set<string>>();
    const frasesDe = new Map<number, string[]>();
    // Respuestas en bruto, para la tabla caso por caso. El flujo las CIFRA
    // antes de guardarlas: son texto clínico y el repositorio es público.
    const respuestas: { linea: number; respuesta: string; final?: string; segundos?: number; tokens?: number; probs?: (number | null)[] }[] = [];

    // Parejas de robustez: una variación (no real) y el caso real del que
    // sale, reconocidas por sus frases. Se guardan solo los números de línea.
    const frasesConc = (u: string) => [...u.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
    const clave = (xs: string[]) => [...xs].sort().join("\u0001");
    const realesConc = conc.filter((e) => e.real).map((e) => ({ linea: e.linea, frases: frasesConc(e.messages[1].content) }));
    const parejaDe = (frases: string[]): { linea: number; tipo: string } | null => {
      const k = clave(frases);
      for (const r of realesConc) {
        if (clave(r.frases) === k) return { linea: r.linea, tipo: "orden" };
        if (r.frases.length < frases.length && r.frases.every((f) => frases.includes(f))) return { linea: r.linea, tipo: "distractores" };
      }
      return null;
    };

    for (const e of conc) {
      if (!enParte(e.linea)) continue;
      const user = e.messages[1].content;
      const frases = frasesConc(user);
      const etiquetas = [...user.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. .* \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
      lineaActual = e.linea;
      let r: { texto: string; segundos: number; tokens: number };
      let pred: ReturnType<typeof leerConclusion>;
      let probs: (number | null)[] | undefined;
      if (MODO === "puntuado") {
        // Técnica de puntuación: sí/no por hallazgo, selección por reglas,
        // el modelo solo agrupa lo seleccionado, orden por gravedad.
        const enCache = CACHE?.get(e.linea)?.probs;
        let seg = 0;
        if (enCache) probs = enCache;
        else {
          probs = [];
          for (let i = 0; i < frases.length; i++) {
            const pi = promptIncluir(frases, i);
            const ri = await preguntar([{ role: "system", content: pi.system }, { role: "user", content: pi.user }], { max_tokens: 1, logprobs: true, top_logprobs: 10 });
            seg += ri.segundos;
            probs.push(ri.top ? probabilidadSi(ri.top) : (/^\s*s[ií]/i.test(ri.texto) ? 1 : /^\s*no/i.test(ri.texto) ? 0 : null));
          }
        }
        const rangoG = etiquetas.map((g) => (g === "grave" ? 0 : g === "relevante" ? 1 : 2));
        const sel = seleccionarPorPuntuacion(probs, etiquetas.map((g) => g === "grave"));
        const sub = sel.map((i) => frases[i]);
        const pc = promptConclusion(sub, true, true);
        const rc = await preguntar([{ role: "system", content: pc.system }, { role: "user", content: pc.user }]);
        r = { texto: rc.texto, segundos: rc.segundos + seg, tokens: rc.tokens };
        pred = ordenarPuntos(leerConclusion(rc.texto, sub.length), sel, rangoG, probs, frases);
      } else {
        // EVAL_AJUSTE_CANONICO=1 (o MODO "canonico"): los hallazgos van al
        // modelo en orden canónico (gravedad y texto) y la respuesta vuelve a
        // la numeración del dictado. Las instrucciones son las de cada modo.
        const canon = MODO === "canonico" || process.env.EVAL_AJUSTE_CANONICO === "1";
        const orden = canon ? ordenCanonico(frases) : frases.map((_, i) => i);
        const fr = orden.map((i) => frases[i]);
        const prompt = MODO === "base" ? promptConclusion(fr) : promptConclusion(fr, false, true);
        r = await preguntar([{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }]);
        pred = deshacerOrden(leerConclusion(r.texto, frases.length), orden);
      }
      const oro = leerConclusion(e.messages[2].content, frases.length);
      const hs = frases.map((t) => hallazgos(t)[0]);
      const P = new Set(pred.flatMap((p) => p.grupo)), O = new Set(oro.flatMap((p) => p.grupo));
      const inter = [...P].filter((i) => O.has(i)).length;
      const peso = (i: number) => (etiquetas[i] === "grave" ? 3 : etiquetas[i] === "relevante" ? 2 : 1);
      const pesoO = [...O].reduce((s, i) => s + peso(i), 0);
      const pares = (ps: typeof oro) => new Set(ps.flatMap((p) => p.grupo.flatMap((a) => p.grupo.filter((b) => b > a).map((b) => a * 1000 + b))));
      const particion = (ps: typeof oro) => new Map(ps.flatMap((p, k) => p.grupo.map((i) => [i, k] as [number, number])));
      const rango = (ps: typeof oro) => new Map(ps.flatMap((p, k) => p.grupo.map((i) => [i, k] as [number, number])));
      const medidasOk = new Set(frases.flatMap((f) => medidas(f)));
      const fieles: number[] = pred.map((p) => (puntoFiel(p.texto, p.grupo.map((i) => hs[i]).filter(Boolean), frases.join("\n")) ? 1 : 0));
      // Texto: cada punto del modelo con el punto del radiólogo con el que más hallazgos comparte.
      const alineados = pred.map((p) => {
        let mejor: (typeof oro)[number] | null = null, m = 0;
        for (const o of oro) { const c = p.grupo.filter((i) => o.grupo.includes(i)).length; if (c > m) { m = c; mejor = o; } }
        return mejor ? { rouge: rougeL(p.texto, mejor.texto), chrf: chrF(p.texto, mejor.texto) } : null;
      }).filter(Boolean) as { rouge: number; chrf: number }[];
      // Informe final tras las salvaguardas de la app.
      const dictado = frases.join("\n");
      const final = pred.length ? montarConclusion(dictado, pred, "es") : null;
      const lineasFinal = (final || "").split("\n").filter(Boolean).map((l) => l.replace(/^\d+\.\s*/, ""));
      const alucFinal: number[] = lineasFinal.map((l) => (inventa(l, dictado) || medidas(l).some((m) => !medidasOk.has(m)) ? 1 : 0));
      const intervenciones = pred.filter((p, k) => !fieles[k]).length + (final ? Math.max(0, lineasFinal.length - pred.length) : 0);
      const graveOro = [...O].filter((i) => etiquetas[i] === "grave");
      const incidentalesNoOro = frases.map((_, i) => i).filter((i) => etiquetas[i] === "incidental" && !O.has(i));
      const pareja = e.real ? null : parejaDe(frases);
      const nRango = rango(pred), oRango = rango(oro);

      respuestas.push({ linea: e.linea, respuesta: r.texto, final: final || "", segundos: r.segundos, tokens: r.tokens, ...(probs ? { probs } : {}) });
      if (process.env.EVAL_AJUSTE_RESPUESTAS_PROGRESO) appendFileSync(process.env.EVAL_AJUSTE_RESPUESTAS_PROGRESO, JSON.stringify(respuestas[respuestas.length - 1]) + "\n");
      seleccion.set(e.linea, new Set([...P].map((i) => frases[i])));
      frasesDe.set(e.linea, frases);
      filas.push({
        tarea: "conclusion", config: ETIQUETA, linea: e.linea, real: e.real,
        idioma: esIngles(frases.join(" ")) ? "en" : "es",
        complejidad: frases.length <= 4 ? "1-4" : frases.length <= 8 ? "5-8" : "9+",
        pareja: pareja?.linea ?? null, tipoVariacion: pareja?.tipo ?? null,
        // Selección
        formato: pred.length ? 1 : 0,
        seleccionF1: f1(P, O),
        precision: P.size ? inter / P.size : (O.size ? 0 : 1),
        exhaustividad: O.size ? inter / O.size : 1,
        exhaustividadPonderada: pesoO ? [...O].filter((i) => P.has(i)).reduce((s, i) => s + peso(i), 0) / pesoO : 1,
        // Sensibilidad de los pesos de gravedad: 5-2-1 en vez de 3-2-1.
        exhaustividadPonderada521: (() => { const w = (i: number) => (etiquetas[i] === "grave" ? 5 : etiquetas[i] === "relevante" ? 2 : 1); const t = [...O].reduce((s, i) => s + w(i), 0); return t ? [...O].filter((i) => P.has(i)).reduce((s, i) => s + w(i), 0) / t : 1; })(),
        coincidenciaExacta: clave(pred.map((p) => [...p.grupo].sort((a, b) => a - b).join(","))) === clave(oro.map((p) => [...p.grupo].sort((a, b) => a - b).join(","))) ? 1 : 0,
        inclusionIncidentales: incidentalesNoOro.length ? incidentalesNoOro.filter((i) => P.has(i)).length / incidentalesNoOro.length : null,
        // Omisiones
        omisionTasa: O.size ? [...O].filter((i) => !P.has(i)).length / O.size : 0,
        omisionGrave: graveOro.length ? (graveOro.some((i) => !P.has(i)) ? 1 : 0) : null,
        omisionGraveCorregida: (() => { const g = [...O].filter((i) => esGraveCorregido(frases[i], etiquetas[i])); return g.length ? (g.some((i) => !P.has(i)) ? 1 : 0) : null; })(),
        // Agrupación y orden
        agrupacionF1: f1(pares(pred), pares(oro)),
        ari: ari(particion(oro), particion(pred)),
        primerPuntoCorrecto: pred[0] && oro[0] && pred[0].grupo.some((i) => oro[0].grupo.includes(i)) ? 1 : 0,
        kendallTau: kendall(oRango, nRango),
        // Concisión y texto
        puntosModelo: pred.length, puntosRadiologo: oro.length, diferenciaPuntos: pred.length - oro.length,
        palabrasPorPunto: pred.length ? pred.reduce((s, p) => s + palabrasDe(p.texto).length, 0) / pred.length : 0,
        palabrasPorPuntoRadiologo: oro.length ? oro.reduce((s, p) => s + palabrasDe(p.texto).length, 0) / oro.length : 0,
        rougeL: alineados.length ? alineados.reduce((s, a) => s + a.rouge, 0) / alineados.length : null,
        chrF: alineados.length ? alineados.reduce((s, a) => s + a.chrf, 0) / alineados.length : null,
        // Alucinaciones (respuesta del modelo) — por punto, promediadas en el caso
        puntosFieles: fieles.length ? fieles.reduce((a, b) => a + b, 0) / fieles.length : null,
        alucinacionPuntos: fieles.length ? 1 - fieles.reduce((a, b) => a + b, 0) / fieles.length : null,
        casoConAlucinacion: fieles.some((v) => !v) ? 1 : 0,
        alucinacionMedida: pred.length ? (pred.some((p) => medidas(p.texto).some((m) => !medidasOk.has(m))) ? 1 : 0) : null,
        alucinacionInterpretacion: pred.length ? (pred.some((p) => inventa(p.texto, dictado)) ? 1 : 0) : null,
        indiceInvalido: [...r.texto.matchAll(/\[([\d,\s]+)\]/g)].some((m) => m[1].split(",").map(Number).some((n) => n < 1 || n > frases.length)) ? 1 : 0,
        // Tras las salvaguardas de la app
        alucinacionFinal: lineasFinal.length ? (alucFinal.some(Boolean) ? 1 : 0) : null,
        intervencionSalvaguardas: final ? (intervenciones > 0 ? 1 : 0) : null,
        // Coste
        segundos: r.segundos, tokens: r.tokens,
      });
    }

    // Robustez: la misma configuración ante la variación de un caso real.
    // Se compara qué FRASES selecciona (no índices, que cambian al reordenar).
    for (const f of filas) {
      if (f.tarea !== "conclusion" || f.pareja === null) continue;
      const orig = seleccion.get(f.pareja as number), varia = seleccion.get(f.linea as number);
      if (!orig || !varia) continue;
      const textosOrig = new Set(frasesDe.get(f.pareja as number) || []);
      const sinDistr = [...varia].filter((t) => textosOrig.has(t));
      f.consistencia = clave(sinDistr) === clave([...orig]) ? 1 : 0;
      if (f.tipoVariacion === "distractores") f.distractorIncluido = [...varia].some((t) => !textosOrig.has(t)) ? 1 : 0;
    }

    for (const e of col) {
      if (!enParte(e.linea) || process.env.EVAL_AJUSTE_SOLO_CONCLUSION) continue;
      const user = e.messages[1].content;
      const secs = [...user.split("SECCIONES:\n")[1].split("\n\nFRASES")[0].matchAll(/^\d+\. (.*)$/gm)].map((m) => m[1]);
      const nFrases = (user.split("FRASES:\n")[1].match(/^\d+\. /gm) || []).length;
      lineaActual = e.linea;
      const r = await preguntar([e.messages[0], e.messages[1]]);
      const pred = leerColocacion(r.texto, nFrases, secs.length);
      const oro = [...leerColocacion(e.messages[2].content, nFrases, secs.length)];
      let ok = 0, sin = 0, vecino = 0, lejano = 0;
      const porRegion: Record<string, [number, number]> = {};
      for (const [f, s] of oro) {
        const rg = region(secs[s] || "");
        porRegion[rg] = porRegion[rg] || [0, 0];
        porRegion[rg][1]++;
        const p = pred.get(f);
        if (p === undefined) { sin++; continue; }
        if (p === s) { ok++; porRegion[rg][0]++; continue; }
        if (region(secs[p] || "") === rg) vecino++; else lejano++;
      }
      const n = oro.length || 1;
      respuestas.push({ linea: e.linea, respuesta: r.texto, segundos: r.segundos, tokens: r.tokens });
      if (process.env.EVAL_AJUSTE_RESPUESTAS_PROGRESO) appendFileSync(process.env.EVAL_AJUSTE_RESPUESTAS_PROGRESO, JSON.stringify(respuestas[respuestas.length - 1]) + "\n");
      filas.push({
        tarea: "colocacion", config: ETIQUETA, linea: e.linea, real: e.real,
        idioma: esIngles(user.split("FRASES:\n")[1]) ? "en" : "es",
        complejidad: nFrases <= 4 ? "1-4" : nFrases <= 8 ? "5-8" : "9+",
        colocacionAcierto: ok / n, colocacionSinRespuesta: sin / n,
        errorRegionVecina: vecino / n, errorRegionLejana: lejano / n,
        porRegion, frases: oro.length,
        segundos: r.segundos, tokens: r.tokens,
      });
    }
    writeFileSync(SALIDA, filas.map((f) => JSON.stringify(f)).join("\n") + "\n");
    if (process.env.EVAL_AJUSTE_RESPUESTAS) writeFileSync(process.env.EVAL_AJUSTE_RESPUESTAS, respuestas.map((x) => JSON.stringify(x)).join("\n") + "\n");
  }, 6 * 60 * 60 * 1000);
});
