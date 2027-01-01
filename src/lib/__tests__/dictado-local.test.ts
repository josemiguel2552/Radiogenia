import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { masCompleta, quitarRepeticiones, segundosDeVoz, seQuedaCorto, trocear } from "../dictado-local";

const b = readFileSync("desktop/resources/prueba-voz.wav"), d = b.indexOf("data") + 8;
const voz = Float32Array.from({ length: (b.length - d) >> 1 }, (_, i) => b.readInt16LE(d + i * 2) / 32768);
const TEXTO = "And so, my fellow Americans, ask not what your country can do for you, ask what you can do for your country.";
const repetir = (n: number) => { const r = new Float32Array(voz.length * n); for (let i = 0; i < n; i++) r.set(voz, i * voz.length); return r; };

describe("dictado local: que no se pierda nada", () => {
  it.each([1, 0.3, 0.1])("una transcripción completa no se repite (volumen %s)", (v) => {
    const m = voz.map((x) => x * v + (Math.random() - 0.5) * 0.004);
    expect(seQuedaCorto(TEXTO, m)).toBe(false);
    expect(seQuedaCorto("And so, my fellow", m)).toBe(true);
    expect(seQuedaCorto("", m)).toBe(true);
  });
  it("el silencio no se repite", () => {
    const s = Float32Array.from({ length: 16000 * 30 }, () => (Math.random() - 0.5) * 0.004);
    expect(segundosDeVoz(s)).toBeLessThan(1);
    expect(seQuedaCorto("", s)).toBe(false);
  });
  it("los trozos suman toda la grabación y caben en 28 segundos", () => {
    const m = repetir(8), t = trocear(m);
    expect(t.reduce((a, x) => a + x.length, 0)).toBe(m.length);
    expect(Math.max(...t.map((x) => x.length))).toBeLessThanOrEqual(28 * 16000);
    expect(trocear(voz)).toHaveLength(1);
  });
  it("se queda la versión más completa", () => {
    expect(masCompleta("uno dos", "uno dos tres")).toBe("uno dos tres");
    expect(masCompleta("uno dos", "")).toBe("uno dos");
  });
  it("quita lo que el motor repite y respeta lo que se parece", () => {
    expect(quitarRepeticiones("Hígado normal sin lesiones focales sin lesiones focales. Vesícula normal.")).toBe("Hígado normal sin lesiones focales. Vesícula normal.");
    const t = "Nódulo de 8 mm en el lóbulo superior derecho. Nódulo de 6 mm en el lóbulo superior derecho. L4-L5 normal. L5-S1 normal.";
    expect(quitarRepeticiones(t)).toBe(t);
  });
});
