import { describe, expect, it } from "vitest";
import { Segmentador, quitarRepeticiones, unirTrozos, type Ritmo } from "../segmentador-voz";

const HZ = 16000;
const voz = (s: number) => Float32Array.from({ length: s * HZ }, (_, i) => 0.2 * Math.sin(i / 7) * (0.6 + 0.4 * Math.sin(i / 900)));
const silencio = (s: number) => Float32Array.from({ length: s * HZ }, (_, i) => 0.001 * Math.sin(i * 1.7));
function pasar(seg: Segmentador, partes: Float32Array[], ritmo: Ritmo): number[] {
  const cortes: number[] = [];
  for (const p of partes) for (let i = 0; i < p.length; i += 1024) {
    seg.agregar(p.slice(i, i + 1024));
    const c = seg.corte(ritmo);
    if (c) cortes.push(c.length / HZ);
  }
  return cortes;
}

describe("cortar el dictado en las pausas", () => {
  const dictado = [voz(3), silencio(0.8), voz(4), silencio(0.8), voz(3), silencio(0.8)];
  it("rápido: un trozo por pausa", () => {
    expect(pasar(new Segmentador(), dictado, "rapido")).toHaveLength(3);
  });
  it("lento: nada hasta los 20 segundos, y entonces en una pausa", () => {
    expect(pasar(new Segmentador(), dictado, "lento")).toHaveLength(0);
    const c = pasar(new Segmentador(), [...dictado, ...dictado], "lento");
    expect(c).toHaveLength(1);
    expect(c[0]).toBeGreaterThan(19);
  });
  it("no pierde audio: los trozos y el resto suman lo grabado", () => {
    const s = new Segmentador();
    const c = pasar(s, [...dictado, voz(2)], "rapido").reduce((a, b) => a + b, 0);
    expect(c + s.resto()!.length / HZ).toBeCloseTo(s.total / HZ, 1);
  });
  it("en silencio no manda nada", () => {
    const s = new Segmentador();
    expect(pasar(s, [silencio(30)], "rapido")).toHaveLength(0);
    expect(s.resto()).toBeNull();
  });
  it("quien no hace pausas también ve texto", () => {
    expect(pasar(new Segmentador(), [voz(30)], "rapido").length).toBeGreaterThanOrEqual(2);
  });
  it("la primera palabra tras un silencio largo no se corta", () => {
    const s = new Segmentador();
    const [c] = pasar(s, [silencio(10), voz(3), silencio(1)], "rapido");
    expect(c).toBeGreaterThan(3.3);
  });
  it("quita lo que el motor repite y respeta lo que se parece", () => {
    expect(quitarRepeticiones("Hígado normal sin lesiones focales sin lesiones focales. Vesícula normal.")).toBe("Hígado normal sin lesiones focales. Vesícula normal.");
    expect(quitarRepeticiones("Riñones con un quiste cortical, con un quiste cortical, simple en el polo superior.")).toBe("Riñones con un quiste cortical, simple en el polo superior.");
    expect(quitarRepeticiones("Mínimo derrame pleural derecho. Mínimo derrame pleural derecho. No hay adenopatías.")).toBe("Mínimo derrame pleural derecho. No hay adenopatías.");
    const d = "Nódulo de 8 mm en el lóbulo superior derecho. Nódulo de 6 mm en el lóbulo superior derecho. L4-L5 normal. L5-S1 normal.";
    expect(quitarRepeticiones(d)).toBe(d);
  });
  it("una pausa a mitad de frase no deja un punto", () => {
    expect(unirTrozos(["Litiasis de 8.", "milímetros sin colecistitis.", "Bazo normal."])).toBe("Litiasis de 8 milímetros sin colecistitis. Bazo normal.");
  });
  it("une sin espacios de más", () => {
    expect(unirTrozos(["Hígado normal. ", "", " Bazo normal."])).toBe("Hígado normal. Bazo normal.");
  });
});
