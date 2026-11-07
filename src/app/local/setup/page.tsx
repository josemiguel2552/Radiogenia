"use client";

/**
 * The download that happens once, after installing.
 *
 * The two models are about 5 GB, which is too much to put in an installer
 * and too much to download in silence: a progress bar that stalls with no
 * number is indistinguishable from a hung application, and the person
 * waiting has no way to tell whether to keep waiting.
 */

import { useCallback, useEffect, useState } from "react";
import { Logo } from "@/components/ui/logo";
import { Button } from "@/components/ui/button";
import { HardDriveDownload } from "lucide-react";
import { useT } from "@/lib/i18n";
import "@/lib/i18n-local";

interface ModelRow {
  file: string;
  label: string;
  state: "missing" | "downloading" | "ready" | "failed";
  received: number;
  total: number;
  error?: string;
}

const gb = (bytes: number) => `${(bytes / 1_000_000_000).toFixed(1)} GB`;

export default function LocalSetupPage() {
  const t = useT();
  const [models, setModels] = useState<ModelRow[]>([]);
  const [downloading, setDownloading] = useState(false);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/local/models");
      const body = await res.json();
      setModels(body.models || []);
      setDownloading(Boolean(body.downloading));
      if (body.ready) window.location.href = "/dashboard";
    } catch { /* the next tick tries again */ }
  }, []);

  useEffect(() => {
    poll();
    const id = setInterval(poll, 1000);
    return () => clearInterval(id);
  }, [poll]);

  async function start() {
    setDownloading(true);
    await fetch("/api/local/models", { method: "POST" });
    poll();
  }

  const failed = models.some((m) => m.state === "failed");
  const total = models.reduce((n, m) => n + m.total, 0);
  const received = models.reduce((n, m) => n + m.received, 0);

  return (
    <div className="min-h-screen flex items-center justify-center bg-[#0a0a1a] p-6">
      <div className="max-w-md w-full space-y-6">
        <div className="flex justify-center"><Logo size="md" forceDark /></div>

        <div className="p-6 rounded-2xl border border-white/10 bg-white/[0.03] space-y-5">
          <div className="flex justify-center">
            <div className="h-12 w-12 rounded-full bg-cyan-500/10 flex items-center justify-center">
              <HardDriveDownload className="h-6 w-6 text-cyan-400" />
            </div>
          </div>

          <h1 className="text-xl font-bold text-white text-center">{t("local.setup.title")}</h1>
          <p className="text-sm text-gray-400 leading-relaxed text-center">
            {t("local.setup.intro")}
          </p>

          <div className="space-y-3">
            {models.map((m) => {
              const pct = m.total > 0 ? Math.min(100, Math.round((m.received / m.total) * 100)) : 0;
              return (
                <div key={m.file} className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-gray-300">{m.label}</span>
                    <span className="text-gray-500 tabular-nums">
                      {m.state === "ready" ? t("local.setup.done") : `${gb(m.received)} / ${gb(m.total)}`}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${m.state === "failed" ? "bg-red-500" : "bg-cyan-400"}`}
                      style={{ width: `${m.state === "ready" ? 100 : pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>

          {failed && (
            <p role="alert" className="text-sm text-red-400 leading-relaxed">
              {t("local.setup.failed")}
            </p>
          )}

          {!downloading || failed ? (
            <Button onClick={start} className="w-full">
              {failed ? t("local.setup.retry") : t("local.setup.start")}
            </Button>
          ) : (
            <p className="text-center text-sm text-gray-400 tabular-nums">
              {t("local.setup.working")} · {gb(received)} / {gb(total)}
            </p>
          )}

          <p className="text-[11px] text-gray-500 text-center leading-relaxed">
            {t("local.setup.resume_note")}
          </p>
        </div>
      </div>
    </div>
  );
}
