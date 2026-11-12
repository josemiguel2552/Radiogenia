import { NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth-helpers";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { issueLicense } from "@/lib/license";
import { isLocalMode } from "@/lib/local-mode";

/**
 * Mints the licence for a local installation.
 *
 * Administrators only for now: the downloadable version is not on sale
 * and is not offered anywhere in the interface, so nobody else should be
 * able to obtain a licence for it either.
 *
 * This is the hosted half of the pair: it runs on radiogen.ai, holds the
 * private key, and is the only thing in the product that can mint a
 * licence. The downloadable build only ever verifies.
 *
 * The licence is re-issued on every request rather than stored. That is
 * deliberate: it means a cancelled subscription simply stops producing new
 * licences, and the one already on the customer's machine runs out on its
 * own. No revocation list, nothing for an offline machine to phone home
 * about.
 */

export const dynamic = "force-dynamic";

/** How long a licence runs before the customer has to come back for another. */
const TERM_DAYS = 45;

export async function GET(req: Request) {
  // The private key must never be asked for by a local install, which by
  // definition does not have it.
  if (isLocalMode()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!process.env.LICENSE_PRIVATE_KEY) {
    return NextResponse.json({ error: "licensing_unavailable" }, { status: 503 });
  }

  // Not on sale yet. While the downloadable version is being tried out,
  // only an administrator can mint a licence — the same 403 a stranger
  // gets is what a paying customer gets, because the product is not
  // offered to them anywhere in the interface either.
  //
  // When it does go on sale, this becomes the entitlement check that is
  // already written below: a paid plan, or membership of an institution
  // whose seats are billed centrally.
  let userId: string;
  try {
    ({ userId } = await requireAdmin());
  } catch (err) {
    const forbidden = err instanceof Error && err.message === "Forbidden";
    return NextResponse.json(
      { error: forbidden ? "not_available" : "Unauthorized" },
      { status: forbidden ? 403 : 401 },
    );
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const service = createServiceClient();
  const { data: profile } = await service
    .from("profiles")
    .select("subscription_plan, org_id, stripe_subscription_id")
    .eq("id", userId)
    .single();

  const plan = (profile?.subscription_plan || "free") as string;

  // tipo=instalador: la licencia que lleva el instalador repartido por
  // enlace (6 meses desde el primer uso; como mucho 1 año desde hoy).
  // tipo=reactivacion: código para reactivar una instalación, 1 año.
  const q = new URL(req.url).searchParams;
  const tipo = q.get("tipo");
  const etiqueta = (q.get("etiqueta") || "").trim().slice(0, 80);
  const terminoDias = tipo === "instalador" ? 365 : tipo === "reactivacion" ? 365 : TERM_DAYS;

  const now = Math.floor(Date.now() / 1000);
  const token = issueLicense({
    email: etiqueta || user.email || "",
    plan: tipo === "instalador" ? "instalador" : tipo === "reactivacion" ? "reactivacion" : plan,
    issued: now,
    expires: now + terminoDias * 86400,
    ...(tipo === "instalador" ? { dias: 180 } : {}),
    ref: profile?.stripe_subscription_id || undefined,
    ...(/^[0-9a-f]{64}$/i.test(process.env.RADIOGENIA_AJUSTE_CLAVE || "") ? { ak: process.env.RADIOGENIA_AJUSTE_CLAVE!.toLowerCase() } : {}),
  });

  return NextResponse.json({ token, plan: tipo || plan, expiresInDays: tipo === "instalador" ? 180 : terminoDias });
}
