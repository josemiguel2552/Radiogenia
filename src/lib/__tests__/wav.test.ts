import { describe, it, expect } from "vitest";
import { aWav, remuestrear } from "@/lib/wav";

/**
 * La conversión que hace posible el dictado local.
 *
 * El motor de voz solo lee WAV y el navegador graba webm, así que todo lo
 * que dicta el radiólogo pasa por aquí. La primera vez lo di por bueno
 * comprobando la cabecera del fichero, que es la mitad fácil: un WAV con
 * la cabecera perfecta y el audio a la velocidad equivocada suena a
 * ardilla o a disco lento, y el motor transcribe disparates o nada.
 * Estos tests comprueban que el SONIDO sobrevive, no solo el envoltorio.
 */

const seno = (hz: number, muestreo: number, segundos: number) => {
  const n = Math.round(muestreo * segundos);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) out[i] = 0.5 * Math.sin((2 * Math.PI * hz * i) / muestreo);
  return out;
};

/** Cruces por cero: dos por ciclo, así que miden la frecuencia. */
const cruces = (x: Float32Array | Int16Array) => {
  let c = 0;
  for (let i = 1; i < x.length; i++) if ((x[i - 1] < 0) !== (x[i] < 0)) c++;
  return c;
};

describe("remuestreo a 16 kHz", () => {
  it.each([48000, 44100, 16000])("conserva el tono desde %i Hz", (origen) => {
    // Un 440 Hz tiene que seguir siendo un 440 Hz. Si el remuestreo se
    // equivocase de razón, el tono subiría o bajaría — que en una voz
    // significa que el motor oye a otra persona hablando a otra velocidad.
    const salida = remuestrear(seno(440, origen, 1), origen);
    expect(salida.length).toBeGreaterThanOrEqual(15990);
    expect(salida.length).toBeLessThanOrEqual(16000);
    const hz = cruces(salida) / 2;
    expect(Math.abs(hz - 440)).toBeLessThan(5);
  });

  it("conserva la duración: un segundo sigue siendo un segundo", () => {
    expect(remuestrear(seno(300, 48000, 3), 48000).length / 16000).toBeCloseTo(3, 1);
  });

  it("no inventa volumen", () => {
    const salida = remuestrear(seno(440, 48000, 1), 48000);
    const pico = salida.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
    expect(pico).toBeGreaterThan(0.45);
    expect(pico).toBeLessThanOrEqual(0.5001);
  });
});

describe("el fichero WAV", () => {
  it("lleva la cabecera que el motor espera: PCM, mono, 16 kHz, 16 bits", async () => {
    const buf = Buffer.from(await aWav(seno(440, 16000, 1), 16000).arrayBuffer());
    expect(buf.subarray(0, 4).toString()).toBe("RIFF");
    expect(buf.subarray(8, 12).toString()).toBe("WAVE");
    expect(buf.readUInt16LE(20)).toBe(1);        // PCM
    expect(buf.readUInt16LE(22)).toBe(1);        // mono
    expect(buf.readUInt32LE(24)).toBe(16000);    // muestreo
    expect(buf.readUInt16LE(34)).toBe(16);       // bits
    expect(buf.readUInt32LE(40)).toBe(16000 * 2);
    expect(buf.length).toBe(44 + 16000 * 2);
  });

  it("y dentro está el mismo sonido", async () => {
    // La comprobación que faltaba: leer las muestras de vuelta y ver que
    // siguen siendo un 440 Hz, no solo que el fichero tiene buena pinta.
    const buf = Buffer.from(await aWav(seno(440, 16000, 1), 16000).arrayBuffer());
    const muestras = new Int16Array(buf.buffer, buf.byteOffset + 44, 16000);
    expect(Math.abs(cruces(muestras) / 2 - 440)).toBeLessThan(5);
  });

  it("recorta en vez de dar la vuelta cuando el audio satura", async () => {
    // Una muestra por encima de 1 convertida sin recortar se desborda y
    // pasa a ser un valor negativo enorme: un chasquido en plena palabra.
    const buf = Buffer.from(await aWav(new Float32Array([1.7, -2.3]), 16000).arrayBuffer());
    expect(buf.readInt16LE(44)).toBe(32767);
    expect(buf.readInt16LE(46)).toBe(-32768);
  });
});
