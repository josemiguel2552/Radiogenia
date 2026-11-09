"use client";

/**
 * Convierte lo grabado a WAV de 16 kHz mono.
 *
 * Hace falta porque el navegador graba en webm/opus y el motor de voz
 * local no lo entiende: su lector de audio soporta WAV, MP3 y FLAC, y
 * recurre a ffmpeg para lo demás — que no viene en la versión de
 * Windows. El síntoma sin esto no es un error claro, es una
 * transcripción vacía o un fallo al leer el fichero.
 *
 * 16 kHz mono porque es exactamente lo que el modelo consume: mandar
 * 48 kHz estéreo es seis veces más bytes que el servidor va a tirar de
 * todas formas remuestreando.
 *
 * Se hace en el navegador y no en el servidor para no meter un
 * transcodificador en el instalador: el navegador ya trae el
 * descodificador, que es la parte difícil.
 */

const DESTINO_HZ = 16000;

/** Media de los canales: una voz dictada no gana nada en estéreo. */
export function aMono(buffer: AudioBuffer): Float32Array {
  if (buffer.numberOfChannels === 1) return buffer.getChannelData(0);
  const salida = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const canal = buffer.getChannelData(c);
    for (let i = 0; i < buffer.length; i++) salida[i] += canal[i] / buffer.numberOfChannels;
  }
  return salida;
}

/**
 * Remuestrea con interpolación lineal.
 *
 * No es un remuestreador bueno —un filtro decente evitaría el aliasing
 * de las frecuencias altas— pero la voz vive muy por debajo de los
 * 8 kHz que sobreviven a 16 kHz, así que lo que se pierde no es voz.
 * La alternativa, un OfflineAudioContext, cuesta más código y más
 * tiempo por el mismo resultado audible.
 */
export function remuestrear(datos: Float32Array, origenHz: number): Float32Array {
  if (origenHz === DESTINO_HZ) return datos;
  const razon = origenHz / DESTINO_HZ;
  const largo = Math.floor(datos.length / razon);
  const salida = new Float32Array(largo);
  for (let i = 0; i < largo; i++) {
    const pos = i * razon;
    const a = Math.floor(pos);
    const b = Math.min(a + 1, datos.length - 1);
    salida[i] = datos[a] + (datos[b] - datos[a]) * (pos - a);
  }
  return salida;
}

/** Cabecera RIFF de 44 bytes y muestras de 16 bits con signo. */
export function aWav(muestras: Float32Array, hz: number): Blob {
  const buffer = new ArrayBuffer(44 + muestras.length * 2);
  const v = new DataView(buffer);
  const texto = (pos: number, s: string) => {
    for (let i = 0; i < s.length; i++) v.setUint8(pos + i, s.charCodeAt(i));
  };

  texto(0, "RIFF");
  v.setUint32(4, 36 + muestras.length * 2, true);
  texto(8, "WAVE");
  texto(12, "fmt ");
  v.setUint32(16, 16, true);          // tamaño del bloque fmt
  v.setUint16(20, 1, true);           // PCM sin comprimir
  v.setUint16(22, 1, true);           // un canal
  v.setUint32(24, hz, true);
  v.setUint32(28, hz * 2, true);      // bytes por segundo
  v.setUint16(32, 2, true);           // bytes por muestra
  v.setUint16(34, 16, true);          // bits por muestra
  texto(36, "data");
  v.setUint32(40, muestras.length * 2, true);

  let pos = 44;
  for (let i = 0; i < muestras.length; i++) {
    // Recortado antes de escalar: una muestra fuera de [-1, 1] daría la
    // vuelta al entero y sonaría como un chasquido.
    const m = Math.max(-1, Math.min(1, muestras[i]));
    v.setInt16(pos, m < 0 ? m * 0x8000 : m * 0x7fff, true);
    pos += 2;
  }
  return new Blob([buffer], { type: "audio/wav" });
}

export async function aWav16k(grabado: Blob): Promise<Blob> {
  const bytes = await grabado.arrayBuffer();
  const ctx = new AudioContext();
  try {
    const decodificado = await ctx.decodeAudioData(bytes);
    return aWav(remuestrear(aMono(decodificado), decodificado.sampleRate), DESTINO_HZ);
  } finally {
    void ctx.close();
  }
}
