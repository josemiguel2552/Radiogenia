"use client";

import { useCallback, useEffect, useState } from "react";
import { Ban, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n";
import "@/lib/i18n-admin";
import { BILLING_PAUSED } from "@/lib/billing-paused";

interface Result {
  ok?: boolean; live?: boolean; paused?: number; already?: number; invoicesStopped?: number;
  sessionsExpired?: number; unrecognised?: string[]; errors?: string[]; error?: string;
}

/**
 * Opening the panel is what applies the pause in Stripe, and what re-applies
 * it: anything that slipped through since the last visit is caught here.
 */
export function BillingFreezeBanner() {
  const t = useT();
  const [state, setState] = useState<"running" | "done" | "failed">("running");
  const [r, setR] = useState<Result>({});

  const run = useCallback(async () => {
    setState("running");
    try {
      const res = await fetch("/api/admin/billing-freeze", { method: "POST" });
      const d: Result = await res.json().catch(() => ({}));
      setR(d);
      setState(res.ok && d.ok ? "done" : "failed");
    } catch {
      setR({});
      setState("failed");
    }
  }, []);

  useEffect(() => { if (BILLING_PAUSED) void run(); }, [run]);
  if (!BILLING_PAUSED) return null;

  const failed = state === "failed";
  return (
    <div role="status" className={`mb-4 rounded-xl border p-4 text-sm ${failed
      ? "border-red-300 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
      : "border-emerald-300 bg-emerald-50 text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200"}`}>
      <div className="flex items-start gap-3">
        {state === "running" ? <Loader2 className="h-4 w-4 mt-0.5 animate-spin shrink-0" /> : <Ban className="h-4 w-4 mt-0.5 shrink-0" />}
        <div className="flex-1 min-w-0 space-y-1">
          <p className="font-semibold">{t(`admin.freeze_${state}`)}</p>
          {state !== "running" && r.paused !== undefined && (
            <p className="text-xs">
              {t("admin.freeze_counts")
                .replace("{total}", String((r.paused ?? 0) + (r.already ?? 0)))
                .replace("{new}", String(r.paused ?? 0))
                .replace("{invoices}", String(r.invoicesStopped ?? 0))}
            </p>
          )}
          {r.live === false && <p className="text-xs font-semibold">{t("admin.freeze_test_key")}</p>}
          {!!r.unrecognised?.length && (
            <p className="text-xs break-all">{t("admin.freeze_unrecognised")} {r.unrecognised.join(", ")}</p>
          )}
          {failed && <p className="text-xs break-words">{r.errors?.join(" · ") || r.error}</p>}
        </div>
        {state !== "running" && (
          <Button size="sm" variant="outline" className="h-8 text-xs shrink-0" onClick={run}>{t("admin.freeze_again")}</Button>
        )}
      </div>
    </div>
  );
}
