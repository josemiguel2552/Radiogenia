/**
 * De dónde salen los modelos. Solo datos: ni fs, ni crypto, ni red.
 *
 * Está separado de local-models.ts por una razón que no se ve leyendo
 * el código: el guardián de red lo necesita, el guardián lo carga el
 * hook de instrumentación, y Next compila ese hook TAMBIÉN para el
 * entorno edge, donde no existen los módulos de Node. Importar desde
 * allí el fichero que descarga —que usa fs, crypto y streams— rompía la
 * compilación entera.
 *
 * Así que la lista vive aquí, sin dependencias, y la leen los dos. Una
 * sola lista: con dos copias, el día que cambie un modelo el síntoma
 * sería una descarga bloqueada por el propio guardián, que es de los
 * fallos más difíciles de interpretar que hay.
 */

export interface ModelSource {
  /** El nombre con el que lo busca el lanzador. */
  file: string;
  /** Cómo se llama en la pantalla de descarga. */
  label: string;
  /** Tamaño real, medido por el workflow que los comprueba. */
  approxBytes: number;
  /** Su origen, cuando no hay un espejo propio configurado. */
  url: string;
  /** sha256 conocido, para rechazar una descarga que llegue mal. */
  sha256?: string;
  /**
   * Publicado cifrado (AES-256-GCM): se descifra con la clave de la
   * licencia. Sin esa clave no se descarga.
   */
  cifrado?: boolean;
  /** La app funciona sin él: no bloquea la puesta en marcha. */
  opcional?: boolean;
  /**
   * Para qué equipo es: "9b" (cualquiera) o "27b" (gráfica de ≥14 GB).
   * Sin nivel, lo usan todos (el dictado).
   */
  nivel?: NivelModelo;
}

export type NivelModelo = "9b" | "27b";

/**
 * El nivel de este equipo. Lo decide el lanzador (desktop/main.js) según
 * la memoria de la gráfica y lo pasa en RADIOGENAI_NIVEL.
 */
export function nivelModelo(): NivelModelo {
  return process.env.RADIOGENAI_NIVEL === "27b" ? "27b" : "9b";
}

/** Fichero del modelo de informes y de su ajuste, según el nivel. */
export const FICHEROS_NIVEL: Record<NivelModelo, { informe: string; ajuste: string }> = {
  "9b": { informe: "radiogenia-report-9b.gguf", ajuste: "radiogenia-ajuste-4.gguf" },
  "27b": { informe: "radiogenia-report-27b.gguf", ajuste: "radiogenia-ajuste-27b.gguf" },
};

/**
 * El ajuste de la versión anterior: sirve hasta que llega el nuevo (el
 * lanzador lo carga mientras tanto y lo borra después).
 */
export const AJUSTE_ANTERIOR = "radiogenia-ajuste-2.gguf";

/** La combinación elegida para un equipo de oficina sin GPU. */
export const MODEL_SOURCES: ModelSource[] = [
  {
    // El ajuste fino con casos reales. Va PRIMERO: son 346 MB y así está
    // en su sitio antes de que termine el modelo base y arranque el motor,
    // que solo lo carga al arrancar.
    file: "radiogenia-ajuste-4.gguf",
    label: "Ajuste con casos reales",
    approxBytes: 346_261_217,
    url: "https://radiogen.ai/api/local/ajuste/radiogenia-ajuste-4.enc",
    cifrado: true,
    opcional: true,
    nivel: "9b",
  },
  {
    // Qwen3.5-9B: es la base sobre la que se entrenó el ajuste fino con
    // casos reales (radiogenia-ajuste-4.gguf), que solo funciona sobre ella.
    // Medido en casos de evaluación, ya sin ajustar coloca el 82 % de las
    // frases en su sección. Nombre de fichero nuevo para que se descargue
    // en lugar del de 8B, que el lanzador borra.
    file: "radiogenia-report-9b.gguf",
    label: "Redacción de informes",
    approxBytes: 6_169_341_984,
    url: "https://huggingface.co/bartowski/Qwen_Qwen3.5-9B-GGUF/resolve/main/Qwen_Qwen3.5-9B-Q4_K_M.gguf",
    sha256: "d784ce9eda1a5a7b51e8f705a9e6310844bf4f173654d115823c775fdea56d43",
    nivel: "9b",
  },
  {
    // Equipos con gráfica de ≥14 GB: Qwen3.6-27B, ajustado con los mismos
    // 3.566 ejemplos que el 9B. Q3_K_M, la misma cuantización con la que
    // se evaluó.
    file: "radiogenia-ajuste-27b.gguf",
    label: "Ajuste con casos reales (27B)",
    approxBytes: 420_000_000,
    url: "https://radiogen.ai/api/local/ajuste/radiogenia-ajuste-27b.enc",
    cifrado: true,
    opcional: true,
    nivel: "27b",
  },
  {
    file: "radiogenia-report-27b.gguf",
    label: "Redacción de informes (27B)",
    approxBytes: 14_818_071_040,
    url: "https://huggingface.co/bartowski/Qwen_Qwen3.6-27B-GGUF/resolve/main/Qwen_Qwen3.6-27B-Q3_K_M.gguf",
    sha256: "ab367163bc15ded0051e05acec58de1f2cb78b03168ba58de7ccfb79d3728fe4",
    nivel: "27b",
  },
  {
    file: "radiogenia-voice-q5.bin",
    label: "Dictado por voz",
    // Turbo cuantizado q5_0: ~1 GB menos que el f16, con una pérdida de
    // precisión mínima. Lo que se oiga mal lo arregla corregirDictado
    // (src/lib/correccion-dictado.ts).
    approxBytes: 574_041_195,
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo-q5_0.bin",
    sha256: "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",
  },
];

/** El espejo propio, si se ha configurado uno. */
export function modelsBaseUrl(): string | null {
  const base = process.env.RADIOGENAI_MODELS_URL;
  return base ? base.replace(/\/+$/, "") : null;
}

/** La dirección concreta de un modelo: el espejo si lo hay, su origen si no. */
export function modelUrl(spec: ModelSource): string {
  const base = modelsBaseUrl();
  return base ? `${base}/${spec.file}` : spec.url;
}

/** Los hosts a los que es legítimo salir para descargarlos. */
export function modelsHosts(): string[] {
  const base = modelsBaseUrl();
  const urls = base ? [base] : MODEL_SOURCES.map((m) => m.url);
  const hosts: string[] = [];
  for (const u of urls) {
    try { hosts.push(new URL(u).hostname); } catch { /* ignorar */ }
  }
  return hosts;
}
