"use client";

/**
 * Página pública de descarga de la versión local: un botón grande y los
 * pasos para instalarla. El enlace vale 30 días desde la primera descarga.
 */
import "@/lib/i18n-descarga";
import { use, useEffect, useState } from "react";
import { UIPrefsProvider } from "@/lib/ui-prefs";
import { useT } from "@/lib/i18n";
import { Download, Loader2, ShieldAlert } from "lucide-react";

const fmt = (s: string, ...a: (string | number)[]) => a.reduce<string>((x, v, i) => x.replace(`{${i}}`, String(v)), s);

function Pagina({ token }: { token: string }) {
  const t = useT();
  const [estado, setEstado] = useState<"cargando" | "invalido" | { caduca: string | null; dias: number }>("cargando");

  useEffect(() => {
    fetch(`/api/descarga/${token}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => setEstado({ caduca: d.caduca, dias: d.dias }))
      .catch(() => setEstado("invalido"));
  }, [token]);

  const url = (f: string) => `/api/descarga/${token}?f=${f}`;

  return (
    <main className="min-h-screen bg-gray-50 dark:bg-[#0b0d12] px-4 py-10">
      <div className="mx-auto max-w-xl space-y-6">
        <div className="flex items-center gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/icon-192" alt="" className="h-10 w-10 rounded-xl" />
          <h1 className="text-2xl font-semibold text-gray-900 dark:text-white">{t("desc.title")}</h1>
        </div>

        {estado === "cargando" && (
          <p className="flex items-center gap-2 text-sm text-gray-500"><Loader2 className="h-4 w-4 animate-spin" />{t("desc.loading")}</p>
        )}

        {estado === "invalido" && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-5">
            <p className="flex items-center gap-2 font-semibold text-amber-700 dark:text-amber-400"><ShieldAlert className="h-4 w-4" />{t("desc.invalid_title")}</p>
            <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">{t("desc.invalid_text")}</p>
          </div>
        )}

        {typeof estado === "object" && (
          <>
            <p className="text-sm leading-relaxed text-gray-600 dark:text-gray-300">{t("desc.subtitle")}</p>
            <a href={url("windows")} className="flex items-center justify-center gap-2 rounded-xl bg-brand px-5 py-4 text-base font-semibold text-white shadow-sm hover:opacity-90">
              <Download className="h-5 w-5" />{t("desc.windows")}
            </a>
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {estado.caduca ? fmt(t("desc.valid_until"), new Date(estado.caduca).toLocaleDateString()) : fmt(t("desc.valid_first"), estado.dias)}{" "}
              {t("desc.private")}
            </p>

            <section className="rounded-xl border border-gray-200 bg-white p-5 dark:border-white/10 dark:bg-white/5">
              <h2 className="mb-3 font-semibold text-gray-900 dark:text-white">{t("desc.steps")}</h2>
              <ol className="space-y-3 text-sm leading-relaxed text-gray-700 dark:text-gray-200">
                {(["desc.step1", "desc.step2", "desc.step3", "desc.step4"] as const).map((k, i) => (
                  <li key={k} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand">{i + 1}</span>
                    <span>{t(k)}</span>
                  </li>
                ))}
              </ol>
              <p className="mt-4 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t("desc.license")}</p>
              <p className="mt-2 text-xs leading-relaxed text-gray-500 dark:text-gray-400">{t("desc.requirements")}</p>
            </section>

            <div className="text-sm text-gray-600 dark:text-gray-300">
              <span className="mr-2">{t("desc.other")}</span>
              <a className="text-brand underline" href={url("mac-arm64")}>{t("desc.mac_arm")}</a>
              {" · "}
              <a className="text-brand underline" href={url("mac-x64")}>{t("desc.mac_intel")}</a>
            </div>
          </>
        )}
      </div>
    </main>
  );
}

export default function DescargaPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  return (
    <UIPrefsProvider>
      <Pagina token={token} />
    </UIPrefsProvider>
  );
}
