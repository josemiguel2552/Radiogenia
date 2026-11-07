import { NextRequest, NextResponse } from "next/server";
import { isLocalMode, localWhisperUrl } from "@/lib/local-mode";
import { createClient } from "@/lib/supabase/server";
import { getGlobalAIConfig, checkDictationLimit, incrementDictationUsage } from "@/lib/auth-helpers";
import { getWhisperPrompt } from "@/lib/whisper-prompts";
import { logAudioCost } from "@/lib/log-ai-cost";
import { postprocessWhisper } from "@/lib/whisper-postprocess";
import { rateLimit, RATE_LIMITS } from "@/lib/rate-limit";
import { toErrorResponse } from "@/lib/api-error";

export async function POST(req: NextRequest) {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const rl = rateLimit(`transcribe:${user.id}`, RATE_LIMITS.transcribe);
    if (!rl.allowed) return rl.errorResponse!;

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
      ? `${localWhisperUrl()}/v1`
      : (globalConfig.provider === "custom" && globalConfig.customBaseUrl)
        ? globalConfig.customBaseUrl.replace(/\/+$/, "")
        : "https://api.openai.com/v1";

    const mimeToExt: Record<string, string> = {
      "audio/webm": "webm", "audio/webm;codecs=opus": "webm",
      "audio/ogg": "ogg", "audio/ogg;codecs=opus": "ogg",
      "audio/mp4": "m4a", "audio/mpeg": "mp3", "audio/wav": "wav",
      "audio/x-m4a": "m4a", "audio/flac": "flac",
    };
    const ext = mimeToExt[audioFile.type] || "webm";
    const fileName = `dictation.${ext}`;

    const whisperForm = new FormData();
    whisperForm.append("file", audioFile, fileName);
    whisperForm.append("model", local ? "whisper" : "whisper-1");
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
    whisperForm.append("prompt", parts.join("\n"));

    const res = await fetch(`${baseUrl}/audio/transcriptions`, {
      method: "POST",
      headers: { Authorization: `Bearer ${whisperKey}` },
      body: whisperForm,
    });

    if (!res.ok) {
      const err = await res.text();
      return NextResponse.json({ error: `Whisper API error: ${err}` }, { status: res.status });
    }

    // Increment dictation usage after successful transcription
    let newUsedSeconds = quota.usedSeconds;
    if (durationSeconds > 0) {
      const roundedSeconds = Math.ceil(durationSeconds);
      newUsedSeconds = await incrementDictationUsage(user.id, roundedSeconds);
      logAudioCost({ userId: user.id, action: "transcription", provider: "openai", model: "whisper-1", durationSeconds: roundedSeconds });
    }

    const rawText = await res.text();
    const text = postprocessWhisper(rawText);
    return NextResponse.json({
      text,
      dictation: {
        usedSeconds: newUsedSeconds,
        limitSeconds: quota.limitSeconds,
      },
    });
  } catch (error) {
    return toErrorResponse(error);
  }
}
