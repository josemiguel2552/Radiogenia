// Entrega las muestras del micrófono en bloques de 1.024 (64 ms a 16 kHz).
class CapturaVoz extends AudioWorkletProcessor {
  constructor() { super(); this.b = new Float32Array(1024); this.n = 0; }
  process(entradas) {
    const c = entradas[0] && entradas[0][0];
    if (c) {
      for (let i = 0; i < c.length; i++) {
        this.b[this.n++] = c[i];
        if (this.n === this.b.length) { this.port.postMessage(this.b, [this.b.buffer]); this.b = new Float32Array(1024); this.n = 0; }
      }
    }
    return true;
  }
}
registerProcessor("captura-voz", CapturaVoz);
