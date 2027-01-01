import { NextRequest, NextResponse } from "next/server";
import { isLocalMode, localWhisperUrl } from "@/lib/local-mode";
import { createClient } from "@/lib/supabase/server";
import { getGlobalAIConfig, checkDictationLimit, incrementDictationUsage } from "@/lib/auth-helpers";
import { getWhisperPrompt } from "@/lib/whisper-prompts";
import { logAudioCost } from "@/lib/log-ai-cost";
import { postprocessWhisper } from "@/lib/whisper-postprocess";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { toErrorResponse } from "@/lib/api-error";
import { quitarRepeticiones } from "@/lib/dictado-local";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // En el propio ordenador no hay a quién proteger de un exceso de
    // peticiones, y el dictado en vivo hace una por pausa.
    if (!isLocalMode()) {
      const rl = rateLimit(`transcribe:${user.id}`, RATE_LIMITS.transcribe);
      if (!rl.allowed) return rl.errorResponse!;
    }

    const globalConfig = await getGlobalAIConfig();

    const formData = await req.formData();
    const audioFile = formData.get("audio") as File | null;
    const language = (formData.get("language") as string) || "";
    const studyContext = (formData.get("study_context") as string) || "";
    const templateSections = (formData.get("template_sections") as string) || "";
    const context = (formData.get("context") as string) || "";
    const durationSeconds = Math.max(0, Math.min(120, Number(formData.get("duration_seconds")) || 0));

    if (!audioFile) {
      return NextResponse.json({ error: "No audio file" }, { status: 400 });
    }

    // Nothing to meter on your own machine: no minutes are being bought
    // from anyone, and no hospital administrator exists to switch dictation
    // off. The licence already decided whether this copy may run at all.
    const quota = isLocalMode()
      ? { allowed: true, reason: "", usedSeconds: 0, limitSeconds: 0 }
      : await checkDictationLimit(user.id);
    if (!quota.allowed && quota.reason === "org_disabled") {
      // Not a quota, and no plan upgrade would lift it: this hospital has
      // dictation switched off.
      return NextResponse.json({
        error: "Voice dictation is not enabled for your hospital",
        code: "DICTATION_DISABLED",
      }, { status: 403 });
    }
    if (!quota.allowed) {
      const usedMin = Math.round(quota.usedSeconds / 60);
      const limitMin = Math.round(quota.limitSeconds / 60);
      return NextResponse.json({
        error: `Dictation limit reached (${usedMin}/${limitMin} min). Upgrade your plan for more minutes.`,
        code: "DICTATION_LIMIT",
      }, { status: 429 });
    }

    // On one machine the audio never leaves it: whisper.cpp runs beside the
    // app and speaks the same endpoint, so there is no key to check and
    // nothing to send anywhere.
    const local = isLocalMode();
    const whisperKey = local
      ? "local"
      : globalConfig.whisperApiKey || (globalConfig.provider === "openai" ? globalConfig.apiKey : "");

    if (!whisperKey) {
      return NextResponse.json({
        error: "Voice dictation requires a Whisper API key (OpenAI). Configure it in Admin > AI Config.",
      }, { status: 400 });
    }

    const baseUrl = local
      // Sin /v1: ese prefijo es de la API de OpenAI, y el motor local
      // sirve /inference en la raíz.
      ? localWhisperUrl()
      : (globalConfig.provider === "custom" && globalConfig.customBaseUrl)
        ? globalConfig.customBaseUrl.replace(/\/+$/, "")
        : "https://api.openai.com/v1";

    const mimeToExt: Record<string, string> = {
      "audio/webm": "webm", "audio/webm;codecs=opus": "webm",
      "audio/ogg": "ogg", "audio/ogg;codecs=opus": "ogg",
      "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav",
      "audio/x-m4a": "m4a", "audio/flac": "flac",
    };
    // Si el tipo no viene o no se reconoce, se mira el contenido: un
    // WAV empieza por "RIFF....WAVE". El nombre importa porque el motor
    // local decide por la extensión si tiene que convertir el fichero
    // antes de leerlo, y llamar .webm a un WAV le hace buscar un
    // conversor que no está.
    let ext = mimeToExt[audioFile.type] || "";
    if (!ext) {
      const cabecera = Buffer.from(await audioFile.slice(0, 12).arrayBuffer());
      ext = cabecera.subarray(0, 4).toString() === "RIFF"
        && cabecera.subarray(8, 12).toString() === "WAVE" ? "wav" : "webm";
    }
    const fileName = `dictation.${ext}`;

    const whisperForm = new FormData();
    whisperForm.append("file", audioFile, fileName);
    if (!local) whisperForm.append("model", "whisper-1");
    whisperForm.append("response_format", "text");
    whisperForm.append("temperature", "0");
    if (language) whisperForm.append("language", language);

    // Construct prompt: prior transcript → study context → domain vocabulary.
    // Whisper keeps the LAST 224 tokens of the prompt, so domain vocab goes last.
    const domainPrompt = getWhisperPrompt(language || "es", templateSections || undefined);
    const priorContext = context ? context.slice(-200) : "";
    const parts: string[] = [];
    if (priorContext) parts.push(priorContext);
    if (studyContext) parts.push(studyContext);
    parts.push(domainPrompt);
    // Al motor local, sin guía. Medido con el motor de verdad y dos dictados
    // (probar-voz.yml): con ella se inventó «Hígado de 22 milímetros» al
    // principio de uno y se comió «superior» en «lóbulo superior derecho» en
    // el otro; sin ella, ninguna de las dos cosas y menos palabras mal.
    if (!local) whisperForm.append("prompt", parts.join("\n"));

    /*
     * whisper.cpp NO sirve el endpoint de OpenAI.
     *
     * Lo di por hecho y lo escribí así, y mi prueba de extremo a extremo
     * pasó porque el servidor falso que monté para probarla aceptaba
     * justamente lo que yo había supuesto. El real responde
     * "File Not Found (/v1/audio/transcriptions)": sus rutas son
     * /inference, /load y /health.
     *
     * Los nombres de los campos coinciden en lo que importa (file,
     * language, prompt, response_format), así que cambia la dirección y
     * poco más.
     */
    const endpoint = local ? `${baseUrl}/inference` : `${baseUrl}/audio/transcriptions`;
    const t0 = Date.now();
    const anotar = (que: string) => {
      // Duración y longitud, nunca el contenido.
      if (local) console.log(`[voz] ${((audioFile.size - 44) / 32000).toFixed(1)} s de audio → ${que} en ${Date.now() - t0} ms`);
    };
    const res = await fetch(endpoint, {
      method: "POST",
      ...(local ? { signal: AbortSignal.timeout(180_000) } : {}),
      // Un motor en esta misma máquina no autentica nada, y mandarle una
      // cabecera Authorization inventada solo añade ruido.
      headers: local ? {} : { Authorization: `Bearer ${whisperKey}` },
      body: whisperForm,
    }).catch((err) => {
      if (!local) throw err;
      anotar(`sin respuesta (${String(err)})`);
      return null;
    });
    // Sin mensaje: el dictado pone el suyo, en el idioma del usuario.
    if (!res) return NextResponse.json({}, { status: 503 });

    if (!res.ok) {
      const err = await res.text();
      if (local) { anotar(`HTTP ${res.status} ${err.slice(0, 120)}`); return NextResponse.json({}, { status: 503 }); }
      return NextResponse.json({ error: `Whisper API error: ${err}` }, { status: res.status });
    }

    // Increment dictation usage after successful transcription
    let newUsedSeconds = quota.usedSeconds;
    if (durationSeconds > 0) {
      const roundedSeconds = Math.ceil(durationSeconds);
      newUsedSeconds = await incrementDictationUsage(user.id, roundedSeconds);
      logAudioCost({ userId: user.id, action: "transcription", provider: "openai", model: "whisper-1", durationSeconds: roundedSeconds });
    }

    const cuerpo = await res.text();
    // response_format=text devuelve texto pelado, pero no todas las
    // versiones del motor local lo respetan: algunas contestan
    // {"text": "..."} igualmente. Desenvolverlo cuesta tres líneas y
    // evita que la transcripción salga con llaves y comillas dentro.
    let rawText = cuerpo;
    const recortado = cuerpo.trim();
    if (recortado.startsWith("{")) {
      try {
        const json = JSON.parse(recortado) as { text?: unknown; error?: unknown };
        if (local && json.error) { anotar(`error ${String(json.error).slice(0, 120)}`); return NextResponse.json({}, { status: 503 }); }
        if (typeof json.text === "string") rawText = json.text;
      } catch { /* no era JSON: se usa tal cual */ }
    }
    // El motor local pone cada segmento en una línea, corte donde corte. Un
    // salto a mitad de frase la partía en dos al hacer el informe; los que
    // dicta el radiólogo llegan como palabras («nueva línea»).
    if (local) rawText = quitarRepeticiones(rawText.replace(/\s*\n+\s*/g, " ").trim());
    const text = postprocessWhisper(rawText);
    // El motor respondió algo que no es texto (p. ej., "!!!!" de una
    // gráfica que falla): se deja constancia en el registro para poder
    // distinguirlo de un silencio. Solo la longitud, nunca el contenido.
    anotar(`${text.length} caracteres`);
    const ilegible = !text && rawText.trim().length > 0;
    if (ilegible && local) console.warn(`[voz] respuesta ilegible del motor local (${rawText.trim().length} caracteres)`);
    return NextResponse.json({
      text,
      ...(ilegible ? { ilegible: true } : {}),
      dictation: {
        usedSeconds: newUsedSeconds,
        limitSeconds: quota.limitSeconds,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
