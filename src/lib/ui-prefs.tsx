"use client";

import { createContext, useContext, useState, useEffect, useCallback, type ReactNode } from "react";
import { isDesktopBuild } from "./desktop";

/* ── Skin system ───────────────────────────────────────────────── */

export interface SkinVars {
  background: string;
  foreground: string;
  card: string;
  "card-foreground": string;
  popover: string;
  "popover-foreground": string;
  primary: string;
  "primary-foreground": string;
  secondary: string;
  "secondary-foreground": string;
  muted: string;
  "muted-foreground": string;
  accent: string;
  "accent-foreground": string;
  destructive: string;
  "destructive-foreground": string;
  border: string;
  input: string;
  ring: string;
}

export interface Skin {
  id: string;
  isDark: boolean;
  preview: { bg: string; primary: string; card: string; fg: string };
  vars: SkinVars;
}

/* Versión instalada: la luz de un negatoscopio. Grises con el tinte azulado
   de la base de la película y, encendido, solo lo que se pulsa. El ámbar
   queda libre para los avisos. De noche y de día. */
const ESTACION: Skin[] = [
  {
    id: "estacion",
    isDark: true,
    preview: { bg: "#13171a", primary: "#8ad3f0", card: "#1b2024", fg: "#e1e7ea" },
    vars: {
      background: "206 16% 8.5%",
      foreground: "200 16% 90%",
      card: "206 14% 12.5%",
      "card-foreground": "200 16% 90%",
      popover: "206 14% 14%",
      "popover-foreground": "200 16% 90%",
      primary: "197 77% 74%",
      "primary-foreground": "206 40% 10%",
      secondary: "206 12% 17%",
      "secondary-foreground": "200 16% 90%",
      muted: "206 12% 16%",
      "muted-foreground": "204 9% 63%",
      accent: "206 12% 19%",
      "accent-foreground": "200 16% 94%",
      destructive: "0 62% 52%",
      "destructive-foreground": "0 0% 100%",
      border: "206 11% 20%",
      input: "206 11% 24%",
      ring: "197 77% 74%",
    },
  },
  {
    id: "estacion-dia",
    isDark: false,
    preview: { bg: "#eceff1", primary: "#1b5876", card: "#fcfdfd", fg: "#1a2328" },
    vars: {
      background: "204 16% 94%",
      foreground: "206 24% 13%",
      card: "200 20% 99%",
      "card-foreground": "206 24% 13%",
      popover: "200 20% 99%",
      "popover-foreground": "206 24% 13%",
      primary: "200 63% 28%",
      "primary-foreground": "200 30% 98%",
      secondary: "204 14% 91%",
      "secondary-foreground": "206 24% 13%",
      muted: "204 14% 92%",
      "muted-foreground": "206 11% 38%",
      accent: "204 16% 89%",
      "accent-foreground": "206 24% 13%",
      destructive: "0 65% 45%",
      "destructive-foreground": "0 0% 100%",
      border: "204 13% 84%",
      input: "204 12% 78%",
      ring: "200 63% 28%",
    },
  },
];

/* El mismo tema en la web: grafito y ámbar. */
const ESTACION_WEB: Skin =
  {
    id: "estacion",
    isDark: true,
    preview: { bg: "#0f1114", primary: "#f0a63a", card: "#15181c", fg: "#d7dbe0" },
    vars: {
      background: "216 14% 7%",
      foreground: "213 12% 86%",
      card: "214 14% 10%",
      "card-foreground": "213 12% 86%",
      popover: "214 14% 10%",
      "popover-foreground": "213 12% 86%",
      primary: "36 86% 58%",
      "primary-foreground": "216 14% 7%",
      secondary: "214 12% 15%",
      "secondary-foreground": "213 12% 86%",
      muted: "214 12% 14%",
      "muted-foreground": "212 7% 52%",
      accent: "214 12% 16%",
      "accent-foreground": "213 12% 90%",
      destructive: "0 62% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "214 11% 16%",
      input: "214 11% 18%",
      ring: "36 86% 58%",
    },
  };

export const SKINS: Skin[] = [
  ...(isDesktopBuild() ? ESTACION : [ESTACION_WEB]),
  {
    id: "clasico",
    isDark: false,
    preview: { bg: "#ffffff", primary: "#3b82f6", card: "#ffffff", fg: "#0f172a" },
    vars: {
      background: "0 0% 100%",
      foreground: "222.2 84% 4.9%",
      card: "0 0% 100%",
      "card-foreground": "222.2 84% 4.9%",
      popover: "0 0% 100%",
      "popover-foreground": "222.2 84% 4.9%",
      primary: "221 83% 53%",
      "primary-foreground": "210 40% 98%",
      secondary: "210 40% 96.1%",
      "secondary-foreground": "222.2 47.4% 11.2%",
      muted: "210 40% 96.1%",
      "muted-foreground": "215.4 16.3% 46.9%",
      accent: "210 40% 96.1%",
      "accent-foreground": "222.2 47.4% 11.2%",
      destructive: "0 84.2% 60.2%",
      "destructive-foreground": "210 40% 98%",
      border: "214.3 31.8% 91.4%",
      input: "214.3 31.8% 91.4%",
      ring: "221 83% 53%",
    },
  },
  {
    id: "medianoche",
    isDark: true,
    preview: { bg: "#080e28", primary: "#38bdf8", card: "#111940", fg: "#e0f0ff" },
    vars: {
      background: "228 58% 9%",
      foreground: "220 60% 94%",
      card: "228 48% 16%",
      "card-foreground": "220 60% 94%",
      popover: "228 48% 16%",
      "popover-foreground": "220 60% 94%",
      primary: "199 89% 60%",
      "primary-foreground": "228 58% 9%",
      secondary: "228 35% 22%",
      "secondary-foreground": "220 50% 90%",
      muted: "228 35% 22%",
      "muted-foreground": "225 25% 55%",
      accent: "228 35% 22%",
      "accent-foreground": "220 50% 90%",
      destructive: "0 62% 40%",
      "destructive-foreground": "0 0% 100%",
      border: "228 30% 24%",
      input: "228 30% 24%",
      ring: "199 89% 60%",
    },
  },
  {
    id: "bosque",
    isDark: false,
    preview: { bg: "#c8e0cb", primary: "#059669", card: "#e6f2e8", fg: "#14332a" },
    vars: {
      background: "145 35% 88%",
      foreground: "155 40% 12%",
      card: "140 30% 94%",
      "card-foreground": "155 40% 12%",
      popover: "140 30% 94%",
      "popover-foreground": "155 40% 12%",
      primary: "162 83% 34%",
      "primary-foreground": "0 0% 100%",
      secondary: "140 25% 82%",
      "secondary-foreground": "155 30% 15%",
      muted: "140 25% 82%",
      "muted-foreground": "150 15% 40%",
      accent: "140 25% 82%",
      "accent-foreground": "155 30% 15%",
      destructive: "0 84% 60%",
      "destructive-foreground": "0 0% 100%",
      border: "140 22% 78%",
      input: "140 22% 78%",
      ring: "162 83% 34%",
    },
  },
  {
    id: "obsidiana",
    isDark: true,
    preview: { bg: "#180d30", primary: "#a78bfa", card: "#261547", fg: "#e8e0f8" },
    vars: {
      background: "268 45% 10%",
      foreground: "265 50% 93%",
      card: "268 38% 15%",
      "card-foreground": "265 50% 93%",
      popover: "268 38% 15%",
      "popover-foreground": "265 50% 93%",
      primary: "263 70% 74%",
      "primary-foreground": "268 45% 10%",
      secondary: "268 25% 21%",
      "secondary-foreground": "265 30% 88%",
      muted: "268 25% 21%",
      "muted-foreground": "265 18% 55%",
      accent: "268 25% 21%",
      "accent-foreground": "265 30% 88%",
      destructive: "0 62% 45%",
      "destructive-foreground": "0 0% 100%",
      border: "268 20% 24%",
      input: "268 20% 24%",
      ring: "263 70% 74%",
    },
  },
  {
    id: "arena",
    isDark: false,
    preview: { bg: "#dfc09e", primary: "#b45309", card: "#f2e4cc", fg: "#2d1f0e" },
    vars: {
      background: "33 55% 84%",
      foreground: "25 45% 12%",
      card: "34 50% 92%",
      "card-foreground": "25 45% 12%",
      popover: "34 50% 92%",
      "popover-foreground": "25 45% 12%",
      primary: "28 90% 38%",
      "primary-foreground": "0 0% 100%",
      secondary: "33 38% 77%",
      "secondary-foreground": "25 35% 15%",
      muted: "33 38% 77%",
      "muted-foreground": "25 20% 40%",
      accent: "33 38% 77%",
      "accent-foreground": "25 35% 15%",
      destructive: "0 84% 55%",
      "destructive-foreground": "0 0% 100%",
      border: "33 32% 72%",
      input: "33 32% 72%",
      ring: "28 90% 38%",
    },
  },
  {
    id: "coral",
    isDark: true,
    preview: { bg: "#2a0e18", primary: "#fb7185", card: "#3d1525", fg: "#fde0e8" },
    vars: {
      background: "345 42% 11%",
      foreground: "345 70% 93%",
      card: "345 35% 16%",
      "card-foreground": "345 70% 93%",
      popover: "345 35% 16%",
      "popover-foreground": "345 70% 93%",
      primary: "350 89% 65%",
      "primary-foreground": "345 42% 11%",
      secondary: "345 22% 22%",
      "secondary-foreground": "345 40% 88%",
      muted: "345 22% 22%",
      "muted-foreground": "345 20% 55%",
      accent: "345 22% 22%",
      "accent-foreground": "345 40% 88%",
      destructive: "15 80% 50%",
      "destructive-foreground": "0 0% 100%",
      border: "345 18% 25%",
      input: "345 18% 25%",
      ring: "350 89% 65%",
    },
  },
  {
    id: "acero",
    isDark: true,
    preview: { bg: "#1c1d21", primary: "#60a5fa", card: "#28292e", fg: "#d1d3d9" },
    vars: {
      background: "230 5% 12%",
      foreground: "225 10% 86%",
      card: "230 4% 17%",
      "card-foreground": "225 10% 86%",
      popover: "230 4% 17%",
      "popover-foreground": "225 10% 86%",
      primary: "217 91% 68%",
      "primary-foreground": "230 5% 12%",
      secondary: "230 4% 22%",
      "secondary-foreground": "225 8% 82%",
      muted: "230 4% 22%",
      "muted-foreground": "225 6% 48%",
      accent: "230 4% 22%",
      "accent-foreground": "225 8% 82%",
      destructive: "0 62% 45%",
      "destructive-foreground": "0 0% 100%",
      border: "230 4% 25%",
      input: "230 4% 25%",
      ring: "217 91% 68%",
    },
  },
  {
    id: "cerezo",
    isDark: false,
    preview: { bg: "#fbe8ec", primary: "#e11d48", card: "#fff1f4", fg: "#2c0a14" },
    vars: {
      background: "348 65% 95%",
      foreground: "345 50% 10%",
      card: "348 60% 97%",
      "card-foreground": "345 50% 10%",
      popover: "348 60% 97%",
      "popover-foreground": "345 50% 10%",
      primary: "347 77% 50%",
      "primary-foreground": "0 0% 100%",
      secondary: "348 45% 89%",
      "secondary-foreground": "345 40% 15%",
      muted: "348 45% 89%",
      "muted-foreground": "345 18% 45%",
      accent: "348 45% 89%",
      "accent-foreground": "345 40% 15%",
      destructive: "15 80% 50%",
      "destructive-foreground": "0 0% 100%",
      border: "348 35% 85%",
      input: "348 35% 85%",
      ring: "347 77% 50%",
    },
  },
  {
    id: "oceano",
    isDark: true,
    preview: { bg: "#091a1e", primary: "#2dd4bf", card: "#122a30", fg: "#d0f0ea" },
    vars: {
      background: "190 42% 7%",
      foreground: "170 40% 90%",
      card: "188 38% 13%",
      "card-foreground": "170 40% 90%",
      popover: "188 38% 13%",
      "popover-foreground": "170 40% 90%",
      primary: "174 72% 56%",
      "primary-foreground": "190 42% 7%",
      secondary: "188 28% 19%",
      "secondary-foreground": "170 30% 85%",
      muted: "188 28% 19%",
      "muted-foreground": "185 18% 45%",
      accent: "188 28% 19%",
      "accent-foreground": "170 30% 85%",
      destructive: "0 62% 45%",
      "destructive-foreground": "0 0% 100%",
      border: "188 22% 21%",
      input: "188 22% 21%",
      ring: "174 72% 56%",
    },
  },

  /* Mid-tone light skins: a muted, low-saturation ground rather than white
     or a pastel, each paired with one deeper accent for contrast. */
  {
    id: "salvia",
    isDark: false,
    preview: { bg: "#c4d8c6", primary: "#b54e2b", card: "#d7e8d9", fg: "#1a2e22" },
    vars: {
      background: "130 22% 82%",
      foreground: "150 28% 14%",
      card: "128 26% 90%",
      "card-foreground": "150 28% 14%",
      popover: "128 26% 90%",
      "popover-foreground": "150 28% 14%",
      primary: "14 62% 44%",
      "primary-foreground": "0 0% 100%",
      secondary: "130 20% 76%",
      "secondary-foreground": "150 26% 17%",
      muted: "130 20% 76%",
      "muted-foreground": "140 14% 36%",
      accent: "130 20% 76%",
      "accent-foreground": "150 26% 17%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "130 18% 71%",
      input: "130 18% 71%",
      ring: "14 62% 44%",
    },
  },
  {
    id: "glicina",
    isDark: false,
    preview: { bg: "#d5cbe8", primary: "#8a3fa3", card: "#e6ddf5", fg: "#221a30" },
    vars: {
      background: "268 28% 85%",
      foreground: "270 30% 15%",
      card: "266 34% 92%",
      "card-foreground": "270 30% 15%",
      popover: "266 34% 92%",
      "popover-foreground": "270 30% 15%",
      primary: "287 42% 45%",
      "primary-foreground": "0 0% 100%",
      secondary: "268 24% 79%",
      "secondary-foreground": "270 28% 19%",
      muted: "268 24% 79%",
      "muted-foreground": "268 16% 40%",
      accent: "268 24% 79%",
      "accent-foreground": "270 28% 19%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "268 22% 74%",
      input: "268 22% 74%",
      ring: "287 42% 45%",
    },
  },
  {
    id: "niebla",
    isDark: false,
    preview: { bg: "#ded1bd", primary: "#19798f", card: "#eee4d3", fg: "#1b2f38" },
    vars: {
      background: "38 24% 84%",
      foreground: "200 28% 15%",
      card: "40 30% 91%",
      "card-foreground": "200 28% 15%",
      popover: "40 30% 91%",
      "popover-foreground": "200 28% 15%",
      primary: "192 68% 31%",
      "primary-foreground": "0 0% 100%",
      secondary: "38 20% 78%",
      "secondary-foreground": "200 26% 17%",
      muted: "38 20% 78%",
      "muted-foreground": "38 12% 38%",
      accent: "38 20% 78%",
      "accent-foreground": "200 26% 17%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "38 18% 73%",
      input: "38 18% 73%",
      ring: "192 68% 31%",
    },
  },
  {
    id: "pizarra",
    isDark: false,
    preview: { bg: "#c7d2e0", primary: "#a73553", card: "#dde5ef", fg: "#1b2233" },
    vars: {
      background: "212 26% 84%",
      foreground: "220 30% 15%",
      card: "212 32% 91%",
      "card-foreground": "220 30% 15%",
      popover: "212 32% 91%",
      "popover-foreground": "220 30% 15%",
      primary: "344 52% 43%",
      "primary-foreground": "0 0% 100%",
      secondary: "212 22% 78%",
      "secondary-foreground": "220 28% 19%",
      muted: "212 22% 78%",
      "muted-foreground": "215 14% 38%",
      accent: "212 22% 78%",
      "accent-foreground": "220 28% 19%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "212 20% 73%",
      input: "212 20% 73%",
      ring: "344 52% 43%",
    },
  },
  {
    id: "porcelana",
    isDark: false,
    preview: { bg: "#cfe2e8", primary: "#a66a27", card: "#e3f0f4", fg: "#1a2c33" },
    vars: {
      background: "195 28% 85%",
      foreground: "200 32% 15%",
      card: "194 34% 92%",
      "card-foreground": "200 32% 15%",
      popover: "194 34% 92%",
      "popover-foreground": "200 32% 15%",
      primary: "30 62% 40%",
      "primary-foreground": "0 0% 100%",
      secondary: "195 24% 79%",
      "secondary-foreground": "200 28% 19%",
      muted: "195 24% 79%",
      "muted-foreground": "197 16% 38%",
      accent: "195 24% 79%",
      "accent-foreground": "200 28% 19%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "195 22% 74%",
      input: "195 22% 74%",
      ring: "30 62% 40%",
    },
  },
  {
    id: "oliva",
    isDark: false,
    preview: { bg: "#d6dec3", primary: "#864586", card: "#e8eed9", fg: "#262e14" },
    vars: {
      background: "78 24% 82%",
      foreground: "80 30% 14%",
      card: "76 28% 90%",
      "card-foreground": "80 30% 14%",
      popover: "76 28% 90%",
      "popover-foreground": "80 30% 14%",
      primary: "300 32% 40%",
      "primary-foreground": "0 0% 100%",
      secondary: "78 22% 76%",
      "secondary-foreground": "80 28% 17%",
      muted: "78 22% 76%",
      "muted-foreground": "78 14% 36%",
      accent: "78 22% 76%",
      "accent-foreground": "80 28% 17%",
      destructive: "0 72% 48%",
      "destructive-foreground": "0 0% 100%",
      border: "78 20% 71%",
      input: "78 20% 71%",
      ring: "300 32% 40%",
    },
  },
];

/* ── Layout mode ───────────────────────────────────────────────── */

export type LayoutMode = "classic" | "side-by-side" | "compact";

/* ── Panel side ─────────────────────────────────────────────────── */

export type PanelSide = "left" | "right";

/* ── Font families ─────────────────────────────────────────────── */

export type FontFamily = "inter" | "system" | "roboto" | "poppins" | "lato" | "opensans" | "mono" | "serif" | "garamond" | "source";

export const FONT_FAMILIES: { value: FontFamily; label: string; stack: string }[] = [
  { value: "inter",      label: "Inter",        stack: "'Inter', system-ui, -apple-system, sans-serif" },
  { value: "system",     label: "System",       stack: "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" },
  { value: "roboto",     label: "Roboto",       stack: "'Roboto', 'Helvetica Neue', Arial, sans-serif" },
  { value: "poppins",    label: "Poppins",      stack: "'Poppins', system-ui, sans-serif" },
  { value: "lato",       label: "Lato",         stack: "'Lato', 'Helvetica Neue', Arial, sans-serif" },
  { value: "opensans",   label: "Open Sans",    stack: "'Open Sans', system-ui, sans-serif" },
  { value: "mono",       label: "Monospace",    stack: "'SF Mono', 'Fira Code', 'JetBrains Mono', ui-monospace, monospace" },
  { value: "serif",      label: "Serif",        stack: "'Georgia', 'Times New Roman', ui-serif, serif" },
  { value: "garamond",   label: "Garamond",     stack: "'EB Garamond', 'Garamond', 'Times New Roman', serif" },
  { value: "source",     label: "Source Sans",  stack: "'Source Sans 3', 'Source Sans Pro', system-ui, sans-serif" },
];

/* ── Full prefs shape ───────────────────────────────────────────── */

export type UILanguage = "es" | "en" | "pt";

export interface UIPreferences {
  skin: string;
  panelSide: PanelSide;
  fontSize: number;
  fontFamily: FontFamily;
  uiLanguage: UILanguage;
  layout: LayoutMode;
}

const DEFAULTS: UIPreferences = isDesktopBuild()
  ? {
      // Versión instalada: tema "Estación", compacta y en dos columnas
      // (dictado | informe). Cada radiólogo puede cambiarlo en Apariencia.
      skin: "estacion",
      panelSide: "right",
      fontSize: 13,
      fontFamily: "inter",
      uiLanguage: "es",
      layout: "side-by-side",
    }
  : {
      skin: "clasico",
      panelSide: "right",
      fontSize: 14,
      fontFamily: "inter",
      uiLanguage: "es",
      layout: "classic",
    };

const STORAGE_KEY = "radiogenai_ui_prefs";

/* ── Apply to DOM ───────────────────────────────────────────────── */

function applyPreferences(prefs: UIPreferences) {
  const root = document.documentElement;
  const skin = SKINS.find((s) => s.id === prefs.skin) || SKINS[0];

  for (const [key, value] of Object.entries(skin.vars)) {
    root.style.setProperty(`--${key}`, value);
  }

  root.classList.toggle("dark", skin.isDark);
  root.dataset.skin = skin.id;
  localStorage.setItem("radiogenai_dark", skin.isDark ? "1" : "0");
  window.dispatchEvent(new CustomEvent("radiogenai:dark-changed", { detail: skin.isDark }));

  root.style.setProperty("--ui-font-size", `${prefs.fontSize}px`);
  root.style.fontSize = `${prefs.fontSize}px`;

  const font = FONT_FAMILIES.find((f) => f.value === prefs.fontFamily) || FONT_FAMILIES[0];
  root.style.setProperty("--font-body", font.stack);

  root.dataset.layout = prefs.layout;
}

/* ── Context ────────────────────────────────────────────────────── */

interface UIPrefsCtx {
  prefs: UIPreferences;
  update: (patch: Partial<UIPreferences>) => void;
  skin: Skin;
}

const Ctx = createContext<UIPrefsCtx>({
  prefs: DEFAULTS,
  update: () => {},
  skin: SKINS[0],
});

export function useUIPrefs() {
  return useContext(Ctx);
}

export function UIPrefsProvider({ children }: { children: ReactNode }) {
  const [prefs, setPrefs] = useState<UIPreferences>(DEFAULTS);
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<UIPreferences>;
        // Migrate old prefs that had colorPreset/density instead of skin
        if (!saved.skin && "colorPreset" in saved) {
          saved.skin = "clasico";
        }
        const merged = { ...DEFAULTS, ...saved };
        setPrefs(merged);
        applyPreferences(merged);
      } else if (isDesktopBuild()) {
        // Sin preferencias guardadas, la web se queda con el CSS de base;
        // la versión instalada tiene que aplicar su tema desde el primer
        // arranque.
        applyPreferences(DEFAULTS);
      }
    } catch { /* ignore */ }
    setHydrated(true);
  }, []);

  const update = useCallback((patch: Partial<UIPreferences>) => {
    setPrefs((prev) => {
      const next = { ...prev, ...patch };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      applyPreferences(next);
      return next;
    });
  }, []);

  const skin = SKINS.find((s) => s.id === prefs.skin) || SKINS[0];

  if (!hydrated) return null;

  return (
    <Ctx.Provider value={{ prefs, update, skin }}>
      {children}
    </Ctx.Provider>
  );
}
