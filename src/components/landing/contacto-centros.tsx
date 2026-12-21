"use client";

import { useState } from "react";
import { Check, Loader2, HardDrive } from "lucide-react";
import type { PublicLang } from "@/lib/public-i18n";

/**
 * El formulario de contacto para clínicas y hospitales: desde que se
 * acabaron las suscripciones individuales, es la única entrada al
 * producto. Lo usan la landing y /hospitals, así que vive aquí una sola
 * vez: con dos copias, el día que cambie un campo una de las dos dejaría
 * de mandarlo.
 */
export function ContactoCentros({ t, lang }: { t: (k: string) => string; lang: PublicLang }) {
  const [f, setF] = useState({
    name: "", role: "", email: "", phone: "", institution: "", country: "", radiologists: "", message: "",
  });
  const [localInterest, setLocalInterest] = useState(false);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setF((prev) => ({ ...prev, [k]: e.target.value }));

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim() || !f.email.trim() || !f.institution.trim() || !f.message.trim()) return;
    setSending(true);
    setError("");
    try {
      const res = await fetch("/api/enterprise-inquiry", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...f, localInterest, lang }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(data.error || t("hosp.error"));
      } else {
        setSent(true);
      }
    } catch {
      setError(t("hosp.error"));
    } finally {
      setSending(false);
    }
  }

  const input =
    "w-full rounded-lg bg-white/5 border border-white/10 px-4 py-2.5 text-sm text-white placeholder:text-gray-500 focus:outline-none focus:border-brand-bright/50 focus:ring-1 focus:ring-brand-bright/30";

  if (sent) {
    return (
      <div className="flex flex-col items-center text-center gap-3 py-10">
        <span className="h-12 w-12 rounded-full bg-emerald-500/15 flex items-center justify-center">
          <Check className="h-6 w-6 text-emerald-400" />
        </span>
        <p className="text-gray-200 max-w-md">{t("hosp.success")}</p>
      </div>
    );
  }

  return (
    <form onSubmit={enviar} className="space-y-3">
      <div className="grid sm:grid-cols-2 gap-3">
        <input className={input} required aria-label={t("hosp.field_name")} placeholder={`${t("hosp.field_name")} *`} value={f.name} onChange={set("name")} autoComplete="name" />
        <input className={input} aria-label={t("hosp.field_role")} placeholder={t("hosp.field_role")} value={f.role} onChange={set("role")} autoComplete="organization-title" />
        <input className={input} required type="email" aria-label={t("hosp.field_email")} placeholder={`${t("hosp.field_email")} *`} value={f.email} onChange={set("email")} autoComplete="email" />
        <input className={input} type="tel" aria-label={t("hosp.field_phone")} placeholder={t("hosp.field_phone")} value={f.phone} onChange={set("phone")} autoComplete="tel" />
        <input className={input} required aria-label={t("hosp.field_institution")} placeholder={`${t("hosp.field_institution")} *`} value={f.institution} onChange={set("institution")} autoComplete="organization" />
        <input className={input} aria-label={t("hosp.field_country")} placeholder={t("hosp.field_country")} value={f.country} onChange={set("country")} autoComplete="country-name" />
      </div>
      <select aria-label={t("hosp.field_radiologists")} className={`${input} ${f.radiologists ? "" : "text-gray-400"}`} value={f.radiologists} onChange={set("radiologists")}>
        <option value="">{t("hosp.field_radiologists")}</option>
        {["1–5", "6–15", "16–40", "41–100", "100+"].map((r) => (
          <option key={r} value={r} className="text-black">{r}</option>
        ))}
      </select>
      <textarea className={`${input} min-h-[110px]`} required aria-label={t("hosp.field_message")} placeholder={`${t("hosp.field_message")} *`} value={f.message} onChange={set("message")} />
      <label className="flex items-start gap-3 rounded-lg border border-white/10 bg-white/[0.03] px-4 py-3 cursor-pointer hover:border-white/20 transition-colors">
        <input type="checkbox" className="mt-1 accent-[#7c83ff]" checked={localInterest} onChange={(e) => setLocalInterest(e.target.checked)} />
        <span className="text-sm">
          <span className="flex items-center gap-1.5 font-medium text-gray-200">
            <HardDrive className="h-3.5 w-3.5 text-brand-bright" />
            {t("hosp.field_local")}
          </span>
          <span className="block text-xs text-gray-400 mt-0.5">{t("hosp.field_local_desc")}</span>
        </span>
      </label>
      {error && <p className="text-sm text-red-400">{error}</p>}
      <button
        type="submit"
        disabled={sending}
        className="w-full sm:w-auto inline-flex items-center justify-center gap-2 text-sm font-semibold px-6 py-3 rounded-full bg-gradient-to-r from-brand-deep via-brand-violet to-brand-cyan btn-crafted disabled:opacity-60"
      >
        {sending && <Loader2 className="h-4 w-4 animate-spin" />}
        {sending ? t("hosp.sending") : t("hosp.submit")}
      </button>
      <p className="text-[11px] text-gray-400">{t("hosp.required_note")}</p>
    </form>
  );
}
