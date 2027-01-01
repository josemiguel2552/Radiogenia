/**
 * La grabación entera frente a la repetición por trozos, con el motor de verdad.
 * Solo corre en probar-voz.yml (VOZ_URL y VOZ_WAV). El dictado es inventado y
 * lo lee una voz sintética, con pausas también a mitad de frase.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { quitarRepeticiones, seQuedaCorto, trocear } from "../dictado-local";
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
async function pedir(m: Float32Array, guia = true): Promise<string> {
  const f = new FormData();
  f.append("file", aWav(m, 16000), "d.wav");
  for (const [k, v] of Object.entries({ response_format: "text", temperature: "0", language: "es", ...(guia ? { prompt: getWhisperPrompt("es") } : {}) })) f.append(k, v);
  const t = await (await fetch(`${process.env.VOZ_URL}/inference`, { method: "POST", body: f })).text();
  return postprocessWhisper(quitarRepeticiones(t.replace(/\s*\n+\s*/g, " ").trim()));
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
    let entera = "";
    // Al volumen de un micrófono normal y con ruido de sala.
    const bajo = m.map((x) => x * 0.25 + (Math.random() - 0.5) * 0.006);
    await medir("entera", async () => [entera = await pedir(bajo), 1]);
    await medir("repetición por trozos", async () => {
      const c = trocear(bajo), out: string[] = [];
      for (const x of c) out.push(await pedir(x, false));
      return [out.join(" "), c.length];
    });
    console.log("se queda corto:", seQuedaCorto(entera, bajo), "· con 4 palabras:", seQuedaCorto("Hígado de tamaño normal.", bajo));
    expect(seQuedaCorto(entera, bajo)).toBe(false);
  });
});
