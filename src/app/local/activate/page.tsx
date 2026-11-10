"use client";

/**
 * The first screen of the downloadable build.
 *
 * It exists because the local version is paid for, and because the
 * machine it runs on may never see the internet: the licence is pasted
 * once and verified here, against a public key compiled into the app.
 *
 * Two things carry the design. The paste button, because the licence is
 * two hundred characters of base64 that nobody types and that a careless
 * selection truncates; and the offline line at the bottom, because a
 * radiologist pasting a key into a medical application wants to know,
 * before they do it, that it is not being sent anywhere.
 */

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { AlertTriangle, ClipboardPaste, KeyRound, Loader2, ShieldCheck, WifiOff } from "lucide-react";
import { useT } from "@/lib/i18n";
import { LocalHeader, LocalScreen } from "@/components/local/local-screen";
import "@/lib/i18n-local";

export default function LocalActivatePage() {
  const t = useT();
  const [token, setToken] = useState("");
  const [state, setState] = useState<"idle" | "working" | "ok">("idle");
  const [error, setError] = useState("");
  /**
   * Why this screen is being shown.
   *
   * Arriving here after months of use is confusing: the gate sends an
   * expired copy straight to a blank form that says nothing about what
   * changed. Asking the server on arrival lets the screen open with the
   * reason already on it, and name the licence holder, instead of
   * waiting for the user to paste something to find out.
   */
  const [standing, setStanding] = useState<{ reason: string; email: string | null } | null>(null);

  useEffect(() => {
    fetch("/api/local/activate")
      .then((r) => r.json())
      .then((d) => { if (!d.valid) setStanding({ reason: d.reason, email: d.email }); })
      .catch(() => { /* the plain form is a fine fallback */ });
  }, []);

  async function activate(e: React.FormEvent) {
    e.preventDefault();
    setState("working");
    setError("");
    try {
      const res = await fetch("/api/local/activate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const body = await res.json();
      if (res.ok && body.valid) {
        setState("ok");
        // Si la licencia trae la clave del modelo ajustado, que empiece a
        // descargarse ya (en segundo plano: no hay que esperar).
        await fetch("/api/local/models", { method: "POST" }).catch(() => {});
        // A full reload, not a router push: the gate that sent us here
        // runs on the server and must re-read the licence file.
        window.location.href = "/dashboard";
        return;
      }
      setState("idle");
      setError(t(`local.activate.error.${body.reason || "malformed"}`));
    } catch {
      setState("idle");
      setError(t("local.activate.error.save"));
    }
  }

  async function pasteFromClipboard() {
    try {
      const text = await navigator.clipboard.readText();
      if (text.trim()) {
        setToken(text.trim());
        setError("");
      }
    } catch { /* the browser said no; the field still works by hand */ }
  }

  const busy = state !== "idle";

  return (
    <LocalScreen
      footer={
        <span className="inline-flex items-center gap-1.5">
          <WifiOff className="h-3 w-3" />
          {t("local.activate.offline_note")}
        </span>
      }
    >
      <form onSubmit={activate}>
        <LocalHeader icon={<KeyRound className="h-6 w-6" />} title={t("local.activate.title")}>
          {/* "para empezar a usarla" is wrong for someone whose licence ran
              out after months of use; in that case the amber note below
              carries the message and this would only contradict it. */}
          {standing?.reason === "expired" ? null : t("local.activate.intro")}
        </LocalHeader>

        {standing && (standing.reason === "expired" || standing.reason === "no-key") && (
          <div className="mx-7 mb-5 flex items-start gap-2.5 rounded-xl border border-amber-500/25 bg-amber-500/[0.07] px-3.5 py-3">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
            <p className="text-[0.76rem] leading-relaxed text-amber-200/90">
              {t(`local.activate.standing.${standing.reason}`)}
              {standing.email && standing.reason === "expired" && (
                <span className="mt-1 block text-amber-200/55">{standing.email}</span>
              )}
            </p>
          </div>
        )}

        <div className="space-y-3 px-7">
          <div className="flex items-center justify-between">
            <label htmlFor="license" className="text-[0.7rem] font-medium uppercase tracking-wider text-white/40">
              {t("local.activate.label")}
            </label>
            <button
              type="button"
              onClick={pasteFromClipboard}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.7rem] font-medium
                         text-white/55 transition hover:bg-white/[0.06] hover:text-white/85"
            >
              <ClipboardPaste className="h-3 w-3" />
              {t("local.activate.paste")}
            </button>
          </div>

          <div
            className={`rounded-2xl border bg-black/35 transition-colors
                        ${error ? "border-red-500/45" : "border-white/[0.09] focus-within:border-[#f0a63a]/55"}`}
          >
            <textarea
              id="license"
              value={token}
              onChange={(e) => { setToken(e.target.value); setError(""); }}
              rows={4}
              spellCheck={false}
              autoComplete="off"
              disabled={busy}
              placeholder={t("local.activate.placeholder")}
              className="w-full resize-none break-all bg-transparent px-4 py-3
                         font-mono text-[0.72rem] leading-relaxed text-white/85
                         placeholder:font-sans placeholder:text-[0.78rem] placeholder:text-white/25
                         outline-none disabled:opacity-50"
            />
          </div>

          <div className="pt-0.5">
            {error ? (
              <p role="alert" className="rounded-xl border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-[0.75rem] leading-relaxed text-red-300">
                {error}
              </p>
            ) : state === "ok" ? (
              <p className="inline-flex items-center gap-1.5 text-[0.78rem] text-emerald-400">
                <ShieldCheck className="h-3.5 w-3.5" />
                {t("local.activate.ok")}
              </p>
            ) : (
              <p className="text-[0.72rem] leading-relaxed text-white/35">{t("local.activate.where")}</p>
            )}
          </div>
        </div>

        <div className="px-7 pb-7 pt-6">
          <Button
            type="submit"
            disabled={!token.trim() || busy}
            className="h-11 w-full rounded-xl bg-[#f0a63a] text-[#111]
                       text-[0.9rem] font-semibold shadow-[0_10px_30px_-10px_rgba(240,166,58,0.45)]
                       transition hover:brightness-110 disabled:opacity-40 disabled:shadow-none"
          >
            {state === "working" ? (
              <span className="inline-flex items-center gap-2">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t("local.activate.working")}
              </span>
            ) : (
              t("local.activate.submit")
            )}
          </Button>
        </div>
      </form>
    </LocalScreen>
  );
}
