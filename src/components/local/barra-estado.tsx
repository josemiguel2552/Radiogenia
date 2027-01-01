"use client";

import "@/lib/i18n-local";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useT } from "@/lib/i18n";
import { isDesktopBuild } from "@/lib/desktop";

interface Estado { grafica: boolean; texto: boolean; voz: boolean }

/**
 * La barra inferior de la versión instalada: que se vea de un vistazo lo
 * que se paga — que nada sale del ordenador — y si los motores están
 * listos y en la gráfica. Se consulta cada 30 s; no cuesta nada, es local.
 */
export function BarraEstadoLocal() {
  const t = useT();
  const [e, setE] = useState<Estado | null>(null);

  useEffect(() => {
    if (!isDesktopBuild()) return;
    // El hueco de la barra lo deja .rg-marco (globals.css).
    let vivo = true;
    const leer = async () => {
      try {
        const r = await fetch("/api/local/diagnostico", { cache: "no-store" });
        if (!r.ok) return;
        const d = await r.json();
        if (vivo) setE({ grafica: Boolean(d.grafica), texto: Boolean(d.motores?.texto?.ok), voz: Boolean(d.motores?.voz?.ok) });
      } catch { /* sin estado: la barra sigue diciendo lo esencial */ }
    };
    void leer();
    const id = setInterval(leer, 30_000);
    return () => { vivo = false; clearInterval(id); };
  }, []);

  if (!isDesktopBuild()) return null;
  const mal = e && (!e.texto || !e.voz);

  return (
    <div className="fixed bottom-0 inset-x-0 z-40 h-[28px] flex items-center gap-4 px-3 text-[11px] border-t border-[hsl(var(--border))] bg-[hsl(var(--background))] text-[hsl(var(--muted-foreground))] select-none">
      <span className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
        <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
        {t("local.bar_offline")}
      </span>
      {e && <span>{e.grafica ? t("local.bar_gpu") : t("local.bar_cpu")}</span>}
      {e && !mal && <span>{t("local.bar_ready")}</span>}
      {e && !e.texto && <span className="text-amber-700 dark:text-amber-400">{t("local.bar_text_down")}</span>}
      {e && !e.voz && <span className="text-amber-700 dark:text-amber-400">{t("local.bar_voice_down")}</span>}
      <span className="ml-auto hidden md:inline opacity-80">{t("local.keys")}</span>
      <Link href="/local/diagnostico" className=" hover:text-[hsl(var(--foreground))]">{t("local.bar_details")}</Link>
    </div>
  );
}
