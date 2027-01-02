/**
 * Las tablas de clasificación como funciones, en un solo sitio. Las usan las
 * calculadoras, la herramienta de clasificar y los tests: cuando cada una
 * tenía su copia, la de pulmón mezclaba la 8.ª edición con el título de la 9.ª.
 */
import { estadioPulmon } from "./tnm-pulmon";

/* ── ACR TI-RADS ─────────────────────────────────────────────────────── */

export function tiradsNivel(puntos: number): "TR1" | "TR2" | "TR3" | "TR4" | "TR5" {
  return puntos <= 1 ? "TR1" : puntos === 2 ? "TR2" : puntos === 3 ? "TR3" : puntos <= 6 ? "TR4" : "TR5";
}
/** Desde qué tamaño (mm) se punciona y desde cuál se sigue. */
export const TIRADS_MM: Record<string, { paaf: number; control: number } | null> = {
  TR1: null, TR2: null, TR3: { paaf: 25, control: 15 }, TR4: { paaf: 15, control: 10 }, TR5: { paaf: 10, control: 5 },
};

/* ── LI-RADS v2018 (TC/RM) ───────────────────────────────────────────── */

export type RasgoLirads = "washout" | "capsule" | "growth";
/** De 10 a 19 mm con un solo rasgo, el lavado o el crecimiento umbral dan LR-5; la cápsula sola, LR-4. */
export function lirads(aphe: boolean, mm: number, rasgos: RasgoLirads[]): "LR-3" | "LR-4" | "LR-5" {
  const n = new Set(rasgos).size;
  if (!aphe) return n >= 2 || (mm >= 20 && n === 1) ? "LR-4" : "LR-3";
  if (mm < 10) return n ? "LR-4" : "LR-3";
  if (mm < 20) return n === 0 ? "LR-3" : n === 1 && rasgos[0] === "capsule" ? "LR-4" : "LR-5";
  return n ? "LR-5" : "LR-4";
}

/* ── PI-RADS v2.1 ────────────────────────────────────────────────────── */

/** null si falta un dato que cambia la categoría (en la zona periférica con DWI 3, el realce dinámico). */
export function pirads(zona: "pz" | "tz", t2: number, dwi: number, dce: boolean | null): number | null {
  if (zona === "pz") return dwi !== 3 ? dwi : dce === null ? null : dce ? 4 : 3;
  if (t2 === 2) return dwi >= 4 ? 3 : 2;
  if (t2 === 3) return dwi >= 5 ? 4 : 3;
  return t2;
}

/* ── Bosniak 2019 (TC) ───────────────────────────────────────────────── */

export interface RasgosBosniak {
  septos: "none" | "few_thin" | "many_thin" | "thick_irreg";
  pared: "thin" | "min_thick" | "thick_irreg";
  realce: boolean; nodulo: boolean; calcio: boolean;
}
/** La calcificación, sea fina o gruesa, ya no sube de II. Un tabique fino que realza, tampoco. */
export function bosniak(r: RasgosBosniak): "I" | "II" | "IIF" | "III" | "IV" {
  if (r.nodulo) return "IV";
  if (r.realce && (r.septos === "thick_irreg" || r.pared === "thick_irreg")) return "III";
  if (r.septos === "thick_irreg" || r.pared !== "thin" || (r.septos === "many_thin" && r.realce)) return "IIF";
  return r.septos === "none" && !r.calcio ? "I" : "II";
}

/* ── O-RADS RM ───────────────────────────────────────────────────────── */

export type OradsRM =
  | { tipo: "physiological" } | { tipo: "classic_benign" } | { tipo: "peritoneal" }
  | { tipo: "cystic"; quiste: "simple" | "complex" | "multilocular" }
  | { tipo: "solid"; oscuro: boolean; curva?: "1" | "2" | "3" };
/** El tejido sólido oscuro en T2 y en difusión es un 2; el resto lo decide la curva. */
export function oradsRM(x: OradsRM): 1 | 2 | 3 | 4 | 5 | null {
  switch (x.tipo) {
    case "physiological": return 1;
    case "classic_benign": return 2;
    case "peritoneal": return 5;
    case "cystic": return x.quiste === "simple" ? 2 : 3;
    case "solid": return x.oscuro ? 2 : x.curva ? (({ 1: 3, 2: 4, 3: 5 }) as const)[x.curva] : null;
  }
}

/* ── Lung-RADS v2022 ─────────────────────────────────────────────────── */

export interface NoduloCribado {
  tipo: "solid" | "partsolid" | "groundglass";
  mm: number; solido?: number; nuevo?: boolean; crece?: boolean; sospechoso?: boolean;
}
export function lungRads(x: NoduloCribado): "2" | "3" | "4A" | "4B" | "4X" | null {
  const base = (): "2" | "3" | "4A" | "4B" | null => {
    if (x.tipo === "groundglass") return x.mm < 30 ? "2" : "3";
    if (x.tipo === "solid") {
      if (x.nuevo) return x.mm < 4 ? "2" : x.mm < 6 ? "3" : x.mm < 8 ? "4A" : "4B";
      if (x.crece) return x.mm < 8 ? "4A" : "4B";
      return x.mm < 6 ? "2" : x.mm < 8 ? "3" : x.mm < 15 ? "4A" : "4B";
    }
    if (x.mm < 6) return x.nuevo ? "3" : "2";
    if (x.solido === undefined || Number.isNaN(x.solido)) return null;
    if (x.nuevo || x.crece) return x.solido < 4 ? "4A" : "4B";
    return x.solido < 6 ? "3" : x.solido < 8 ? "4A" : "4B";
  };
  const c = base();
  return c && c !== "2" && x.sospechoso ? "4X" : c;
}

/* ── Estadios TNM ────────────────────────────────────────────────────── */

export type Tumor = "pulmon" | "mama" | "colon" | "estomago" | "rinon" | "vejiga" | "pancreas" | "higado" | "vesicula" | "cervix" | "endometrio" | "laringe" | "prostata";

/** Estómago: AJCC 8.ª, estadio CLÍNICO. El patológico agrupa de otra manera y no es el de la imagen. */
export function estadioGastricoClinico(t: string, n: string, m: string): string | null {
  if (/^M1/.test(m)) return "IVB";
  if (t === "Tis") return n === "N0" ? "0" : null;
  const T = +t[1], n0 = n === "N0";
  if (!/^T[1-4]/.test(t) || !/^N[0-3]/.test(n) || t === "T4") return null;
  if (t === "T4b") return "IVA";
  return T <= 2 ? (n0 ? "I" : "IIA") : n0 ? "IIB" : "III";
}

/** null cuando la combinación no está definida o falta un dato (subcategoría, PSA…): nunca se adivina. */
export function estadio(tumor: Tumor, t: string, n: string, m: string): string | null {
  if (tumor === "pulmon") return estadioPulmon(t, n, m);
  if (tumor === "estomago") return estadioGastricoClinico(t, n, m);
  const m1 = /^M1/.test(m);
  if (!m1 && m !== "M0") return null;
  if (m1) {
    switch (tumor) {
      case "mama": case "rinon": case "pancreas": return "IV";
      case "colon": return ({ M1a: "IVA", M1b: "IVB", M1c: "IVC" } as Record<string, string>)[m] ?? null;
      case "vejiga": return ({ M1a: "IVA", M1b: "IVB" } as Record<string, string>)[m] ?? null;
      case "laringe": return "IVC";
      default: return "IVB";
    }
  }
  const T = /^T[1-4]/.test(t) ? +t[1] : t === "Tis" ? 0 : NaN, N = /^N[0-3]/.test(n) ? +n[1] : NaN;
  if (Number.isNaN(N)) return null;
  // Estos no necesitan la T.
  if (tumor === "prostata") return N >= 1 ? "IVA" : null;
  if (Number.isNaN(T)) return null;
  if (T === 0) return N === 0 && tumor !== "higado" ? (tumor === "vejiga" ? "0is" : "0") : null;
  const sub = t[2];
  switch (tumor) {
    case "mama":
      if (N === 3) return "IIIC";
      if (T === 4) return "IIIB";
      if (N === 2) return "IIIA";
      if (n === "N1mi") return ["IB", "IIB", "IIIA"][T - 1];
      return N === 1 ? ["IIA", "IIB", "IIIA"][T - 1] : ["IA", "IIA", "IIB"][T - 1];
    case "colon": {
      if (T === 4 && !sub) return null;
      const b = t === "T4b";
      if (N === 0) return T <= 2 ? "I" : T === 3 ? "IIA" : b ? "IIC" : "IIB";
      if (b) return "IIIC";
      if (N === 1) return T <= 2 ? "IIIA" : "IIIB";
      if (n === "N2a") return T === 1 ? "IIIA" : T <= 3 ? "IIIB" : "IIIC";
      if (n === "N2b") return T <= 2 ? "IIIB" : "IIIC";
      return null;
    }
    case "rinon": return T === 4 ? "IV" : N ? "III" : ["I", "II", "III"][T - 1];
    case "vejiga":
      if (T === 4 && !sub) return null;
      if (t === "T4b") return "IVA";
      return N >= 2 ? "IIIB" : N === 1 || T >= 3 ? "IIIA" : T === 2 ? "II" : "I";
    case "pancreas": return T === 4 || N >= 2 ? "III" : N === 1 ? "IIB" : ["IA", "IB", "IIA"][T - 1];
    case "higado": return N ? "IVA" : t === "T1a" ? "IA" : t === "T1b" ? "IB" : T === 1 ? null : ["II", "IIIA", "IIIB"][T - 2];
    case "vesicula":
      if (N >= 2) return "IVB";
      if (T === 4) return "IVA";
      if (N === 1) return "IIIB";
      return T === 1 ? "I" : t === "T2a" ? "IIA" : t === "T2b" ? "IIB" : T === 3 ? "IIIA" : null;
    case "laringe":
      if (t === "T4b" || N === 3) return "IVB";
      if (T === 4) return sub ? "IVA" : null;
      if (N === 2) return "IVA";
      return T === 3 || N === 1 ? "III" : ["I", "II"][T - 1];
    case "endometrio":
      if (T === 4) return "IVA";
      if (N) return N === 2 ? "IIIC2" : "IIIC1";
      return ({ T1a: "IA", T1b: "IB", T2: "II", T3a: "IIIA", T3b: "IIIB" } as Record<string, string>)[t] ?? null;
    // En cérvix los ganglios se anotan de varias formas: solo lo que no admite duda.
    case "cervix":
      if (T === 4) return "IVA";
      if (N) return null;
      return ({ T1a1: "IA1", T1a2: "IA2", T1b1: "IB1", T1b2: "IB2", T1b3: "IB3", T2a1: "IIA1", T2a2: "IIA2", T2b: "IIB", T3a: "IIIA", T3b: "IIIB" } as Record<string, string>)[t] ?? null;
  }
  return null;
}
