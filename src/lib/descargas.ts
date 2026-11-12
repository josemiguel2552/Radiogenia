/** Enlaces de descarga de la versión local: validez y nombres de fichero. */

export const DIAS_ENLACE = 30;

export type Plataforma = "windows" | "mac-arm64" | "mac-x64";

export const FICHERO: Record<Plataforma, string> = {
  windows: "Radiogenia-windows.exe",
  "mac-arm64": "Radiogenia-mac-arm64.dmg",
  "mac-x64": "Radiogenia-mac-x64.dmg",
};

export interface EnlaceFila {
  primera_descarga: string | null;
  dias: number;
  revocado: boolean;
}

/** Hasta cuándo vale un enlace (null: aún no se ha usado, vale). */
export function caducidadEnlace(e: EnlaceFila): Date | null {
  if (!e.primera_descarga) return null;
  return new Date(new Date(e.primera_descarga).getTime() + (e.dias || DIAS_ENLACE) * 86400_000);
}

export function enlaceValido(e: EnlaceFila, ahora = new Date()): boolean {
  if (e.revocado) return false;
  const c = caducidadEnlace(e);
  return !c || ahora < c;
}
