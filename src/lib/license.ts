/**
 * Licences for the downloadable build.
 *
 * The local version is bought on radiogen.ai and then runs on a machine
 * that may never see the internet again. So the licence has to be checkable
 * WITHOUT asking anyone: it is a short signed token, verified against a
 * public key compiled into the app.
 *
 * Ed25519 and not a shared secret, because the verifier ships to customers.
 * A symmetric key inside a desktop binary is a key everyone has, and the
 * first person to find it can mint licences; with a signature the installed
 * app can check a licence but cannot create one. Only radiogen.ai holds the
 * private half.
 *
 * What this does NOT try to be is uncrackable. Anyone determined can patch
 * a binary they own, and spending weeks on obfuscation would buy nothing
 * against that. The job here is that an honest customer can work on a
 * plane, and that a licence cannot be forged or quietly shared with a
 * hospital's worth of colleagues.
 */

import { createPrivateKey, createPublicKey, generateKeyPairSync, sign, verify } from "crypto";

export interface LicensePayload {
  /** Who bought it. Shown in the app so a shared licence is at least visible. */
  email: string;
  plan: string;
  /** Unix seconds. */
  issued: number;
  /** Unix seconds. A subscription re-issues; a perpetual licence sets this far out. */
  expires: number;
  /** The Stripe subscription or payment this came from, for support. */
  ref?: string;
  /**
   * La clave (hex, 32 bytes) que descifra el modelo ajustado. El adaptador
   * se publica cifrado; solo una instalación con licencia emitida por el
   * administrador puede usarlo. Las licencias anteriores no la llevan: la
   * app funciona igual, con el modelo base.
   */
  ak?: string;
  /**
   * Licencia que corre desde el primer uso: dura estos días desde que se
   * abre la app por primera vez en el equipo, sin pasar nunca de `expires`.
   * La lleva el instalador que se reparte por enlace; los códigos de
   * reactivación no la llevan (caducan en una fecha fija).
   */
  dias?: number;
}

export interface LicenseCheck {
  valid: boolean;
  payload: LicensePayload | null;
  /** Why it was refused, for a message the user can act on. */
  reason: "ok" | "malformed" | "bad-signature" | "expired" | "no-key";
  /** Days until it stops working. Negative once it has. */
  daysLeft: number;
}

const b64url = (b: Buffer) => b.toString("base64url");

/* ── Issuing, on radiogen.ai only ────────────────────────────────────── */

/**
 * Signs a licence. Server-side only: it needs the private key, which lives
 * in LICENSE_PRIVATE_KEY and must never reach a build that ships.
 */
export function issueLicense(payload: LicensePayload, privateKeyPem?: string): string {
  const pem = privateKeyPem || process.env.LICENSE_PRIVATE_KEY;
  if (!pem) throw new Error("LICENSE_PRIVATE_KEY not set");
  const body = Buffer.from(JSON.stringify(payload), "utf8");
  const sig = sign(null, body, createPrivateKey(pem));
  return `${b64url(body)}.${b64url(sig)}`;
}

/* ── Checking, on the customer's machine ─────────────────────────────── */

/**
 * Verifies a licence offline.
 *
 * `now` is injectable so the expiry logic can be tested without waiting a
 * year, and so a future build could compare against a trusted timestamp
 * rather than the system clock, which the user controls.
 */
export function checkLicense(
  token: string | null | undefined,
  publicKeyPem?: string,
  now: number = Math.floor(Date.now() / 1000),
  /** Primer uso en este equipo (segundos), para las licencias con `dias`. */
  inicio?: number,
): LicenseCheck {
  const fail = (reason: LicenseCheck["reason"]): LicenseCheck =>
    ({ valid: false, payload: null, reason, daysLeft: 0 });

  const pem = publicKeyPem || process.env.NEXT_PUBLIC_LICENSE_PUBLIC_KEY || process.env.LICENSE_PUBLIC_KEY;
  if (!pem) return fail("no-key");
  if (!token || typeof token !== "string") return fail("malformed");

  const [bodyPart, sigPart] = token.trim().split(".");
  if (!bodyPart || !sigPart) return fail("malformed");

  let body: Buffer;
  let payload: LicensePayload;
  try {
    body = Buffer.from(bodyPart, "base64url");
    payload = JSON.parse(body.toString("utf8")) as LicensePayload;
  } catch {
    return fail("malformed");
  }
  if (!payload?.email || !payload?.expires) return fail("malformed");

  let ok = false;
  try {
    ok = verify(null, body, createPublicKey(pem), Buffer.from(sigPart, "base64url"));
  } catch {
    return fail("bad-signature");
  }
  // The signature is checked BEFORE the dates, so a forged token with a
  // generous expiry is rejected as a forgery rather than as a stale licence.
  if (!ok) return fail("bad-signature");

  let expires = payload.expires;
  if (typeof payload.dias === "number" && payload.dias > 0) {
    expires = Math.min(expires, (inicio ?? now) + payload.dias * 86400);
  }
  payload = { ...payload, expires };
  const daysLeft = Math.floor((expires - now) / 86400);
  if (expires <= now) {
    return { valid: false, payload, reason: "expired", daysLeft };
  }
  return { valid: true, payload, reason: "ok", daysLeft };
}

/** A one-line summary for the interface. */
export function licenseSummary(check: LicenseCheck): string {
  if (check.valid) return `${check.payload!.email} · ${check.payload!.plan} · ${check.daysLeft} d`;
  switch (check.reason) {
    case "expired": return "Licencia caducada";
    case "bad-signature": return "Licencia no válida";
    case "malformed": return "Licencia ilegible";
    default: return "Sin licencia";
  }
}

/** Generates a key pair. Run once, keep the private half off every build. */
export function generateLicenseKeys(): { publicKey: string; privateKey: string } {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  return {
    publicKey: publicKey.export({ type: "spki", format: "pem" }).toString(),
    privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}
