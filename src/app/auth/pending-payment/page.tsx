"use client";

/* Adonde llega una cuenta individual sin suscripción activa (redirección
   del layout del panel). Antes era el muro de pago con los planes; desde
   que Radiogen.AI solo trabaja con clínicas y hospitales, explica eso y
   lleva al formulario de contacto. No hay forma de pagar desde aquí. */

import Link from "next/link";
import { Logo } from "@/components/ui/logo";
import { Globe, LogOut, Building2 } from "lucide-react";
import { usePublicLang, nextLang, langLabel } from "@/lib/public-i18n";

export default function PendingPaymentPage() {
  const { lang, setLang, t } = usePublicLang();

  async function salir() {
    await fetch("/api/auth/logout", { method: "POST" });
    window.location.href = "/";
  }

  return (
    <div className="min-h-screen bg-[#0a0a1a] text-white flex flex-col items-center justify-center px-6">
      <div className="absolute top-5 right-5">
        <button onClick={() => setLang(nextLang(lang))} className="flex items-center gap-1.5 text-xs text-gray-400 hover:text-white">
          <Globe className="h-3.5 w-3.5" />
          {langLabel(lang)}
        </button>
      </div>
      <div className="w-full max-w-md text-center space-y-6">
        <div className="flex justify-center"><Logo size="md" forceDark /></div>
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-white/5 border border-white/10">
          <Building2 className="h-6 w-6 text-brand-bright" />
        </span>
        <p className="text-gray-300 leading-relaxed">{t("individual.closed")}</p>
        <div className="flex flex-col items-center gap-3">
          <Link href="/#contacto" className="text-sm font-semibold px-6 py-3 rounded-full bg-gradient-to-r from-brand-deep via-brand-violet to-brand-cyan btn-crafted">
            {t("cta.button")}
          </Link>
          <button onClick={salir} className="flex items-center gap-1.5 text-xs text-gray-500 hover:text-gray-300">
            <LogOut className="h-3.5 w-3.5" />
            {t("auth.signout")}
          </button>
        </div>
      </div>
    </div>
  );
}
