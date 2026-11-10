import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/service";
import { requireAdmin } from "@/lib/auth-helpers";
import { toErrorResponse } from "@/lib/api-error";
import { isBilling } from "@/lib/cancel-subscription";
import { sendIndividualSunsetEmail } from "@/lib/email";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/**
 * Fin de las suscripciones individuales.
 *
 * GET lista a quién afectaría, sin tocar nada. POST con { confirm: true }
 * lo ejecuta: en Stripe marca cada suscripción para que NO se renueve
 * (cancel_at_period_end) — nadie pierde lo que ya pagó, sigue con acceso
 * hasta el final de su periodo — y avisa por correo con la fecha.
 *
 * Solo cuentas individuales: con org_id es la de un centro, que paga por
 * puestos y no se toca. Es idempotente: una suscripción ya marcada se
 * salta, así que repetirlo tras un fallo parcial es seguro.
 */

interface Afectado { id: string; email: string; plan: string; subscriptionId: string }

async function afectados() {
  const supabase = createServiceClient();
  const { data, error } = await supabase
    .from("profiles")
    .select("id, email, subscription_plan, stripe_subscription_id, org_id")
    .is("org_id", null)
    .not("stripe_subscription_id", "is", null)
    .in("subscription_plan", ["starter", "professional", "unlimited"]);
  if (error) throw error;
  return (data || []).map((p) => ({
    id: p.id, email: p.email, plan: p.subscription_plan, subscriptionId: p.stripe_subscription_id,
  })) as Afectado[];
}

export async function GET() {
  try {
    await requireAdmin();
    const lista = await afectados();
    return NextResponse.json({ total: lista.length, cuentas: lista.map(({ email, plan }) => ({ email, plan })) });
  } catch (error) {
    return toErrorResponse(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    await requireAdmin();
    const { confirm } = await req.json().catch(() => ({}));
    if (confirm !== true) {
      return NextResponse.json({ error: "Falta la confirmación explícita" }, { status: 400 });
    }
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return NextResponse.json({ error: "Stripe no está configurado" }, { status: 503 });
    const stripe = new Stripe(key);

    const resultado = { marcadas: 0, yaMarcadas: 0, sinCobro: 0, fallos: [] as string[] };
    for (const a of await afectados()) {
      try {
        const sub = await stripe.subscriptions.retrieve(a.subscriptionId);
        if (!isBilling(sub)) { resultado.sinCobro++; continue; }
        if (sub.cancel_at_period_end) { resultado.yaMarcadas++; continue; }
        const actualizada = await stripe.subscriptions.update(sub.id, { cancel_at_period_end: true });
        resultado.marcadas++;
        const fin = (actualizada as unknown as { current_period_end?: number; items?: { data?: { current_period_end?: number }[] } });
        const finSeg = fin.current_period_end ?? fin.items?.data?.[0]?.current_period_end;
        const fecha = finSeg ? new Date(finSeg * 1000).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" }) : "el final de tu periodo actual";
        sendIndividualSunsetEmail(a.email, null, "es", fecha).catch(() => {});
      } catch (err) {
        resultado.fallos.push(`${a.email}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return NextResponse.json(resultado);
  } catch (error) {
    return toErrorResponse(error);
  }
}
