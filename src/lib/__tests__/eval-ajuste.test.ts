/**
 * Evaluación del modelo local ajustado frente al modelo base.
 *
 * NO es un test normal: solo se ejecuta cuando el flujo "Modelo local
 * ajustado" de GitHub le pasa EVAL_AJUSTE_URL (un llama-server ya
 * arrancado) y EVAL_AJUSTE_DATOS (los casos de evaluación, descargados de
 * Together; nunca están en el repositorio, que es público). En cualquier
 * otra ejecución se salta.
 *
 * Solo escribe NÚMEROS agregados. Ni las frases ni las respuestas del
 * modelo salen a los registros: son casos clínicos.
 */
import { describe, it } from "vitest";
import { readFileSync, appendFileSync } from "fs";
import { leerColocacion, leerConclusion, promptConclusion, puntoFiel } from "../informe-ia-local";
import { hallazgos } from "../informe-local";

const URL_MODELO = process.env.EVAL_AJUSTE_URL;
const DATOS = process.env.EVAL_AJUSTE_DATOS;
const MODO = process.env.EVAL_AJUSTE_MODO || "base";          // "base" | "ajustado"
const N = Number(process.env.EVAL_AJUSTE_N || 30);
const SALIDA = process.env.EVAL_AJUSTE_SALIDA || "eval-ajuste.json";

type Msg = { role: string; content: string };

async function preguntar(messages: Msg[]): Promise<string> {
  const r = await fetch(`${URL_MODELO}/v1/chat/completions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messages, temperature: 0, max_tokens: 400,
      chat_template_kwargs: { enable_thinking: false },
    }),
  });
  if (!r.ok) return "";
  const d = await r.json();
  return String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "");
}

const f1 = (a: Set<number>, b: Set<number>) => {
  if (!a.size && !b.size) return 1;
  const inter = [...a].filter((x) => b.has(x)).length;
  return inter ? (2 * inter) / (a.size + b.size) : 0;
};

// Las primeras REALES líneas del fichero son casos reales; el resto,
// sintéticos. Se informa de los dos por separado.
const REALES = Number(process.env.EVAL_AJUSTE_REALES || 1e9);

/** Media e intervalo de confianza del 95 % por remuestreo (bootstrap, 2.000 réplicas). */
function resumen(xs: number[]): { media: number; ic95: [number, number]; n: number } {
  if (!xs.length) return { media: 0, ic95: [0, 0], n: 0 };
  const media = xs.reduce((a, b) => a + b, 0) / xs.length;
  let s = 12345;
  const azar = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const medias: number[] = [];
  for (let b = 0; b < 2000; b++) {
    let t = 0;
    for (let i = 0; i < xs.length; i++) t += xs[Math.floor(azar() * xs.length)];
    medias.push(t / xs.length);
  }
  medias.sort((a, b) => a - b);
  return { media, ic95: [medias[49], medias[1949]], n: xs.length };
}

describe.skipIf(!URL_MODELO || !DATOS)("evaluación del modelo ajustado", () => {
  it(`modo ${MODO}`, async () => {
    const todos = readFileSync(DATOS!, "utf8").split("\n").filter(Boolean).map((l, i) => ({ ...(JSON.parse(l) as { messages: Msg[] }), real: i < REALES }));
    const conc = todos.filter((e) => e.messages[1].content.includes("CONCLUSIÓN:")).slice(0, N);
    const col = todos.filter((e) => e.messages[1].content.includes("SECCIONES:")).slice(0, N);

    type Fila = { real: boolean; formato: number; seleccion: number; agrupacion: number; primero: number; fieles: number[] };
    const filas: Fila[] = [];
    for (const e of conc) {
      const user = e.messages[1].content;
      const frases = [...user.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
      // base: como la app sin ajuste (con ejemplos); el resto, con el prompt compacto del entrenamiento.
      const prompt = MODO === "base" ? promptConclusion(frases) : promptConclusion(frases, false, true);
      const resp = await preguntar([{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }]);
      const pred = leerConclusion(resp, frases.length);
      const oro = leerConclusion(e.messages[2].content, frases.length);
      const pares = (ps: typeof oro) => new Set(ps.flatMap((p) => p.grupo.flatMap((a) => p.grupo.filter((b) => b > a).map((b) => a * 1000 + b))));
      const hs = frases.map((t) => hallazgos(t)[0]).filter(Boolean);
      filas.push({
        real: e.real,
        formato: pred.length ? 1 : 0,
        seleccion: f1(new Set(pred.flatMap((p) => p.grupo)), new Set(oro.flatMap((p) => p.grupo))),
        agrupacion: f1(pares(pred), pares(oro)),
        primero: pred[0] && oro[0] && pred[0].grupo.some((i) => oro[0].grupo.includes(i)) ? 1 : 0,
        fieles: pred.map((p) => (puntoFiel(p.texto, p.grupo.map((i) => hs[i]).filter(Boolean), frases.join("\n")) ? 1 : 0)),
      });
    }

    const colocacion: { real: boolean; acierto: number }[] = [];
    for (const e of col) {
      const user = e.messages[1].content;
      const nFrases = (user.split("FRASES:\n")[1].match(/^\d+\. /gm) || []).length;
      const nSecs = (user.split("SECCIONES:\n")[1].split("\n\nFRASES")[0].match(/^\d+\. /gm) || []).length;
      const resp = await preguntar([e.messages[0], e.messages[1]]);
      const pred = leerColocacion(resp, nFrases, nSecs);
      for (const [f, s] of leerColocacion(e.messages[2].content, nFrases, nSecs)) colocacion.push({ real: e.real, acierto: pred.get(f) === s ? 1 : 0 });
    }

    const metricas = (real: boolean | null) => {
      const fs = filas.filter((f) => real === null || f.real === real);
      const cs = colocacion.filter((c) => real === null || c.real === real);
      return {
        formatoCorrecto: resumen(fs.map((f) => f.formato)),
        seleccionF1: resumen(fs.map((f) => f.seleccion)),
        agrupacionF1: resumen(fs.map((f) => f.agrupacion)),
        primerPuntoCorrecto: resumen(fs.map((f) => f.primero)),
        puntosFieles: resumen(fs.flatMap((f) => f.fieles)),
        colocacionAcierto: resumen(cs.map((c) => c.acierto)),
      };
    };
    appendFileSync(SALIDA, JSON.stringify({ modo: process.env.EVAL_AJUSTE_ETIQUETA || MODO, todos: metricas(null), reales: metricas(true), sinteticos: metricas(false) }) + "\n");
  }, 6 * 60 * 60 * 1000);
});
