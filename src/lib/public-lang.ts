/**
 * Which language a visitor without an account reads.
 *
 * Kept apart from the dictionary so that the cookie banner, which every page
 * loads, can ask without pulling in the whole landing's text.
 */
export type PublicLang = "es" | "en" | "pt";

export const PUBLIC_LANG_KEY = "radiogenai_public_lang";
/** Fired on window when the visitor picks another language. */
export const PUBLIC_LANG_EVENT = "radiogenai:public-lang";

const isLang = (v: unknown): v is PublicLang => v === "es" || v === "en" || v === "pt";

export function detectPublicLang(): PublicLang {
  if (typeof window === "undefined") return "es";
  try {
    const stored = localStorage.getItem(PUBLIC_LANG_KEY);
    if (isLang(stored)) return stored;
  } catch { /* storage blocked: go by the browser */ }
  const nav = navigator.language?.toLowerCase() || "";
  if (nav.startsWith("pt")) return "pt";
  return nav.startsWith("en") ? "en" : "es";
}
