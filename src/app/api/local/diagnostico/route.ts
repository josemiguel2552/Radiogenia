import { FICHEROS_NIVEL, nivelModelo } from "@/lib/model-sources";
import { NextResponse } from "next/server";
import { existsSync, readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";
import { MODELS, modelPath, modelsDir } from "@/lib/local-models";
import { isLocalMode, localWhisperUrl } from "@/lib/local-mode";

/**
 * Qué hay y qué falta, en una sola respuesta.
 *
 * Existe porque sin ella un fallo en el ordenador de otra persona es una
 * adivinanza. Pasó: "Internal server error" al generar, dos diagnósticos
 * míos equivocados seguidos y ninguna forma de comprobar cuál era cierto
 * sin pedirle a un radiólogo que buscara ficheros por el disco.
 *
 * Mira las cuatro cosas que pueden faltar, en el orden en que importan:
 * el binario del motor, el modelo que carga, si responde, y qué dijo
 * mientras arrancaba.
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

async function responde(url: string): Promise<{ ok: boolean; detalle: string }> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return { ok: true, detalle: `HTTP ${res.status}` };
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    return { ok: false, detalle: m.includes("abort") ? "sin respuesta (2,5 s)" : m };
  }
}

export async function GET() {
  if (!isLocalMode()) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const binDir = process.env.RADIOGENAI_BIN_DIR || "";
  /** Cada motor vive en su subcarpeta para que sus DLL no se pisen. */
  const enCarpeta = (sub: string) => {
    const d = binDir ? join(binDir, sub) : "";
    return d && existsSync(d) ? readdirSync(d) : [];
  };
  const llama = enCarpeta("llama");
  const whisper = enCarpeta("whisper");
  const llamaGpu = enCarpeta("llama-cuda");
  const whisperGpu = enCarpeta("whisper-cuda");
  const sueltos = binDir && existsSync(binDir)
    ? readdirSync(binDir).filter((f) => !["llama", "whisper", "llama-cuda", "whisper-cuda"].includes(f))
    : [];
  const exe = (lista: string[], n: string) =>
    lista.find((f) => f === n || f === `${n}.exe`) || null;

  const modelos = MODELS.map((m) => {
    const p = modelPath(m.file);
    const hay = existsSync(p);
    return {
      fichero: m.file,
      etiqueta: m.label,
      presente: hay,
      bytes: hay ? statSync(p).size : 0,
      esperado: m.approxBytes,
      // Un .part es una descarga a medias: el síntoma es idéntico al de
      // "no hay modelo", pero la causa y el arreglo son distintos.
      aMedias: existsSync(`${p}.part`),
    };
  });

  const urlTexto = process.env.OLLAMA_URL || "";
  const urlVoz = localWhisperUrl();

  const [texto, voz] = await Promise.all([
    urlTexto ? responde(`${urlTexto}/v1/models`) : Promise.resolve({ ok: false, detalle: "sin URL" }),
    // /health y no la raíz: el motor de voz no sirve "/" y respondía 404,
    // que en la pantalla se leía como un motor medio roto estando bien.
    responde(`${urlVoz}/health`),
  ]);

  let registro: string[] = [];
  let lanzado = "";
  /** Lo que tardó el motor de voz en su prueba de arranque; null si no la ha pasado. */
  let vozMs: number | null = null;
  const logPath = process.env.RADIOGENAI_LOG;
  if (logPath && existsSync(logPath)) {
    try {
      const todo = readFileSync(logPath, "utf8").split("\n").filter(Boolean);
      // En TODO el registro y no en lo que se enseña: el motor escribe varias
      // líneas por petición y, tras unos informes, el arranque ya no estaba
      // entre las 120 últimas; la barra pasaba a decir «sin gráfica».
      lanzado = todo.findLast((l) => /lanzando llama-server/.test(l)) || "";
      const prueba = todo.findLast((l) => /voz lista en|lanzando whisper-server|voz: NO transcribe/.test(l)) || "";
      vozMs = Number(/voz lista en \S+: (\d+) ms/.exec(prueba)?.[1]) || null;
      // Las líneas de la voz, siempre: con los informes por medio se perdían.
      const ultimas = todo.slice(-120);
      registro = [...todo.slice(0, -120).filter((l) => /\bvoz\b|whisper-server(:| terminó)|lanzando whisper/.test(l)).slice(-30), ...ultimas];
    } catch { /* ignorar */ }
  }

  // En qué corre el modelo de texto, según lo que dejó escrito el
  // lanzador: la última vez que arrancó, ¿desde la carpeta CUDA, y siguió
  // ahí o tuvo que volver a la CPU?
  const enGrafica = /llama-cuda/.test(lanzado);

  // El ajuste fino con casos reales, si alguien lo ha copiado en la
  // carpeta de modelos (no se descarga: se entrenó con casos clínicos).
  const ajuste = modelPath(FICHEROS_NIVEL[nivelModelo()].ajuste);
  const conAjuste = existsSync(ajuste);

  return NextResponse.json({
    grafica: enGrafica,
    vozMs,
    ajuste: { presente: conAjuste, ruta: ajuste, bytes: conAjuste ? statSync(ajuste).size : 0 },
    nivel: nivelModelo(),
    carpetas: {
      modelos: modelsDir(),
      binarios: binDir,
      registro: logPath || null,
    },
    binarios: {
      carpetaExiste: Boolean(binDir && existsSync(binDir)),
      cuantos: llama.length + whisper.length + sueltos.length,
      // Separados a propósito: si los dos motores comparten carpeta,
      // sus DLL del mismo nombre se pisan y el ejecutable muere al
      // arrancar. Verlo aquí es ver la causa, no el síntoma.
      motorTexto: exe(llama, "llama-server") || exe(sueltos, "llama-server"),
      motorVoz: exe(whisper, "whisper-server") || exe(sueltos, "whisper-server"),
      enSubcarpetas: llama.length > 0 && whisper.length > 0,
      // Versiones para gráfica NVIDIA; el lanzador las usa si hay
      // controlador y, si fallan al arrancar, vuelve a las de CPU.
      motorTextoGpu: exe(llamaGpu, "llama-server"),
      motorVozGpu: exe(whisperGpu, "whisper-server"),
      sueltos: sueltos.length,
    },
    modelos,
    motores: {
      texto: { url: urlTexto, ...texto },
      voz: { url: urlVoz, ...voz },
    },
    registro,
  });
}
