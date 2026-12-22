import { NextResponse } from "next/server";
import Stripe from "stripe";
import { createServiceClient } from "@/lib/supabase/service";
import { requireAdmin } from "@/lib/auth-helpers";
import { toErrorResponse } from "@/lib/api-error";
import { freezeAllBilling, ourPrices } from "@/lib/billing-freeze";
import { BILLING_PAUSED } from "@/lib/billing-paused";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

/** Pauses collection on every Radiogen.AI subscription in Stripe. Safe to repeat. */
export async function POST() {
  try {
    await requireAdmin();
    if (!BILLING_PAUSED) return NextResponse.json({ error: "Billing is not paused" }, { status: 409 });
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) return NextResponse.json({ error: "Stripe not configured", code: "NO_STRIPE" }, { status: 503 });

    const service = createServiceClient();
    const customers = new Set<string>();
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await service
        .from("profiles")
        .select("id, stripe_customer_id")
        .not("stripe_customer_id", "is", null)
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw error;
      for (const p of data || []) customers.add(p.stripe_customer_id as string);
      if ((data || []).length < PAGE) break;
    }

    const result = await freezeAllBilling(new Stripe(key), { customers, prices: ourPrices() });
    console.log("[billing-freeze]", JSON.stringify(result));
    return NextResponse.json({ ok: result.errors.length === 0, live: key.includes("_live_"), ...result });
  } catch (error) {
    return toErrorResponse(error);
  }
}
