"use client";

/**
 * The download that happens once, after installing.
 *
 * About 5 GB over whatever connection the hospital has, so this screen
 * is going to be looked at for a while. What it must never be is a bar
 * with no number: a stalled bar and a working one look identical, and
 * the person waiting has no way to tell whether to keep waiting. So it
 * shows megabytes, a percentage and the current speed, which together
 * can only mean one thing.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Check, HardDriveDownload, Loader2, RotateCcw } from "lucide-react";
import { useT } from "@/lib/i18n";
import { LocalHeader, LocalScreen } from "@/components/local/local-screen";
import "@/lib/i18n-local";

interface ModelRow {
  file: string;
  label: string;
  state: "missing" | "downloading" | "ready" | "failed";
  received: number;
  total: number;
  error?: string;
}

/** GB once it is worth saying GB, MB below that: "0.0 GB" tells nobody anything. */
const size = (b: number) =>
  b >= 1_000_000_000 ? `${(b / 1_000_000_000).toFixed(1)} GB` : `${Math.round(b / 1_000_000)} MB`;
const mbs = (bytesPerSecond: number) => `${(bytesPerSecond / 1_000_000).toFixed(1)} MB/s`;

export default function LocalSetupPage() {
  const t = useT();
  const [models, setModels] = useState<ModelRow[]>([]);
  const [downloading, setDownloading] = useState(false);
  const [speed, setSpeed] = useState(0);
  /** Previous sample, to turn a byte count into a rate. */
  const last = useRef<{ at: number; received: number } | null>(null);

  const poll = useCallback(async () => {
    try {
      const res = await fetch("/api/local/models");
      const body = await res.json();
      const rows: ModelRow[] = body.models || [];
      setModels(rows);
      setDownloading(Boolean(body.downloading));

      const received = rows.reduce((n, m) => n + m.received, 0);
      const now = Date.now();
      if (last.current) {
        const seconds = (now - last.current.at) / 1000;
        const delta = received - last.current.received;
        // Smoothed, because a raw per-second figure jitters enough to be
        // unreadable and makes a steady download look unstable.
        if (seconds > 0) setSpeed((prev) => (prev === 0 ? delta / seconds : prev * 0.7 + (delta / seconds) * 0.3));
      }
      last.current = { at: now, received };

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
  const pct = total > 0 ? Math.min(100, Math.round((received / total) * 100)) : 0;
  const running = downloading && !failed;

  return (
    <LocalScreen footer={t("local.setup.resume_note")}>
      <LocalHeader icon={<HardDriveDownload className="h-6 w-6" />} title={t("local.setup.title")}>
        {t("local.setup.intro")}
      </LocalHeader>

      <div className="px-7">
        {/* The one number that answers "is this moving?" */}
        <div className="mb-6 flex items-baseline justify-between">
          <span className="text-[2.4rem] font-semibold leading-none tracking-tight text-white tabular-nums">
            {pct}
            <span className="ml-0.5 text-[1.1rem] font-normal text-white/40">%</span>
          </span>
          <span className="text-right text-[0.72rem] leading-snug text-white/40 tabular-nums">
            {size(received)} / {size(total)}
            {running && speed > 0 && <><br />{mbs(speed)}</>}
          </span>
        </div>

        <div className="space-y-4">
          {models.map((m) => {
            const rowPct = m.state === "ready" ? 100
              : m.total > 0 ? Math.min(100, Math.round((m.received / m.total) * 100)) : 0;
            const active = m.state === "downloading";
            return (
              <div key={m.file} className="space-y-2">
                <div className="flex items-center justify-between text-[0.78rem]">
                  <span className="flex items-center gap-2 text-white/75">
                    {m.state === "ready" ? (
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                    ) : active ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-brand-cyan" />
                    ) : (
                      <span className="h-1.5 w-1.5 rounded-full bg-white/20" />
                    )}
                    {m.label}
                  </span>
                  <span className="text-[0.72rem] tabular-nums text-white/35">
                    {m.state === "ready" ? t("local.setup.done") : `${rowPct}%`}
                  </span>
                </div>

                <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                  <div
                    className={`h-full rounded-full transition-[width] duration-700 ease-out ${
                      m.state === "failed"
                        ? "bg-red-500/80"
                        : m.state === "ready"
                          ? "bg-emerald-400/80"
                          : "bg-gradient-to-r from-brand-indigo to-brand-cyan"
                    }`}
                    style={{ width: `${rowPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>

        {failed && (
          <p role="alert" className="mt-5 rounded-xl border border-red-500/20 bg-red-500/[0.07] px-3 py-2 text-[0.75rem] leading-relaxed text-red-300">
            {t("local.setup.failed")}
          </p>
        )}
      </div>

      <div className="px-7 pb-7 pt-6">
        {running ? (
          <p className="text-center text-[0.78rem] text-white/45">{t("local.setup.working")}…</p>
        ) : (
          <Button
            onClick={start}
            className="h-11 w-full rounded-xl bg-gradient-to-r from-brand-indigo to-brand-cyan
                       text-[0.9rem] font-semibold text-white shadow-[0_10px_30px_-10px_rgba(34,211,238,0.55)]
                       transition hover:brightness-110"
          >
            <span className="inline-flex items-center gap-2">
              {failed ? <RotateCcw className="h-4 w-4" /> : <HardDriveDownload className="h-4 w-4" />}
              {failed ? t("local.setup.retry") : t("local.setup.start")}
            </span>
          </Button>
        )}
      </div>
    </LocalScreen>
  );
}
