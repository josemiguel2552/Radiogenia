/**
 * Genera informes sintéticos del ajuste 4 en dos pasos (solo en el flujo
 * ajuste4.yml; aquí se salta):
 *   1. el generador escribe los hallazgos del encargo;
 *   2. se etiquetan con la MISMA gravedad que usa la app y se le pide la
 *      conclusión con el MISMO prompt compacto que verá el 9B, más las
 *      reglas estrictas (todo lo grave, lo grave primero, nada no dictado).
 * Escribe { id, secciones, caso: CasoSintetico } por línea. Solo imprime cifras.
 * Variables: AJUSTE4_ENCARGOS, AJUSTE4_CASOS, AJUSTE4_PARTE, AJUSTE4_PARTES,
 * AJUSTE4_MODELO, TOGETHER_API_KEY.
 */
import { describe, it, expect } from "vitest";
import fs from "fs";
import { hallazgos, pulir } from "../informe-local";
import { promptConclusion } from "../informe-ia-local";

const ENC = process.env.AJUSTE4_ENCARGOS, SAL = process.env.AJUSTE4_CASOS, MODELO = process.env.AJUSTE4_MODELO;
const P = Number(process.env.AJUSTE4_PARTE || 0), NP = Number(process.env.AJUSTE4_PARTES || 1);
const CONC = Number(process.env.AJUSTE4_CONCURRENCIA || 12);

interface Encargo { id: number; plantilla: string; tecnica: string; region: string; secciones: string[]; idioma: string; hallazgos: number; foco: string; focoTexto: string }

const SISTEMA_HALLAZGOS = `Eres un radiólogo experto que escribe informes SINTÉTICOS (inventados, sin datos de pacientes) para entrenar a un modelo.
Devuelves SOLO un objeto JSON válido, sin texto alrededor: {"hallazgos":[{"seccion":"<una de las secciones dadas, copiada exactamente>","texto":"<una frase>"}]}
- Cada hallazgo es UNA frase completa y realista, como la dicta un radiólogo, con localización precisa (lado, segmento, órgano) y, cuando proceda, medidas en mm y comparación con el estudio previo.
- Puede haber alguna frase de normalidad si es natural, pero la mayoría son hallazgos patológicos.
- Varía el estilo: frases breves y largas, abreviaturas habituales, distintos grados de certeza.
- No escribas la conclusión.`;

const REGLAS_EXTRA = `
Reglas estrictas (obligatorias):
- TODOS los hallazgos etiquetados [grave] aparecen en la conclusión, y el primer punto contiene un hallazgo [grave] si lo hay.
- Usa SOLO lo escrito en los hallazgos del grupo: ninguna negativa ("sin…", "no…", "without…") que no esté dictada, ningún diagnóstico, causa, probabilidad, recomendación ni escala nuevos.
- Conserva exactamente medidas, lados, segmentos y órganos; no mezcles en una frase hallazgos de lados u órganos distintos si cambia su significado.
- Escribe en el idioma de los hallazgos.`;

async function chat(messages: { role: string; content: string }[], json: boolean): Promise<{ texto: string; tokens: number }> {
  for (let intento = 0; ; intento++) {
    try {
      const r = await fetch("https://api.together.xyz/v1/chat/completions", {
        method: "POST",
        headers: { Authorization: `Bearer ${process.env.TOGETHER_API_KEY}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: MODELO, temperature: json ? 0.9 : 0.3, max_tokens: 12000, messages, ...(json ? { response_format: { type: "json_object" } } : {}) }),
      });
      const j = await r.json();
      if (!r.ok || j.error) throw new Error(`HTTP ${r.status} ${JSON.stringify(j.error || j).slice(0, 200)}`);
      const texto = String(j.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```(json)?|```$/gm, "").trim();
      if (!texto) throw new Error("respuesta vacía (" + (j.choices?.[0]?.finish_reason || "?") + ")");
      return { texto, tokens: j.usage?.total_tokens || 0 };
    } catch (e) {
      if (intento >= 3) throw e;
      await new Promise((ok) => setTimeout(ok, 2000 * 2 ** intento));
    }
  }
}

describe.skipIf(!ENC || !SAL || !MODELO)("ajuste 4: generar", () => {
  it("genera los informes de esta parte", async () => {
    const encargos: Encargo[] = fs.readFileSync(ENC!, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e: Encargo) => e.id % NP === P);
    const cuenta: Record<string, number> = { ok: 0, fallos: 0, tokens: 0 };
    const errores: Record<string, number> = {};
    let i = 0;
    const trabajador = async () => {
      while (i < encargos.length) {
        const e = encargos[i++];
        try {
          // 1. Hallazgos.
          const u1 = `Plantilla: ${e.plantilla} (${e.tecnica}, ${e.region}).\nSecciones (usa exactamente estos nombres): ${e.secciones.map((s) => `"${s}"`).join(", ")}.\nIdioma: ${e.idioma === "es" ? "español" : "inglés"}.\nNúmero de hallazgos: ${e.hallazgos}.\nFoco del caso: ${e.focoTexto}\nEscribe el JSON.`;
          const r1 = await chat([{ role: "system", content: SISTEMA_HALLAZGOS }, { role: "user", content: u1 }], true);
          const j1 = JSON.parse(r1.texto.slice(r1.texto.indexOf("{"), r1.texto.lastIndexOf("}") + 1));
          const hs: { seccion: string; texto: string }[] = (j1.hallazgos || []).filter((h: { texto?: unknown }) => typeof h?.texto === "string" && h.texto.trim());
          // 2. Conclusión con el prompt de la app sobre los hallazgos no normales.
          const pat = hs.map((h, k) => ({ k, h: hallazgos(h.texto)[0] })).filter((x) => x.h && !x.h.normal);
          if (pat.length < 2) throw new Error("menos de 2 hallazgos patológicos");
          const { system, user } = promptConclusion(pat.map((x) => pulir(x.h.texto)), false, true);
          const r2 = await chat([{ role: "system", content: system + REGLAS_EXTRA }, { role: "user", content: user }], false);
          const conclusion = r2.texto.split("\n").map((l) => /^\s*(?:\d+[.)]\s*)?\[([\d,\s]+)\]\s*(.+)$/.exec(l)).filter(Boolean)
            .map((m) => ({ grupo: m![1].split(",").map((x) => Number(x.trim()) - 1).filter((n) => n >= 0 && n < pat.length).map((n) => pat[n].k), texto: m![2].trim() }))
            .filter((p) => p.grupo.length);
          if (!conclusion.length) throw new Error("conclusión sin formato");
          fs.appendFileSync(SAL!, JSON.stringify({ id: e.id, foco: e.foco, idioma: e.idioma, secciones: e.secciones, caso: { plantilla: e.plantilla, hallazgos: hs, conclusion } }) + "\n");
          cuenta.ok++; cuenta.tokens += r1.tokens + r2.tokens;
          if (cuenta.ok % 100 === 0) console.log(`parte ${P}: ${cuenta.ok}/${encargos.length} · fallos ${cuenta.fallos} · tokens ${cuenta.tokens}`);
        } catch (err) {
          cuenta.fallos++;
          const k = String((err as Error).message || err).slice(0, 80);
          errores[k] = (errores[k] || 0) + 1;
        }
      }
    };
    await Promise.all(Array.from({ length: CONC }, trabajador));
    console.log(`parte ${P} terminada: ${JSON.stringify(cuenta)}`);
    console.log("errores:", JSON.stringify(Object.entries(errores).sort((a, b) => b[1] - a[1]).slice(0, 5)));
    expect(cuenta.ok).toBeGreaterThan(0);
  }, 6 * 3600 * 1000);
});
