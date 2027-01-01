"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import { getRadiologyKeyterms, resolveDeepgramLanguage } from "@/lib/radiology-keywords";
import { isDesktopBuild } from "@/lib/desktop";
import { aWav, aWav16k } from "@/lib/wav";
import { Segmentador, unirTrozos, type Ritmo } from "@/lib/segmentador-voz";
import { useT, translate } from "@/lib/i18n";
import "@/lib/i18n-dictation";
import { readCredential, microphoneErrorKey, type DictationCredential } from "@/lib/dictation-session";

const LEVEL_THROTTLE_MS = 80;

// ── Deepgram tuning ──
const DG_TIMESLICE_MS = 100;
const DG_KEEPALIVE_MS = 8000;

/** Lo que tarda en transcribir el motor de este equipo decide el ritmo; se recuerda entre dictados. */
let ritmoLocal: Ritmo = "lento";
let ritmoMedido = false;
const RAPIDO_MS = 1500;

/** El dictado en curso de la versión instalada, transcrito por trozos. */
interface EnVivo {
  seg: Segmentador;
  trozos: string[];
  enCurso: Promise<void> | null;
  fallo: boolean;
  cerrado: boolean;
}

interface DictationQuota {
  usedSeconds: number;
  limitSeconds: number;
}

interface UseVoiceDictationOptions {
  language: string;
  onTranscript: (text: string) => void;
  onInterim?: (text: string) => void;
  onError?: (error: string) => void;
  onQuotaUpdate?: (quota: DictationQuota) => void;
  onRecordingDone?: () => void;
  onMaxDuration?: () => void;
  onWhisperRefine?: (whisperText: string, deepgramText: string) => void;
  templateSections?: string;
  studyContext?: string;
  modality?: string;
  studyType?: string;
  /** Phone-as-dictaphone pairing token; sent instead of session cookies. */
  remoteToken?: string;
  /** Language for error messages where there are no account preferences (the phone page). */
  uiLanguage?: "es" | "en" | "pt";
}

interface CachedToken extends DictationCredential {
  quota?: { usedSeconds: number; limitSeconds: number };
}

// Hard cap on a single dictation session. It auto-stops and transcribes what
// was captured; the user can click dictate again to continue. Keeps long
// unlimited (hospital) sessions bounded.
const MAX_DICTATION_MS = 6 * 60 * 1000;

export function useVoiceDictation({
  language,
  onTranscript,
  onInterim,
  onError,
  onQuotaUpdate,
  onRecordingDone,
  onMaxDuration,
  onWhisperRefine,
  templateSections,
  studyContext,
  modality,
  studyType,
  remoteToken,
  uiLanguage,
}: UseVoiceDictationOptions) {
  const remoteTokenRef = useRef(remoteToken);
  remoteTokenRef.current = remoteToken;
  const [isRecording, setIsRecording] = useState(false);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [isRefining, setIsRefining] = useState(false);
  const [audioLevel, setAudioLevel] = useState(0);
  const [interimText, setInterimText] = useState("");
  /** Varios segundos grabando sin que llegue ningún sonido. */
  const [sinSonido, setSinSonido] = useState(false);
  const oidoRef = useRef(false);
  const vivoRef = useRef<EnVivo | null>(null);
  const arrancandoRef = useRef(false);

  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const activeRef = useRef(false);
  const lastLevelUpdateRef = useRef(0);
  const interimTextRef = useRef("");
  const drainingRef = useRef(false);
  // 6-minute auto-stop
  const maxDurationTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopRecordingRef = useRef<(() => void) | null>(null);
  const onMaxDurationRef = useRef(onMaxDuration);
  onMaxDurationRef.current = onMaxDuration;

  // Stable refs so WS onmessage always calls the latest callbacks
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onInterimRef = useRef(onInterim);
  onInterimRef.current = onInterim;

  // ── Deepgram refs ──
  const wsRef = useRef<WebSocket | null>(null);
  const dgStartRef = useRef(0);
  const keepAliveRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const retryCountRef = useRef(0);
  const audioBufferRef = useRef<Blob[]>([]);
  const MAX_RETRIES = 2;

  // ── Whisper refinement refs ──
  const whisperAudioRef = useRef<Blob[]>([]);
  const dgAccumulatedRef = useRef("");
  const whisperSessionRef = useRef(0);
  const onWhisperRefineRef = useRef(onWhisperRefine);
  onWhisperRefineRef.current = onWhisperRefine;
  const templateSectionsRef = useRef(templateSections);
  templateSectionsRef.current = templateSections;
  const studyContextRef = useRef(studyContext);
  studyContextRef.current = studyContext;
  const modalityRef = useRef(modality);
  modalityRef.current = modality;
  const studyTypeRef = useRef(studyType);
  studyTypeRef.current = studyType;

  // The language can change without tearing down a live recording.
  const t = useT();
  const tRef = useRef(t);
  tRef.current = uiLanguage ? (key: string) => translate(uiLanguage, key) : t;

  // ── Pre-fetched token ──
  const cachedTokenRef = useRef<CachedToken | null>(null);
  const startDeepgramRef = useRef<((credential: DictationCredential, skipKeywords?: boolean) => Promise<void>) | null>(null);
  const connectWsRef = useRef<((credential: DictationCredential, skipKeywords?: boolean) => void) | null>(null);

  // ── Pre-fetch token on mount for instant start ──
  const fetchToken = useCallback(async (silent = false): Promise<CachedToken | null> => {
    const cached = cachedTokenRef.current;
    if (cached && Date.now() < cached.usableUntil) return cached;

    try {
      const res = await fetch("/api/transcribe/token", {
        method: "POST",
        headers: remoteTokenRef.current ? { "x-remote-dictation": remoteTokenRef.current } : undefined,
      });
      if (res.status === 429) {
        const data = await res.json();
        if (!silent) onError?.(data?.error || "Dictation limit reached");
        return null;
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        if (!silent) onError?.(tRef.current(data?.code === "DICTATION_DISABLED" ? "dictation.disabled" : "dictation.unavailable"));
        return null;
      }
      const data = await res.json();
      const credential = readCredential(data);
      if (!credential) {
        if (!silent) onError?.(tRef.current("dictation.unavailable"));
        return null;
      }
      const token: CachedToken = { ...credential, quota: data.quota };
      cachedTokenRef.current = token;
      return token;
    } catch {
      // A throw here is the network, not the service. Returning null silently
      // meant pressing dictate did nothing whatsoever: no recording, no error,
      // nothing to retry against.
      if (!silent) onError?.(tRef.current("dictation.network"));
      return null;
    }
  }, [onError]);

  useEffect(() => {
    // En la versión descargable no hay servicio de dictado al que pedir
    // una credencial: el motor está en esta máquina. Pedirla igualmente
    // dejaba un 500 en cada apertura del panel, que es ruido que
    // esconde los fallos de verdad.
    if (isDesktopBuild()) return;
    fetchToken(true);
  }, [fetchToken]);

  // ══════════════════════════════════════════════════════════════
  // Audio level meter
  // ══════════════════════════════════════════════════════════════
  const runLevelMeter = useCallback(() => {
    const analyser = analyserRef.current;
    if (!analyser || !activeRef.current) return;

    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);

    let sum = 0;
    for (let i = 0; i < data.length; i++) {
      const v = (data[i] - 128) / 128;
      sum += v * v;
    }
    const rms = Math.sqrt(sum / data.length);

    const now = Date.now();
    if (now - lastLevelUpdateRef.current > LEVEL_THROTTLE_MS) {
      lastLevelUpdateRef.current = now;
      setAudioLevel(Math.min(1, rms * 8));
      if (rms > 0.004) { if (!oidoRef.current) { oidoRef.current = true; setSinSonido(false); } }
      else if (!oidoRef.current && Date.now() - dgStartRef.current > 4000) setSinSonido(true);
    }

    animFrameRef.current = requestAnimationFrame(runLevelMeter);
  }, []);

  // ══════════════════════════════════════════════════════════════
  // Get microphone + audio context
  // ══════════════════════════════════════════════════════════════
  const initAudio = useCallback(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: {
        echoCancellation: true,
        noiseSuppression: true,
        autoGainControl: true,
        sampleRate: 16000,
        channelCount: 1,
      },
    });
    streamRef.current = stream;

    const audioCtx = new AudioContext({ sampleRate: 16000 });
    audioCtxRef.current = audioCtx;
    const source = audioCtx.createMediaStreamSource(stream);
    const analyser = audioCtx.createAnalyser();
    analyser.fftSize = 2048;
    source.connect(analyser);
    analyserRef.current = analyser;

    return stream;
  }, []);

  // ══════════════════════════════════════════════════════════════
  // Cleanup
  // ══════════════════════════════════════════════════════════════
  const cleanup = useCallback(() => {
    activeRef.current = false;

    if (maxDurationTimerRef.current) { clearTimeout(maxDurationTimerRef.current); maxDurationTimerRef.current = null; }
    if (keepAliveRef.current) { clearInterval(keepAliveRef.current); keepAliveRef.current = null; }
    if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }

    const recorder = recorderRef.current;
    if (recorder && recorder.state === "recording") {
      recorder.stop();
    }
    recorderRef.current = null;

    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "CloseStream" }));
      ws.close();
    }
    wsRef.current = null;

    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;

    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    analyserRef.current = null;

    setIsRecording(false);
    setIsTranscribing(false);
    setAudioLevel(0);
    interimTextRef.current = "";
    setInterimText("");
  }, []);

  const reportStreamingUsage = useCallback(() => {
    if (dgStartRef.current <= 0) return;
    const seconds = Math.round((Date.now() - dgStartRef.current) / 1000);
    dgStartRef.current = 0;
    if (seconds < 1) return;

    fetch("/api/transcribe/usage", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(remoteTokenRef.current ? { "x-remote-dictation": remoteTokenRef.current } : {}),
      },
      body: JSON.stringify({ seconds }),
    }).then((r) => r.ok ? r.json() : null).then((data) => {
      if (data?.dictation && onQuotaUpdate) {
        onQuotaUpdate(data.dictation);
      }
    }).catch(() => {});
  }, [onQuotaUpdate]);

  // ══════════════════════════════════════════════════════════════
  // DEEPGRAM: WebSocket connection (can be called independently on retry)
  // ══════════════════════════════════════════════════════════════
  const connectWs = useCallback((credential: DictationCredential, skipKeywords = false) => {
    const dgLang = resolveDeepgramLanguage(language);
    const params = new URLSearchParams({
      model: dgLang.startsWith("en") ? "nova-3-medical" : "nova-3",
      language: dgLang,
      smart_format: "true",
      punctuate: "true",
      numerals: "true",
      interim_results: "true",
      endpointing: "350",
      utterance_end_ms: "1500",
      vad_events: "true",
      channels: "1",
      sample_rate: "16000",
      diarize: "false",
    });

    if (!skipKeywords) {
      const keyterms = getRadiologyKeyterms(dgLang);
      keyterms.forEach((kt) => params.append("keyterm", kt));
    }

    const ws = new WebSocket(`wss://api.deepgram.com/v1/listen?${params}`, [credential.scheme, credential.key]);
    wsRef.current = ws;

    ws.onopen = () => {
      if (!activeRef.current) { ws.close(); return; }
      retryCountRef.current = 0;

      const buffered = audioBufferRef.current;
      audioBufferRef.current = [];
      for (const chunk of buffered) {
        ws.send(chunk);
      }

      keepAliveRef.current = setInterval(() => {
        if (ws.readyState === WebSocket.OPEN) {
          ws.send(JSON.stringify({ type: "KeepAlive" }));
        }
      }, DG_KEEPALIVE_MS);
    };

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);

        if (msg.type === "Results") {
          const alt = msg.channel?.alternatives?.[0];
          const transcript = alt?.transcript || "";

          if (!transcript) return;

          if (msg.is_final) {
            interimTextRef.current = "";
            setInterimText("");
            setIsTranscribing(false);
            dgAccumulatedRef.current += (dgAccumulatedRef.current ? " " : "") + transcript;
            onTranscriptRef.current(transcript);
          } else {
            interimTextRef.current = transcript;
            setInterimText(transcript);
            setIsTranscribing(true);
            onInterimRef.current?.(transcript);
          }
        }
      } catch { /* ignore non-JSON */ }
    };

    let wsErrored = false;

    ws.onerror = () => {
      wsErrored = true;
    };

    ws.onclose = (ev) => {
      if (drainingRef.current) return;
      if (!activeRef.current && !wsErrored) return;

      if (keepAliveRef.current) { clearInterval(keepAliveRef.current); keepAliveRef.current = null; }
      wsRef.current = null;

      const isAuthError = ev.code === 1008;

      if (isAuthError) {
        retryCountRef.current = 0;
        cachedTokenRef.current = null;
        reportStreamingUsage();
        cleanup();
        onError?.(tRef.current("dictation.unavailable"));
        return;
      }

      if (wsErrored) {
        const canRetry = retryCountRef.current < MAX_RETRIES;
        if (canRetry) {
          retryCountRef.current++;
          setTimeout(() => {
            if (!activeRef.current) return;
            cachedTokenRef.current = null;
            fetchToken(true).then((token) => {
              if (token && activeRef.current && connectWsRef.current) {
                connectWsRef.current(token, true);
              } else if (activeRef.current) {
                // Without this the microphone just switched itself off
                // mid-sentence, with nothing on screen to say why.
                reportStreamingUsage();
                cleanup();
                onError?.(tRef.current("dictation.lost"));
              }
            });
          }, 500);
          return;
        }
        retryCountRef.current = 0;
        reportStreamingUsage();
        cleanup();
        onError?.(tRef.current("dictation.lost"));
      }
    };
  }, [language, onError, fetchToken, cleanup, reportStreamingUsage]);

  connectWsRef.current = connectWs;

  // ══════════════════════════════════════════════════════════════
  // Start full pipeline: audio + WebSocket
  // ══════════════════════════════════════════════════════════════
  const startDeepgram = useCallback(async (credential: DictationCredential, skipKeywords = false) => {
    const stream = await initAudio();
    activeRef.current = true;
    dgStartRef.current = Date.now();

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : MediaRecorder.isTypeSupported("audio/mp4")
      ? "audio/mp4"
      : "";

    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorderRef.current = recorder;
    audioBufferRef.current = [];

    whisperAudioRef.current = [];
    dgAccumulatedRef.current = "";
    whisperSessionRef.current++;

    recorder.ondataavailable = (e) => {
      if (e.data.size === 0) return;
      whisperAudioRef.current.push(e.data);
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(e.data);
      } else {
        audioBufferRef.current.push(e.data);
      }
    };

    recorder.start(DG_TIMESLICE_MS);
    setIsRecording(true);
    animFrameRef.current = requestAnimationFrame(runLevelMeter);

    // Hard 6-minute cap: auto-stop + transcribe what was captured.
    if (maxDurationTimerRef.current) clearTimeout(maxDurationTimerRef.current);
    maxDurationTimerRef.current = setTimeout(() => {
      maxDurationTimerRef.current = null;
      if (activeRef.current) {
        onMaxDurationRef.current?.();
        stopRecordingRef.current?.();
      }
    }, MAX_DICTATION_MS);

    connectWs(credential, skipKeywords);
  }, [initAudio, runLevelMeter, connectWs]);

  startDeepgramRef.current = startDeepgram;

  // ══════════════════════════════════════════════════════════════
  // Whisper refinement: send buffered audio for accurate final transcript
  // ══════════════════════════════════════════════════════════════
  const sendWhisperRefinement = useCallback(async (durationSec: number, snapshotBlobs: Blob[], snapshotDgText: string, sessionId: number) => {
    if (!snapshotBlobs.length || !snapshotDgText.trim() || !onWhisperRefineRef.current) return;

    const blobType = snapshotBlobs[0]?.type || "audio/webm";
    const audioBlob = new Blob(snapshotBlobs, { type: blobType });
    if (audioBlob.size < 1000) return;

    const ext = blobType.includes("mp4") ? "mp4" : "webm";
    setIsRefining(true);
    try {
      const form = new FormData();
      form.append("audio", audioBlob, `dictation.${ext}`);
      form.append("language", language);
      form.append("duration_seconds", String(Math.round(durationSec)));
      form.append("context", snapshotDgText.slice(-200));
      if (templateSectionsRef.current) form.append("template_sections", templateSectionsRef.current);
      if (studyContextRef.current) form.append("study_context", studyContextRef.current);
      if (modalityRef.current) form.append("modality", modalityRef.current);
      if (studyTypeRef.current) form.append("study_type", studyTypeRef.current);

      const res = await fetch("/api/transcribe/refine", {
        method: "POST",
        headers: remoteTokenRef.current ? { "x-remote-dictation": remoteTokenRef.current } : undefined,
        body: form,
      });
      if (whisperSessionRef.current !== sessionId) { setIsRefining(false); return; }
      if (res.ok) {
        const data = await res.json();
        if (data.text?.trim()) {
          onWhisperRefineRef.current(data.text.trim(), snapshotDgText);
        }
      }
    } catch { /* Whisper refinement is best-effort */ }
    setIsRefining(false);
  }, [language]);

  // ══════════════════════════════════════════════════════════════
  // Public API
  // ══════════════════════════════════════════════════════════════
  /**
   * El dictado de la versión descargable.
   *
   * No hay WebSocket ni servicio externo: se graba y, al parar, el audio
   * va al motor de voz de esta misma máquina por /api/transcribe.
   *
   * Mientras se habla se van transcribiendo los trozos entre pausas (ver
   * segmentador-voz) y el texto se enseña aparte; al cuadro solo llega el
   * definitivo, al parar. La ruta anterior abría un WebSocket a un servicio de terceros y mandaba
   * la voz del radiólogo fuera, cosa que en esta versión no puede pasar.
   */
  const pedirTrozo = useCallback(async (muestras: Float32Array, previo: string): Promise<string | null> => {
    const form = new FormData();
    form.append("audio", aWav(muestras, 16000), "dictado.wav");
    form.append("language", language);
    form.append("context", previo.slice(-200));
    if (templateSections) form.append("template_sections", templateSections);
    try {
      const r = await fetch("/api/transcribe", { method: "POST", body: form, signal: AbortSignal.timeout(ritmoLocal === "rapido" ? 20_000 : 180_000) });
      return r.ok ? String((await r.json()).text || "").trim() : null;
    } catch { return null; }
  }, [language, templateSections]);

  const transcribirTrozo = useCallback((v: EnVivo, muestras: Float32Array) => {
    const t0 = performance.now();
    v.enCurso = pedirTrozo(muestras, unirTrozos(v.trozos)).then((texto) => {
      ritmoLocal = performance.now() - t0 < RAPIDO_MS ? "rapido" : "lento";
      ritmoMedido = true;
      if (texto === null) v.fallo = true;
      else if (texto) {
        v.trozos.push(texto);
        if (vivoRef.current === v) setInterimText(unirTrozos(v.trozos));
      }
    }).finally(() => { v.enCurso = null; });
  }, [pedirTrozo]);

  const startLocalDictation = useCallback(async () => {
    const stream = await initAudio();
    activeRef.current = true;
    dgStartRef.current = Date.now();
    oidoRef.current = false;
    setSinSonido(false);
    setInterimText("");
    // El lanzador ya midió el motor al arrancar. Mientras no se sepa, lento:
    // con el procesador, un trozo corto cuesta lo que uno de 30 segundos y al
    // parar había que esperar dos o tres veces más.
    if (!ritmoMedido) {
      void fetch("/api/local/diagnostico", { cache: "no-store" }).then((r) => r.json()).then((d) => {
        if (!ritmoMedido && d.vozMs) { ritmoLocal = d.vozMs < RAPIDO_MS ? "rapido" : "lento"; ritmoMedido = true; }
      }).catch(() => { /* se mide con el primer trozo */ });
    }
    void audioCtxRef.current?.resume();

    // Si la captura en vivo no se puede montar, se graba igual y se
    // transcribe todo al parar, como siempre.
    const v: EnVivo = { seg: new Segmentador(), trozos: [], enCurso: null, fallo: false, cerrado: false };
    vivoRef.current = v;
    const ctx = audioCtxRef.current;
    if (ctx?.audioWorklet) {
      ctx.audioWorklet.addModule("/captura-voz.js").then(() => {
        if (ctx.state === "closed" || !activeRef.current || vivoRef.current !== v) return;
        const nodo = new AudioWorkletNode(ctx, "captura-voz", { numberOfOutputs: 0 });
        nodo.port.onmessage = (e: MessageEvent<Float32Array>) => {
          if (v.cerrado) return;
          v.seg.agregar(e.data);
          if (v.enCurso || v.fallo) return;
          const c = v.seg.corte(ritmoLocal);
          if (c) transcribirTrozo(v, c);
        };
        ctx.createMediaStreamSource(stream).connect(nodo);
      }).catch(() => { v.fallo = true; });
    } else v.fallo = true;

    const mimeType = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : MediaRecorder.isTypeSupported("audio/webm")
      ? "audio/webm"
      : MediaRecorder.isTypeSupported("audio/mp4")
      ? "audio/mp4"
      : "";

    const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    recorderRef.current = recorder;
    whisperAudioRef.current = [];
    recorder.ondataavailable = (e) => { if (e.data.size > 0) whisperAudioRef.current.push(e.data); };
    recorder.start(DG_TIMESLICE_MS);
    setIsRecording(true);
    animFrameRef.current = requestAnimationFrame(runLevelMeter);

    if (maxDurationTimerRef.current) clearTimeout(maxDurationTimerRef.current);
    maxDurationTimerRef.current = setTimeout(() => {
      maxDurationTimerRef.current = null;
      if (activeRef.current) {
        onMaxDurationRef.current?.();
        stopRecordingRef.current?.();
      }
    }, MAX_DICTATION_MS);
  }, [initAudio, runLevelMeter, transcribirTrozo]);

  /** Manda lo grabado al motor de voz local y entrega el texto. */
  const finishLocalDictation = useCallback(async (durationSec: number) => {
    const blobs = [...whisperAudioRef.current];
    whisperAudioRef.current = [];
    const v = vivoRef.current;
    if (v) v.cerrado = true;
    const terminar = () => {
      setIsTranscribing(false);
      if (vivoRef.current === v) { vivoRef.current = null; setInterimText(""); }
      onRecordingDone?.();
    };
    if (!blobs.length) { onError?.(tRef.current("dictation.not_understood")); terminar(); return; }

    // Lo ya transcrito vale: solo falta el final. Si se perdió audio por el
    // camino, se cortó sin pausa o hubo algún fallo, se transcribe la
    // grabación entera.
    if (v && !v.fallo && !v.seg.forzado && (v.trozos.length || v.enCurso) && v.seg.total / 16000 > durationSec * 0.95 - 0.5) {
      setIsTranscribing(true);
      await v.enCurso;
      const resto = v.seg.resto();
      const ultimo = resto && !v.fallo ? await pedirTrozo(resto, unirTrozos(v.trozos)) : "";
      const todo = ultimo !== null && !v.fallo ? unirTrozos([...v.trozos, ultimo]) : "";
      if (todo) {
        onTranscript(todo);
        terminar();
        return;
      }
    }

    const grabado = new Blob(blobs, { type: blobs[0]?.type || "audio/webm" });

    // A WAV antes de enviarlo: el motor de voz local lee WAV, MP3 y
    // FLAC, y para lo demás depende de ffmpeg, que no viene en la
    // versión de Windows. Si la conversión falla se manda lo grabado
    // tal cual, por si el motor de turno sí sabe leerlo.
    let blob = grabado;
    let nombre = "dictado.webm";
    try {
      blob = await aWav16k(grabado);
      nombre = "dictado.wav";
    } catch { /* se envía el original */ }

    const form = new FormData();
    form.append("audio", blob, nombre);
    form.append("language", language);
    form.append("duration_seconds", String(Math.round(durationSec)));
    if (templateSections) form.append("template_sections", templateSections);
    if (studyContext) form.append("study_context", studyContext);

    // Que se vea que está trabajando. Sin esto, entre soltar el botón y
    // que aparezca el texto no pasaba nada en pantalla: en la CPU de un
    // portátil eso son varios segundos, y con el motor de texto ocupado
    // pueden ser bastantes más. Desde fuera era indistinguible de un
    // dictado que había fallado — y así se interpretó.
    setIsTranscribing(true);
    try {
      const res = await fetch("/api/transcribe", { method: "POST", body: form });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        onError?.(body.error || tRef.current("dictation.local_no_answer"));
        return;
      }
      const texto = String(body.text || "").trim();
      if (texto) {
        onTranscript(texto);
      } else {
        // Silencio, o audio que el motor no ha entendido. Decirlo es
        // mejor que no hacer nada, que parece una avería.
        onError?.(body.ilegible
          ? tRef.current("dictation.local_garbled")
          : tRef.current("dictation.not_understood"));
      }
      if (body.dictation && onQuotaUpdate) onQuotaUpdate(body.dictation);
    } catch {
      onError?.(tRef.current("dictation.local_unreachable"));
    } finally {
      terminar();
    }
  }, [language, templateSections, studyContext, onTranscript, onError, onQuotaUpdate, onRecordingDone, pedirTrozo]);

  const startRecording = useCallback(async () => {
    try {
      if (isDesktopBuild()) {
        // Dos pulsaciones seguidas de F2 abrían dos grabaciones a la vez.
        if (arrancandoRef.current || activeRef.current) return;
        arrancandoRef.current = true;
        try { await startLocalDictation(); } finally { arrancandoRef.current = false; }
        return;
      }
      retryCountRef.current = 0;
      const token = await fetchToken();
      if (!token) return;

      if (token.quota && onQuotaUpdate) {
        onQuotaUpdate(token.quota);
      }
      await startDeepgram(token);
    } catch (err) {
      console.error("[dictation] could not start:", err);
      onError?.(tRef.current(microphoneErrorKey(err)));
    }
  }, [fetchToken, startDeepgram, startLocalDictation, onError, onQuotaUpdate]);

  const stopRecording = useCallback(() => {
    if (maxDurationTimerRef.current) { clearTimeout(maxDurationTimerRef.current); maxDurationTimerRef.current = null; }
    const durationSec = dgStartRef.current > 0 ? (Date.now() - dgStartRef.current) / 1000 : 0;

    if (isDesktopBuild()) {
      // El trozo final llega en un ondataavailable ASÍNCRONO después de
      // stop(), así que esperar a onstop no es un detalle: sin eso se
      // pierde el final de la frase, que es donde suele estar la medida.
      const recorder = recorderRef.current;
      const stream = streamRef.current, ctx = audioCtxRef.current;
      recorderRef.current = null;
      streamRef.current = null;
      audioCtxRef.current = null;
      analyserRef.current = null;
      activeRef.current = false;
      setAudioLevel(0);
      setSinSonido(false);
      if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }
      setIsRecording(false);

      let entregado = false;
      const entregar = () => {
        if (entregado) return;
        entregado = true;
        // Soltar el micrófono. Se quedaba abierto tras cada dictado, y los
        // contextos de audio se acumulaban hasta que el navegador no daba más.
        stream?.getTracks().forEach((p) => p.stop());
        void ctx?.close().catch(() => {});
        void finishLocalDictation(durationSec);
      };
      if (recorder && recorder.state === "recording") {
        recorder.onstop = entregar;
        recorder.stop();
        setTimeout(entregar, 600);
      } else {
        entregar();
      }
      return;
    }

    reportStreamingUsage();

    const recorder = recorderRef.current;
    recorderRef.current = null;

    // Take the audio for Whisper only once the recorder has handed over its
    // last chunk. stop() dispatches a final ondataavailable ASYNCHRONOUSLY, so
    // snapshotting straight after the call misses the tail of the dictation —
    // and since the refined text replaces what Deepgram heard, the radiologist
    // loses the end of what they said. The drain below already waits 250 ms
    // for this same chunk to reach Deepgram; this path was not waiting for it.
    let handedOver = false;
    const takeAudioAndRefine = () => {
      if (handedOver) return;
      handedOver = true;
      const snapshotBlobs = [...whisperAudioRef.current];
      const snapshotDgText = dgAccumulatedRef.current + (interimTextRef.current ? (dgAccumulatedRef.current ? " " : "") + interimTextRef.current : "");
      whisperAudioRef.current = [];
      dgAccumulatedRef.current = "";

      if (durationSec >= 2) {
        sendWhisperRefinement(durationSec, snapshotBlobs, snapshotDgText, whisperSessionRef.current);
      }
    };

    if (recorder && recorder.state === "recording") {
      // onstop fires after that final ondataavailable, so the tail is in hand.
      recorder.onstop = takeAudioAndRefine;
      recorder.stop();
      // Belt and braces: if onstop never arrives, refine what we have rather
      // than silently dropping the refinement altogether.
      setTimeout(takeAudioAndRefine, 400);
    } else {
      takeAudioAndRefine();
    }

    // Stop the level meter and keep-alive but keep WS open for draining
    if (animFrameRef.current) { cancelAnimationFrame(animFrameRef.current); animFrameRef.current = null; }
    if (keepAliveRef.current) { clearInterval(keepAliveRef.current); keepAliveRef.current = null; }
    setIsRecording(false);
    drainingRef.current = true;

    const finalize = () => {
      if (!drainingRef.current) return;
      drainingRef.current = false;
      const pending = interimTextRef.current;
      if (pending) {
        interimTextRef.current = "";
        onTranscriptRef.current(pending);
      }
      cleanup();
      setTimeout(() => onRecordingDone?.(), 50);
    };

    // Give recorder's final ondataavailable time to send, then tell Deepgram to finalize
    setTimeout(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: "CloseStream" }));

        // Patch onmessage: if Deepgram sends a final result during drain, resolve early
        const prevOnMessage = ws.onmessage;
        ws.onmessage = (event) => {
          prevOnMessage?.call(ws, event);
          try {
            const msg = JSON.parse(event.data);
            if (msg.type === "Results" && msg.is_final && msg.channel?.alternatives?.[0]?.transcript) {
              finalize();
            }
          } catch { /* ignore */ }
        };

        // Safety timeout — finalize even if Deepgram doesn't respond
        setTimeout(finalize, 1200);
      } else {
        finalize();
      }
    }, 250);
  }, [cleanup, reportStreamingUsage, onRecordingDone, sendWhisperRefinement]);

  stopRecordingRef.current = stopRecording;

  const toggleRecording = useCallback(() => {
    if (isRecording) {
      stopRecording();
    } else {
      startRecording();
    }
  }, [isRecording, startRecording, stopRecording]);

  return {
    isRecording,
    isTranscribing,
    isRefining,
    audioLevel,
    interimText,
    sinSonido,
    toggleRecording,
    startRecording,
    stopRecording,
  };
}
