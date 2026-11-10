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

describe.skipIf(!URL_MODELO || !DATOS)("evaluación del modelo ajustado", () => {
  it(`modo ${MODO}`, async () => {
    const ejemplos = readFileSync(DATOS!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as { messages: Msg[] });
    const conc = ejemplos.filter((e) => e.messages[1].content.includes("CONCLUSIÓN:")).slice(0, N);
    const col = ejemplos.filter((e) => e.messages[1].content.includes("SECCIONES:")).slice(0, N);

    const m = { formato: 0, seleccionF1: 0, agrupacionF1: 0, primeroAcierta: 0, fieles: 0, puntos: 0, colocacion: 0, colocadas: 0 };

    for (const e of conc) {
      const user = e.messages[1].content;
      const frases = [...user.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((x) => x[1]);
      // El modelo base se pregunta como lo hace hoy la app (con ejemplos);
      // el ajustado, con el prompt compacto con el que se entrenó.
      const prompt = MODO === "base" ? promptConclusion(frases) : promptConclusion(frases, false, true);
      const resp = await preguntar([{ role: "system", content: prompt.system }, { role: "user", content: prompt.user }]);
      const pred = leerConclusion(resp, frases.length);
      const oro = leerConclusion(e.messages[2].content, frases.length);
      if (pred.length) m.formato++;
      m.seleccionF1 += f1(new Set(pred.flatMap((p) => p.grupo)), new Set(oro.flatMap((p) => p.grupo)));
      const pares = (ps: typeof oro) => new Set(ps.flatMap((p) => p.grupo.flatMap((a) => p.grupo.filter((b) => b > a).map((b) => a * 1000 + b))));
      m.agrupacionF1 += f1(pares(pred), pares(oro));
      if (pred[0] && oro[0] && pred[0].grupo.some((i) => oro[0].grupo.includes(i))) m.primeroAcierta++;
      const hs = frases.map((t) => hallazgos(t)[0]).filter(Boolean);
      for (const p of pred) {
        m.puntos++;
        if (puntoFiel(p.texto, p.grupo.map((i) => hs[i]).filter(Boolean), frases.join("\n"))) m.fieles++;
      }
    }

    for (const e of col) {
      const user = e.messages[1].content;
      const nFrases = (user.split("FRASES:\n")[1].match(/^\d+\. /gm) || []).length;
      const nSecs = (user.split("SECCIONES:\n")[1].split("\n\nFRASES")[0].match(/^\d+\. /gm) || []).length;
      const resp = await preguntar([e.messages[0], e.messages[1]]);
      const pred = leerColocacion(resp, nFrases, nSecs);
      const oro = leerColocacion(e.messages[2].content, nFrases, nSecs);
      for (const [f, s] of oro) { m.colocadas++; if (pred.get(f) === s) m.colocacion++; }
    }

    const nc = conc.length || 1;
    const res = {
      modo: MODO,
      casosConclusion: conc.length,
      casosColocacion: col.length,
      formatoCorrecto: m.formato / nc,
      seleccionF1: m.seleccionF1 / nc,
      agrupacionF1: m.agrupacionF1 / nc,
      primerPuntoCorrecto: m.primeroAcierta / nc,
      puntosFieles: m.puntos ? m.fieles / m.puntos : 0,
      colocacionAcierto: m.colocadas ? m.colocacion / m.colocadas : 0,
    };
    appendFileSync(SALIDA, JSON.stringify(res) + "\n");
  }, 4 * 60 * 60 * 1000);
});
