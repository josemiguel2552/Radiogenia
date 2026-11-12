/**
 * The gate between "bought the local version" and "found the installer".
 *
 * Kept apart from local-mode.ts because this pulls in node:crypto and
 * local-mode.ts is imported by the edge middleware, which cannot have it.
 *
 * The check happens on the server, inside the dashboard layout, which is
 * the one place every local session must pass through. It is deliberately
 * NOT in the middleware: that bundle has no filesystem, so it could not
 * read the licence file at all.
 */

import { readFileSync, writeFileSync } from "fs";
import path from "path";
import { connection } from "next/server";
import { checkLicense, type LicenseCheck } from "./license";
import { allModelsReady } from "./local-models";
import { isLocalMode, localLicensePath } from "./local-mode";

/**
 * The licence this installation is running under, or null if there is none.
 *
 * The environment overrides the file so a test or a packaged build can
 * supply one without touching the disk.
 */
export function readLocalLicense(): string | null {
  if (process.env.RADIOGENAI_LICENSE) return process.env.RADIOGENAI_LICENSE.trim();
  try {
    return readFileSync(localLicensePath(), "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * La licencia que trae el instalador repartido por enlace: dura un tiempo
 * desde el primer uso en el equipo. La escribe el lanzador junto al
 * servidor; si no existe, no hay licencia inicial.
 */
export function readInitialLicense(): string | null {
  const f = process.env.RADIOGENAI_LICENCIA_INICIAL;
  if (!f) return null;
  try {
    return readFileSync(f, "utf8").trim() || null;
  } catch {
    return null;
  }
}

/**
 * Primer y último uso en este equipo. El primero fija el comienzo de la
 * licencia inicial; el último impide alargarla atrasando el reloj: la
 * hora que cuenta nunca es anterior a la última vista.
 */
function usoLocal(now: number): { inicio: number; ahora: number } {
  const f = path.join(path.dirname(localLicensePath()), "uso.json");
  let u: { inicio?: number; ultimo?: number } = {};
  try { u = JSON.parse(readFileSync(f, "utf8")); } catch { /* primer uso */ }
  const inicio = typeof u.inicio === "number" ? Math.min(u.inicio, now) : now;
  const ahora = Math.max(now, typeof u.ultimo === "number" ? u.ultimo : 0);
  if (u.inicio !== inicio || (u.ultimo ?? 0) < ahora) {
    try { writeFileSync(f, JSON.stringify({ inicio, ultimo: ahora }), "utf8"); } catch { /* solo lectura: sigue */ }
  }
  return { inicio, ahora };
}

/**
 * La licencia que vale en este equipo: la activada a mano (código de
 * reactivación) si es válida; si no, la inicial del instalador. Si
 * ninguna vale, se informa del motivo de la activada, o de la inicial
 * cuando no hay activada.
 */
export function checkLocalLicense(now: number = Math.floor(Date.now() / 1000)): LicenseCheck {
  const { inicio, ahora } = usoLocal(now);
  const activada = readLocalLicense();
  const a = activada ? checkLicense(activada, undefined, ahora, inicio) : null;
  if (a?.valid) return a;
  const inicial = readInitialLicense();
  const b = inicial ? checkLicense(inicial, undefined, ahora, inicio) : null;
  if (b?.valid) return b;
  return a || b || checkLicense(null, undefined, ahora, inicio);
}

/** La clave del modelo ajustado que trae la licencia, si la trae. */
export function claveAjusteDeLicencia(): string | null {
  const check = checkLocalLicense();
  const ak = check.valid ? check.payload?.ak : undefined;
  return ak && /^[0-9a-f]{64}$/i.test(ak) ? ak.toLowerCase() : null;
}

/** Stores an activated licence. */
export function writeLocalLicense(token: string): void {
  writeFileSync(localLicensePath(), `${token.trim()}\n`, "utf8");
}

/**
 * Whether this process may serve the product.
 *
 * The hosted product is unaffected: there, `isLocalMode()` is false and
 * this always allows through, leaving Supabase auth and the subscription
 * wall as the only gates, exactly as before.
 */
export function localLicenseGate(): { allowed: boolean; check: LicenseCheck | null } {
  if (!isLocalMode()) return { allowed: true, check: null };
  const check = checkLocalLicense();
  return { allowed: check.valid, check };
}

/**
 * The gate as the dashboard layout must call it.
 *
 * `connection()` is what forces the check to happen per request. Without
 * it the licence is read during the production BUILD, which has no licence
 * file, and the redirect to the activation screen is baked into a static
 * /dashboard — so activating would never let the user in. Found by running
 * the packaged build, not by reading it.
 */
/**
 * Whether the models are in place, asked the way the layout needs it.
 *
 * Always true on the hosted product, which has no models to download: the
 * check must never be able to send a paying customer on radiogen.ai to a
 * setup screen meant for a desktop install.
 */
export function localModelsReady(): boolean {
  if (!isLocalMode()) return true;
  return allModelsReady();
}

export async function requireLocalLicense(): Promise<{ allowed: boolean; check: LicenseCheck | null }> {
  if (!isLocalMode()) return { allowed: true, check: null };
  await connection();
  return localLicenseGate();
}
