export const maxDuration = 15;

import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { toErrorResponse, dbErrorResponse } from "@/lib/api-error";

export async function DELETE() {
  try {
    const supabase = await createClient();
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    // Get profile to check for Stripe subscription
    const service = createServiceClient();
    const { data: profile } = await service
      .from("profiles")
      .select("stripe_subscription_id, stripe_customer_id")
      .eq("id", user.id)
      .single();

    // Cancel Stripe subscription if exists
    if (profile?.stripe_subscription_id) {
      const stripeKey = process.env.STRIPE_SECRET_KEY;
      if (stripeKey) {
        try {
          const Stripe = (await import("stripe")).default;
          const stripe = new Stripe(stripeKey);
          await stripe.subscriptions.cancel(profile.stripe_subscription_id);
        } catch (err) {
          // Already gone at the payment provider: nothing left to cancel. Any
          // other failure must stop here — deleting the account now would
          // leave a subscription charging someone who can no longer log in.
          const code = (err as { code?: string })?.code;
          if (code !== "resource_missing") {
            console.error("[account/delete] subscription not cancelled, account kept:", err instanceof Error ? err.message : err);
            return NextResponse.json({ error: "Could not cancel the subscription. The account was not deleted; please try again.", code: "CANCEL_FAILED" }, { status: 502 });
          }
        }
      }
    }

    // Delete user (cascades to profiles, org_members, etc.)
    const { error } = await service.auth.admin.deleteUser(user.id);
    if (error) return dbErrorResponse(error);

    return NextResponse.json({ ok: true });
  } catch (error) {
    return toErrorResponse(error);
  }
}
