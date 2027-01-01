/**
 * La red de seguridad del dictado en la versión instalada.
 *
 * Se transcribe la grabación entera, de una vez. Hubo una versión (0.2.6 y
 * 0.2.7) que transcribía por trozos mientras se hablaba y daba eso por
 * definitivo: si el motor devolvía vacío para un trozo, se perdía sin aviso, y
 * de un dictado de 50 palabras quedaron 4. Ahora los trozos solo se usan para
 * repetir una transcripción que se ha quedado claramente corta.
 */
const HZ = 16000;
const MARCO = 320; // 20 ms

function energias(m: Float32Array): number[] {
  const e: number[] = [];
  for (let f = 0; (f + 1) * MARCO <= m.length; f++) {
    let s = 0;
    for (let i = f * MARCO; i < (f + 1) * MARCO; i++) s += m[i] * m[i];
    e.push(Math.sqrt(s / MARCO));
  }
  return e;
}

/** Segundos en los que se está hablando, sin las pausas. */
export function segundosDeVoz(m: Float32Array): number {
  const e = energias(m);
  if (!e.length) return 0;
  const fondo = [...e].sort((a, b) => a - b)[Math.floor(e.length / 10)];
  const umbral = Math.max(0.004, Math.min(0.02, fondo * 2.5));
  return e.filter((x) => x > umbral).length * MARCO / HZ;
}

const palabras = (t: string) => t.split(/\s+/).filter((x) => /[\p{L}\p{N}]/u.test(x)).length;

/** Nadie dicta a menos de una palabra por segundo de voz: falta texto. */
export function seQuedaCorto(texto: string, m: Float32Array): boolean {
  const voz = segundosDeVoz(m);
  return voz >= 5 && palabras(texto) < voz * 0.9;
}

/** La más completa de dos transcripciones del mismo audio. */
export const masCompleta = (a: string, b: string) => (palabras(b) > palabras(a) ? b : a);

/** Corta por el punto más callado entre los segundos 15 y 28. No descarta nada. */
export function trocear(m: Float32Array): Float32Array[] {
  const trozos: Float32Array[] = [];
  let desde = 0;
  while (m.length - desde > 28 * HZ) {
    const e = energias(m.subarray(desde + 15 * HZ, desde + 28 * HZ));
    let mejor = 0, menor = Infinity;
    for (let f = 0; f + 10 <= e.length; f++) {
      const s = e.slice(f, f + 10).reduce((a, b) => a + b, 0);
      if (s < menor) { menor = s; mejor = f; }
    }
    const corte = desde + 15 * HZ + (mejor + 5) * MARCO;
    trozos.push(m.slice(desde, corte));
    desde = corte;
  }
  trozos.push(m.slice(desde));
  return trozos;
}

const igual = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N} ]+/gu, "").trim();

/**
 * El motor repite a veces lo que acaba de decir, sobre todo tras una pausa:
 * la frase entera o sus últimas palabras. Solo se quita lo idéntico y seguido,
 * de tres palabras o más.
 */
export function quitarRepeticiones(texto: string): string {
  const frases = texto.split(/(?<=[.;])\s+(?=\p{L})/u);
  const sin = frases.filter((f, i) => !i || igual(f).split(" ").length < 3 || igual(f) !== igual(frases[i - 1])).join(" ");
  const p = sin.split(" ");
  for (let n = 12; n >= 3; n--) {
    for (let i = 0; i + 2 * n <= p.length; i++) {
      if (igual(p.slice(i, i + n).join(" ")) !== igual(p.slice(i + n, i + 2 * n).join(" "))) continue;
      // Se queda la segunda vez, que trae la puntuación con la que sigue la frase.
      p.splice(i, n); i--;
    }
  }
  return p.join(" ");
}
