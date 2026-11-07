import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";
import { issueLicense } from "@/lib/license";
import { isLocalMode } from "@/lib/local-mode";

/**
 * Hands the signed-in customer the licence for their local installation.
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

export async function GET() {
  // The private key must never be asked for by a local install, which by
  // definition does not have it.
  if (isLocalMode()) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  if (!process.env.LICENSE_PRIVATE_KEY) {
    return NextResponse.json({ error: "licensing_unavailable" }, { status: 503 });
  }

  const supabase = await createClient();
  const { data: { user } } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const service = createServiceClient();
  const { data: profile } = await service
    .from("profiles")
    .select("subscription_plan, org_id, stripe_subscription_id")
    .eq("id", user.id)
    .single();

  // Who may download the local version: anyone with a paid subscription, and
  // members of an institution, whose seats are billed centrally.
  const plan = (profile?.subscription_plan || "free") as string;
  const entitled = plan !== "free" || Boolean(profile?.org_id);
  if (!entitled) {
    return NextResponse.json({ error: "payment_required" }, { status: 402 });
  }

  const now = Math.floor(Date.now() / 1000);
  const token = issueLicense({
    email: user.email || "",
    plan,
    issued: now,
    expires: now + TERM_DAYS * 86400,
    ref: profile?.stripe_subscription_id || undefined,
  });

  return NextResponse.json({ token, plan, expiresInDays: TERM_DAYS });
}
