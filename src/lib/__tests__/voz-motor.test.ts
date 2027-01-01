/**
 * Transcribir por trozos frente a todo de una, con el motor de voz de verdad.
 * Solo corre en probar-voz.yml (VOZ_URL y VOZ_WAV). El dictado es inventado y
 * lo lee una voz sintética, con pausas también a mitad de frase.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { Segmentador, unirTrozos, type Ritmo } from "../segmentador-voz";
import { aWav } from "../wav";
import { getWhisperPrompt } from "../whisper-prompts";
import { postprocessWhisper } from "../whisper-postprocess";

const pal = (t: string) => t.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9 ]+/g, " ").trim().split(/\s+/);
function wer(ref: string, hip: string): number {
  const a = pal(ref), b = pal(hip);
  let f = b.map((_, j) => j + 1); f.unshift(0);
  a.forEach((w, i) => { const g = [i + 1]; b.forEach((x, j) => g.push(Math.min(f[j + 1] + 1, g[j] + 1, f[j] + (w === x ? 0 : 1)))); f = g; });
  return f[b.length] / a.length;
}
async function pedir(m: Float32Array, previo = ""): Promise<string> {
  const f = new FormData();
  f.append("file", aWav(m, 16000), "d.wav");
  for (const [k, v] of Object.entries({ response_format: "text", temperature: "0", language: "es", prompt: [previo.slice(-200), getWhisperPrompt("es")].filter(Boolean).join("\n") })) f.append(k, v);
  const t = await (await fetch(`${process.env.VOZ_URL}/inference`, { method: "POST", body: f })).text();
  if (!previo) console.log("   crudo:", JSON.stringify(t.slice(0, 300)));
  return postprocessWhisper(t.replace(/\s*\n+\s*/g, " "));
}

describe.skipIf(!process.env.VOZ_URL)("dictado por trozos", () => {
  it("compara", async () => {
    const ref = readFileSync(process.env.VOZ_REF!, "utf8"), b = readFileSync(process.env.VOZ_WAV!);
    const d = b.indexOf("data") + 8, m = new Float32Array((b.length - d) >> 1).map((_, i) => b.readInt16LE(d + i * 2) / 32768);
    console.log(`audio ${(m.length / 16000).toFixed(0)} s`);
    const medir = async (nombre: string, f: () => Promise<[string, number]>) => {
      const t0 = Date.now(), [t, n] = await f();
      console.log(`== ${nombre}: ${n} peticiones, ${((Date.now() - t0) / 1000).toFixed(1)} s, palabras mal ${(wer(ref, t) * 100).toFixed(1)} %\n${t}`);
    };
    await medir("todo de una", async () => [await pedir(m), 1]);
    for (const ritmo of ["lento", "rapido"] as Ritmo[]) await medir(ritmo, async () => {
      const s = new Segmentador(), c: Float32Array[] = [], out: string[] = [];
      for (let i = 0; i < m.length; i += 1024) { s.agregar(m.slice(i, i + 1024)); const x = s.corte(ritmo); if (x) c.push(x); }
      const r = s.resto(); if (r) c.push(r);
      for (const x of c) out.push(await pedir(x, unirTrozos(out)));
      return [unirTrozos(out), c.length];
    });
    expect(true).toBe(true);
  });
});
