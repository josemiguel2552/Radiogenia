import { describe, it, expect } from "vitest";
import { appendFileSync, readFileSync } from "fs";
import { leerConclusion, ordenCanonico } from "../informe-ia-local";
import { elegirCorreccion, fallosDetectados, mensajesConclusion, mensajesDirigida, mensajesRevision, type Mensaje, type Variante } from "../revision-local";

const F = [
  "Defecto de repleción en la arteria lobar inferior derecha.",
  "Derrame pleural derecho de 20 mm.",
  "Quiste renal simple izquierdo de 12 mm.",
];
const ver = (t: string) => fallosDetectados(F, leerConclusion(t, F.length)).join("\n");

describe("lo que el código señala al modelo", () => {
  it("lo grave que falta, o que no va primero", () => {
    expect(ver("[2] Derrame pleural derecho de 20 mm.")).toMatch(/Falta incluir lo grave: hallazgo 1/);
    expect(ver("[2] Derrame pleural derecho de 20 mm.\n[1] Defecto de repleción en la arteria lobar inferior derecha.")).toMatch(/primer punto/);
  });
  it("la negativa inventada y lo incidental", () => {
    expect(ver("[1] Defecto de repleción en la arteria lobar inferior derecha. Sin signos de sangrado activo.")).toMatch(/Sin signos de sangrado/);
    expect(ver("[1] Defecto de repleción en la arteria lobar inferior derecha.\n[3] Quiste renal simple izquierdo de 12 mm.")).toMatch(/incidental.*3/);
  });
  it("nada cuando está bien", () => {
    expect(ver("[1] Defecto de repleción en la arteria lobar inferior derecha.")).toBe("");
  });
});

it("una corrección que pierde lo grave o no se entiende se descarta", () => {
  const b = "[1] Defecto de repleción en la arteria lobar inferior derecha.";
  expect(elegirCorreccion(F, b, "[2] Derrame pleural derecho de 20 mm.")).toBe(b);
  expect(elegirCorreccion(F, b, "Está correcta.")).toBe(b);
  expect(elegirCorreccion(F, b, `${b}\n[2] Derrame pleural derecho de 20 mm.`)).toMatch(/Derrame/);
});

/* ── Generación con el modelo: solo en el flujo comparar-revision.yml ──── */
const URL_MODELO = process.env.REVISION_URL, DATOS = process.env.REVISION_DATOS, SALIDA = process.env.REVISION_SALIDA;
const REALES = Number(process.env.REVISION_REALES || 0);
const [PARTE, PARTES] = (process.env.REVISION_PARTE || "0/1").split("/").map(Number);

async function preguntar(messages: Mensaje[]) {
  const t0 = Date.now();
  for (let i = 0; ; i++) {
    try {
      const r = await fetch(`${URL_MODELO}/v1/chat/completions`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(280_000),
        body: JSON.stringify({ messages, temperature: 0, max_tokens: 400, chat_template_kwargs: { enable_thinking: false } }),
      });
      if (!r.ok) throw new Error(String(r.status));
      const d = await r.json();
      return { texto: String(d.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").trim(), segundos: (Date.now() - t0) / 1000, tokens: Number(d.usage?.completion_tokens || 0) };
    } catch (e) { if (i >= 2) throw e; }
  }
}

describe.skipIf(!URL_MODELO || !DATOS || !SALIDA)("variantes de revisión", () => {
  it("genera las cuatro por caso", async () => {
    const casos = readFileSync(DATOS!, "utf8").split("\n").filter(Boolean)
      .map((l, linea) => ({ linea, user: (JSON.parse(l) as { messages: Mensaje[] }).messages[1].content }))
      .filter((c) => c.linea < REALES && c.user.includes("CONCLUSIÓN:")).filter((_, i) => i % PARTES === PARTE);
    let señalados = 0, descartadas = 0;
    for (const c of casos) {
      const dictadas = [...c.user.split("HALLAZGOS:\n")[1].matchAll(/^\d+\. (.*) \[(grave|relevante|incidental)\]$/gm)].map((m) => m[1]);
      const frases = ordenCanonico(dictadas).map((i) => dictadas[i]);
      const guardar = (v: Variante, respuesta: string, segundos: number, tokens: number) =>
        appendFileSync(SALIDA!, JSON.stringify({ variante: v, linea: c.linea, respuesta, segundos, tokens }) + "\n");
      const a = await preguntar(mensajesConclusion(frases));
      guardar("referencia", a.texto, a.segundos, a.tokens);
      const b = await preguntar(mensajesConclusion(frases, true));
      guardar("reglas", b.texto, b.segundos, b.tokens);
      const r = await preguntar(mensajesRevision(frases, a.texto));
      const er = elegirCorreccion(frases, a.texto, r.texto); if (er !== r.texto) descartadas++;
      guardar("revision", er, a.segundos + r.segundos, a.tokens + r.tokens);
      const fallos = fallosDetectados(frases, leerConclusion(a.texto, frases.length));
      if (!fallos.length) { guardar("dirigida", a.texto, a.segundos, a.tokens); continue; }
      señalados++;
      const d = await preguntar(mensajesDirigida(frases, a.texto, fallos));
      const ed = elegirCorreccion(frases, a.texto, d.texto); if (ed !== d.texto) descartadas++;
      guardar("dirigida", ed, a.segundos + d.segundos, a.tokens + d.tokens);
    }
    console.log(`casos ${casos.length} · con fallos señalados ${señalados} · correcciones descartadas ${descartadas}`);
    expect(casos.length).toBeGreaterThan(0);
  }, 0);
});
