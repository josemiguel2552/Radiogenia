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
}

/** La combinación elegida para un equipo de oficina sin GPU. */
export const MODEL_SOURCES: ModelSource[] = [
  {
    // 8B y no 4B: el de 4B, probado por un radiólogo con casos reales,
    // repetía la misma frase en diez secciones y ponía las adenopatías
    // hiliares en "Cráneo y senos paranasales". Nombre de fichero nuevo a
    // propósito: quien ya tenga el de 4B descarga este en vez de seguir
    // usando el viejo creyendo que está al día.
    file: "radiogenia-report-8b.gguf",
    label: "Redacción de informes",
    approxBytes: 5_027_783_488,
    url: "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf",
    sha256: "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785",
  },
  {
    file: "radiogenia-voice.bin",
    label: "Dictado por voz",
    approxBytes: 1_624_555_275,
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
    sha256: "1fc70f774d38eb169993ac391eea357ef47c88757ef72ee5943879b7e8e2bc69",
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
