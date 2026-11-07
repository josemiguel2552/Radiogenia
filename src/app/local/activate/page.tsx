"use client";

/**
 * The first screen of the downloadable build.
 *
 * It exists because the local version is paid for, and because the machine
 * it runs on may never see the internet: the licence is pasted once and
 * verified here, against a public key compiled into the app.
 */

import { useState } from "react";
import { Logo } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";
import { Download, WifiOff } from "lucide-react";
import { useT } from "@/lib/i18n";
import "@/lib/i18n-local";

export default function LocalActivatePage() {
  const t = useT();
  const [token, setToken] = useState("");
  const [state, setState] = useState<"idle" | "working" | "ok">("idle");
  const [error, setError] = useState("");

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
        // A full reload, not a router push: the gate that sent us here runs
        // on the server and must re-read the licence file.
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

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0a0a1a] p-6">
      <div className="max-w-md w-full space-y-6">
        <div className="flex justify-center"><Logo size="md" forceDark /></div>

        <form onSubmit={activate} className="p-6 rounded-2xl border border-white/10 bg-white/[0.03] space-y-4">
          <div className="flex justify-center">
            <div className="h-12 w-12 rounded-full bg-cyan-500/10 flex items-center justify-center">
              <Download className="h-6 w-6 text-cyan-400" />
            </div>
          </div>

          <h1 className="text-xl font-bold text-white text-center">{t("local.activate.title")}</h1>
          <p className="text-sm text-gray-400 leading-relaxed text-center">{t("local.activate.intro")}</p>

          <div className="space-y-2">
            <label htmlFor="license" className="text-xs font-medium text-gray-300">
              {t("local.activate.label")}
            </label>
            <textarea
              id="license"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              rows={4}
              spellCheck={false}
              autoComplete="off"
              placeholder={t("local.activate.placeholder")}
              className="w-full rounded-lg bg-black/40 border border-white/10 px-3 py-2 text-xs font-mono text-gray-200 placeholder:text-gray-600 focus:outline-none focus:border-cyan-500/50 resize-none break-all"
            />
            <p className="text-[11px] text-gray-500">{t("local.activate.where")}</p>
          </div>

          {error && (
            <p role="alert" className="text-sm text-red-400 leading-relaxed">{error}</p>
          )}
          {state === "ok" && (
            <p className="text-sm text-emerald-400">{t("local.activate.ok")}</p>
          )}

          <Button type="submit" disabled={!token.trim() || state !== "idle"} className="w-full">
            {state === "working" ? t("local.activate.working") : t("local.activate.submit")}
          </Button>

          <p className="flex items-center justify-center gap-1.5 text-[11px] text-gray-500">
            <WifiOff className="h-3 w-3" />
            {t("local.activate.offline_note")}
          </p>
        </form>
      </div>
    </div>
  );
}
