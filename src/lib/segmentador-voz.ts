/**
 * Corta el dictado en las pausas, para transcribirlo mientras se habla.
 *
 * El motor de voz gasta lo mismo en un trozo de 3 segundos que en uno de 30:
 * siempre procesa una ventana de 30. Por eso hay dos ritmos:
 *   - rápido (con gráfica, décimas de segundo por trozo): en cada pausa;
 *   - lento (sin gráfica): en una pausa pasados 20 segundos. No se gasta más
 *     que antes y se espera menos al parar.
 *
 * Lo transcrito por trozos es lo definitivo. Medido con el motor de verdad
 * (probar-voz.yml, 63 s de dictado sintético): todo de una, 18 % de palabras
 * mal, con frases repetidas; por trozos largos, 17 %; por pausas, 10 %.
 */
const HZ = 16000;
const MARCO = 320; // 20 ms
export type Ritmo = "rapido" | "lento";

export class Segmentador {
  private datos = new Float32Array(HZ * 32);
  private n = 0;
  private energia: number[] = [];
  private ruido = 0.004;
  /** Muestras recibidas desde el principio, para saber si se perdió audio. */
  total = 0;
  /** Se cortó sin pausa: puede haber partido una palabra. */
  forzado = false;

  agregar(bloque: Float32Array): void {
    if (this.n + bloque.length > this.datos.length) {
      const mas = new Float32Array(this.datos.length * 2);
      mas.set(this.datos.subarray(0, this.n));
      this.datos = mas;
    }
    this.datos.set(bloque, this.n);
    this.n += bloque.length;
    this.total += bloque.length;
    for (let f = this.energia.length; (f + 1) * MARCO <= this.n; f++) {
      let s = 0;
      for (let i = f * MARCO; i < (f + 1) * MARCO; i++) s += this.datos[i] * this.datos[i];
      const e = Math.sqrt(s / MARCO);
      // El ruido de fondo baja deprisa y sube despacio.
      this.ruido = e < this.ruido ? this.ruido * 0.9 + e * 0.1 : Math.min(0.02, this.ruido * 1.002);
      this.energia.push(e);
    }
    // Un silencio largo antes de hablar no se transcribe: cuesta y el motor
    // tiende a inventar una despedida.
    if (!this.hayVoz && this.n > HZ * 4) this.quitar(this.n - HZ / 2);
  }

  private esVoz(e: number): boolean { return e > Math.max(0.006, this.ruido * 3); }
  /** Al menos 200 ms de voz en lo pendiente. */
  get hayVoz(): boolean { return this.energia.filter((e) => this.esVoz(e)).length >= 10; }
  get segundos(): number { return this.n / HZ; }

  private pausaMs(): number {
    let f = this.energia.length;
    while (f > 0 && !this.esVoz(this.energia[f - 1])) f--;
    return (this.energia.length - f) * 20;
  }

  private quitar(muestras: number): Float32Array {
    const m = Math.floor(muestras / MARCO) * MARCO;
    const fuera = this.datos.slice(0, m);
    this.datos.copyWithin(0, m, this.n);
    this.n -= m;
    this.energia.splice(0, m / MARCO);
    return fuera;
  }

  /** El trozo listo para transcribir, o null si aún no toca. */
  corte(ritmo: Ritmo): Float32Array | null {
    if (!this.hayVoz) return null;
    const s = this.segundos, pausa = this.pausaMs();
    if (ritmo === "lento") return s >= 20 && pausa >= 600 ? this.quitar(this.n - HZ / 5) : null;
    if (s >= 2 && pausa >= 450) return this.quitar(this.n - HZ / 5);
    if (s < 12) return null;
    // Doce segundos sin respirar: por el punto más callado de los tres últimos.
    const desde = this.energia.length - 150;
    let mejor = desde;
    for (let f = desde; f < this.energia.length; f++) if (this.energia[f] < this.energia[mejor]) mejor = f;
    this.forzado = true;
    return this.quitar(mejor * MARCO);
  }

  resto(): Float32Array | null { return this.hayVoz ? this.quitar(this.n) : null; }
}

/** Une lo transcrito por trozos en un solo texto. */
export function unirTrozos(trozos: string[]): string {
  return quitarRepeticiones(trozos.map((t) => t.trim()).filter(Boolean).reduce((a, t) =>
    // El motor cierra cada trozo con un punto; si el siguiente sigue en
    // minúscula es que la pausa era a mitad de frase.
    !a ? t : /[a-záéíóúñüçãõâê]/.test(t[0]) ? `${a.replace(/(?<!\.)\.$/, "")} ${t}` : `${a} ${t}`, "").replace(/ {2,}/g, " "));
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
