"use client";

import { useState, useEffect } from "react";
import { usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { translate } from "@/lib/i18n";
import { detectPublicLang, PUBLIC_LANG_EVENT, type PublicLang } from "@/lib/public-lang";
import { readConsent, writeConsent, type Consent } from "@/lib/consent-cookies";

/** On signed-in pages, the language chosen in the product (Spanish until changed). */
function accountLang(): PublicLang | null {
  if (!/^\/(dashboard|admin|org|support|local)(\/|$)/.test(window.location.pathname)) return null;
  try {
    const lang = JSON.parse(localStorage.getItem("radiogenai_ui_prefs") || "{}").uiLanguage;
    return lang === "en" || lang === "pt" ? lang : "es";
  } catch {
    return "es";
  }
}

export function CookieBanner() {
  // This sits in the root layout, outside the account preferences, so it
  // follows the visitor's language itself — and the toggle on the page.
  const [lang, setLang] = useState<PublicLang>("es");
  const t = (key: string) => translate(lang, key);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const sync = () => setLang(accountLang() ?? detectPublicLang());
    sync();
    window.addEventListener(PUBLIC_LANG_EVENT, sync);
    return () => window.removeEventListener(PUBLIC_LANG_EVENT, sync);
  }, []);

  useEffect(() => {
    // Nothing to consent to in the downloadable version: it has no
    // analytics, no pixel and no network. Asking anyway would be a dialog
    // about a thing that does not happen.
    if (process.env.NEXT_PUBLIC_RADIOGENAI_DESKTOP === "1") return;
    if (readConsent() === null) setVisible(true);
  }, []);

  /** Records the answer AND announces it, so the trackers react to it on
   *  this page rather than on some later reload. */
  function accept(value: Consent) {
    writeConsent(value);
    setVisible(false);
  }

  // La evaluación ciega no usa analítica: el aviso solo taparía los casos.
  const ruta = usePathname();
  if (!visible || (ruta?.startsWith("/evaluacion/") || ruta?.startsWith("/descarga/"))) return null;

  return (
    // Its own colours, not the theme's: public pages are always dark while
    // the theme may be light, which left dark grey text on a dark page.
    <div role="region" aria-label="Cookies" className="fixed bottom-0 left-0 right-0 z-50 border-t border-white/10 bg-[#14142b] p-4 shadow-lg safe-area-bottom">
      <div className="mx-auto max-w-4xl flex flex-col sm:flex-row items-start sm:items-center gap-3">
        <p className="text-sm text-gray-200 flex-1">
          {t("cookie.message")}{" "}
          <a href="/legal" className="underline text-white hover:text-gray-200">
            {t("cookie.privacy_link")}
          </a>
          .
        </p>
        <div className="flex gap-2 shrink-0">
          <Button variant="outline" size="sm" className="bg-transparent border-white/40 text-white hover:bg-white/10 hover:text-white" onClick={() => accept("essential")}>
            {t("cookie.reject")}
          </Button>
          <Button size="sm" className="bg-white text-gray-900 hover:bg-gray-200" onClick={() => accept("all")}>
            {t("cookie.accept")}
          </Button>
        </div>
      </div>
    </div>
  );
}
