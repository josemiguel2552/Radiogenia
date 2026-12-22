import { NextRequest, NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { sendPaymentFailedEmail, sendPlanChangeEmail } from "@/lib/email";
import { PLANS, type SubscriptionPlan } from "@/lib/types";
import { activateSeatOrder } from "@/lib/activate-seat-order";
import Stripe from "stripe";
import { freezeSubscription, isOurs, ourPrices, stopInvoice } from "@/lib/billing-freeze";
import { BILLING_PAUSED } from "@/lib/billing-paused";

function getStripe(): Stripe | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  return new Stripe(key);
}

const PRICE_TO_PLAN: Record<string, SubscriptionPlan> = {};

function buildPriceMap() {
  if (Object.keys(PRICE_TO_PLAN).length > 0) return;
  const envMap: Record<string, string> = {
    STRIPE_PRICE_ID_RESIDENT: "resident",
    STRIPE_PRICE_ID_STARTER: "starter",
    STRIPE_PRICE_ID_PROFESSIONAL: "professional",
    STRIPE_PRICE_ID_UNLIMITED: "unlimited",
  };
  for (const [envKey, plan] of Object.entries(envMap)) {
    const priceId = process.env[envKey];
    if (priceId) PRICE_TO_PLAN[priceId] = plan as SubscriptionPlan;
  }
}

function planFromPriceId(priceId: string): SubscriptionPlan {
  buildPriceMap();
  return PRICE_TO_PLAN[priceId] || "free";
}

/**
 * Supabase reports failures in the result instead of throwing, so an update
 * that never happened looked like one that did. For the writes that decide
 * what someone has paid for, turn it into an exception: the handler then
 * answers 500 and Stripe delivers the event again.
 */
async function must(op: PromiseLike<{ error: { message: string } | null }>): Promise<void> {
  const { error } = await op;
  if (error) throw new Error(error.message);
}

/**
 * With billing paused, anything about to collect is stopped as Stripe
 * announces it. A renewal's invoice is a draft for about an hour before it
 * is charged, so hearing of it here is in time even for a subscription the
 * admin panel never got to pause. A failure throws, and Stripe tries again.
 */
async function keepPaused(stripe: Stripe, service: ReturnType<typeof createServiceClient>, event: Stripe.Event) {
  let subscriptionId: string | null = null;
  let invoice: Stripe.Invoice | null = null;
  if (event.type === "customer.subscription.created" || event.type === "customer.subscription.updated") {
    subscriptionId = event.data.object.id;
  } else if (event.type === "invoice.created" || event.type === "invoice.finalized" || event.type === "invoice.upcoming") {
    invoice = event.data.object as Stripe.Invoice;
    const ref = invoice.parent?.subscription_details?.subscription;
    subscriptionId = (typeof ref === "string" ? ref : ref?.id) ?? null;
  }
  if (!subscriptionId) return;

  // Read it now: the event may describe the state before our own pause.
  const sub = await stripe.subscriptions.retrieve(subscriptionId);
  if (sub.status === "canceled" || sub.status === "incomplete_expired") return;
  const customer = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const { data: known } = await service.from("profiles").select("id").eq("stripe_customer_id", customer).limit(1).maybeSingle();
  if (!isOurs(sub, { customers: new Set(known ? [customer] : []), prices: ourPrices() })) return;

  await freezeSubscription(stripe, sub);
  if (invoice?.id) {
    const current = await stripe.invoices.retrieve(invoice.id);
    if (current.status === "draft" || current.status === "open") await stopInvoice(stripe, current);
  }
}

export async function POST(req: NextRequest) {
  const stripe = getStripe();
  if (!stripe) {
    return NextResponse.json({ error: "Stripe not configured" }, { status: 503 });
  }

  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!webhookSecret) {
    return NextResponse.json({ error: "Webhook secret not configured" }, { status: 503 });
  }

  const body = await req.text();
  const sig = req.headers.get("stripe-signature");
  if (!sig) {
    return NextResponse.json({ error: "Missing signature" }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(body, sig, webhookSecret);
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Invalid signature";
    console.error(`[stripe-webhook] Signature verification failed: ${msg}`);
    return NextResponse.json({ error: msg }, { status: 400 });
  }

  const service = createServiceClient();

  const { error: dupeError } = await service
    .from("stripe_webhook_events")
    .insert({ event_id: event.id, event_type: event.type });
  if (dupeError?.code === "23505") {
    console.log(`[stripe-webhook] Duplicate event ${event.id}, skipping`);
    return NextResponse.json({ received: true });
  }

  try {
    if (BILLING_PAUSED) await keepPaused(stripe, service, event);
    switch (event.type) {
      case "checkout.session.completed": {
        const session = event.data.object as Stripe.Checkout.Session;
        const customerId = session.customer as string;
        const subscriptionId = session.subscription as string;

        // Institutional seat order: provision every radiologist seat and
        // email each of them a link to set their password.
        const seatOrderId = session.metadata?.seat_order_id;
        if (seatOrderId) {
          // Not caught: a hospital that has paid must not be left without its
          // seats. activateSeatOrder skips the ones already done, so a second
          // delivery only finishes what the first could not.
          await must(service
            .from("org_seat_orders")
            .update({
              status: "paid",
              stripe_subscription_id: subscriptionId || null,
            })
            .eq("id", seatOrderId));
          const res = await activateSeatOrder(seatOrderId);
          console.log(`[stripe-webhook] seat order ${seatOrderId}: activated ${res.activated} seats`, res.errors);
          break;
        }

        if (session.metadata?.supabase_user_id) {
          const update: Record<string, unknown> = {
            stripe_customer_id: customerId,
            stripe_subscription_id: subscriptionId,
          };

          if (subscriptionId) {
            try {
              const sub = await stripe.subscriptions.retrieve(subscriptionId);
              const priceId = sub.items.data[0]?.price?.id;
              const plan = priceId ? planFromPriceId(priceId) : "free";
              if (plan !== "free" && (sub.status === "active" || sub.status === "trialing")) {
                update.subscription_plan = plan;
                update.billing_period_start = new Date().toISOString();
                update.reports_used_this_month = 0;
                update.dictation_seconds_used = 0;
                // Reactivation ends any running data-retention countdown.
                try {
                  await service
                    .from("profiles")
                    .update({ subscription_ended_at: null })
                    .eq("id", session.metadata.supabase_user_id);
                } catch { /* column may predate migration */ }
              }
              // Trial bookkeeping (best-effort: columns may predate migration).
              if (sub.status === "trialing" && sub.trial_end) {
                try {
                  await service
                    .from("profiles")
                    .update({
                      trial_used_at: new Date().toISOString(),
                      trial_ends_at: new Date(sub.trial_end * 1000).toISOString(),
                      trial_reminder_sent_at: null,
                    })
                    .eq("id", session.metadata.supabase_user_id);
                } catch { /* ignore */ }
              }
              console.log(`[stripe-webhook] checkout.session.completed: user=${session.metadata.supabase_user_id}, plan=${plan}, status=${sub.status}`);
            } catch (err) {
              console.error("[stripe-webhook] checkout.session.completed: failed to retrieve subscription:", err instanceof Error ? err.message : err);
              throw err;
            }
          }

          update.pending_checkout_plan = null;

          await must(service
            .from("profiles")
            .update(update)
            .eq("id", session.metadata.supabase_user_id));
        }
        break;
      }

      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;

        const priceId = subscription.items.data[0]?.price?.id;
        const plan = priceId ? planFromPriceId(priceId) : "free";
        const isActive = subscription.status === "active" || subscription.status === "trialing";
        let previousPlan: string | null = null;

        if (event.type === "customer.subscription.updated") {
          const { data: existing } = await service
            .from("profiles")
            .select("pending_plan, subscription_plan, stripe_subscription_id")
            .eq("stripe_customer_id", customerId)
            .single();

          previousPlan = existing?.subscription_plan ?? null;

          if (existing?.stripe_subscription_id && existing.stripe_subscription_id !== subscription.id) {
            console.log(`[stripe-webhook] ${event.type}: stale event for subscription ${subscription.id}, current is ${existing.stripe_subscription_id}, skipping`);
            break;
          }

          if (existing?.pending_plan) {
            const deferredUpdate: Record<string, unknown> = {
              stripe_subscription_id: subscription.id,
            };
            if (isActive && subscription.items.data[0]?.current_period_start) {
              deferredUpdate.billing_period_start = new Date(subscription.items.data[0]?.current_period_start * 1000).toISOString();
            }
            await must(service
              .from("profiles")
              .update(deferredUpdate)
              .eq("stripe_customer_id", customerId));
            console.log(`[stripe-webhook] ${event.type}: customer=${customerId}, deferred downgrade in progress, skipping plan update`);
            break;
          }
        }

        const resolvedPlan = isActive ? plan : "free";
        const update: Record<string, unknown> = {
          stripe_subscription_id: subscription.id,
          subscription_plan: resolvedPlan,
        };

        if (isActive && subscription.items.data[0]?.current_period_start) {
          update.billing_period_start = new Date(subscription.items.data[0]?.current_period_start * 1000).toISOString();
        }

        await must(service
          .from("profiles")
          .update(update)
          .eq("stripe_customer_id", customerId));

        // Reactivation ends any running data-retention countdown, and a live
        // non-cancelling subscription wipes the cancellation timestamp
        // (best-effort: columns may predate migrations).
        if (isActive) {
          try {
            await service
              .from("profiles")
              .update({ subscription_ended_at: null })
              .eq("stripe_customer_id", customerId)
              .not("subscription_ended_at", "is", null);
          } catch { /* ignore */ }
          if (!subscription.cancel_at_period_end) {
            try {
              await service
                .from("profiles")
                .update({ subscription_cancelled_at: null })
                .eq("stripe_customer_id", customerId)
                .not("subscription_cancelled_at", "is", null);
            } catch { /* ignore */ }
          }
        }

        // Trial bookkeeping (best-effort: columns may predate migration).
        if (subscription.status === "trialing" && subscription.trial_end) {
          try {
            await service
              .from("profiles")
              .update({
                trial_used_at: new Date().toISOString(),
                trial_ends_at: new Date(subscription.trial_end * 1000).toISOString(),
              })
              .eq("stripe_customer_id", customerId)
              .is("trial_used_at", null);
          } catch { /* ignore */ }
        }

        if (event.type === "customer.subscription.updated" && previousPlan !== resolvedPlan) {
          const { data: profile } = await service
            .from("profiles")
            .select("email, name")
            .eq("stripe_customer_id", customerId)
            .single();
          if (profile?.email) {
            sendPlanChangeEmail(profile.email, profile.name, resolvedPlan).catch((err) => {
              console.error("[stripe-webhook] plan change email error:", err instanceof Error ? err.message : err);
            });
          }
        }

        console.log(`[stripe-webhook] ${event.type}: customer=${customerId}, plan=${resolvedPlan}, active=${isActive}`);
        break;
      }

      case "customer.subscription.deleted": {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = typeof subscription.customer === "string"
          ? subscription.customer
          : subscription.customer.id;

        // Only downgrade if the deleted subscription is the one we track —
        // deleting a stale/replaced subscription must not kill the active plan.
        const { data: delProfile } = await service
          .from("profiles")
          .select("stripe_subscription_id")
          .eq("stripe_customer_id", customerId)
          .single();
        if (delProfile?.stripe_subscription_id && delProfile.stripe_subscription_id !== subscription.id) {
          console.log(`[stripe-webhook] subscription.deleted: ${subscription.id} is not the tracked subscription (${delProfile.stripe_subscription_id}), skipping`);
          break;
        }

        await must(service
          .from("profiles")
          .update({
            subscription_plan: "free",
            stripe_subscription_id: null,
            pending_plan: null,
            pending_plan_effective_date: null,
          })
          .eq("stripe_customer_id", customerId));

        // Start the 90-day data-retention window (best-effort: the column
        // may predate the retention migration).
        try {
          await service
            .from("profiles")
            .update({ subscription_ended_at: new Date().toISOString() })
            .eq("stripe_customer_id", customerId);
        } catch { /* ignore */ }

        console.log(`[stripe-webhook] subscription.deleted: customer=${customerId} → free`);
        break;
      }

      case "invoice.paid": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = typeof invoice.customer === "string"
          ? invoice.customer
          : invoice.customer?.id;

        // Payment confirmation for the admin panel: stamp EVERY successful
        // subscription charge (first one after the trial included), not just
        // renewals. Best-effort: columns may predate the migration.
        if (customerId && (invoice.amount_paid ?? 0) > 0) {
          try {
            await service
              .from("profiles")
              .update({
                last_payment_at: new Date((invoice.status_transitions?.paid_at ?? Math.floor(Date.now() / 1000)) * 1000).toISOString(),
                last_payment_amount: (invoice.amount_paid ?? 0) / 100,
                last_payment_failed_at: null,
                last_invoice_url: null,
              })
              .eq("stripe_customer_id", customerId);
          } catch { /* columns may not exist yet */ }
        }

        if (customerId && invoice.billing_reason === "subscription_cycle") {
          const { data: cycleProfile } = await service
            .from("profiles")
            .select("pending_plan")
            .eq("stripe_customer_id", customerId)
            .single();

          const cycleUpdate: Record<string, unknown> = {
            reports_used_this_month: 0,
            dictation_seconds_used: 0,
            billing_period_start: new Date().toISOString(),
            pending_plan: null,
            pending_plan_effective_date: null,
          };

          if (cycleProfile?.pending_plan) {
            const pendingPlan = cycleProfile.pending_plan as SubscriptionPlan;
            if (PLANS[pendingPlan]) {
              cycleUpdate.subscription_plan = pendingPlan;
              console.log(`[stripe-webhook] invoice.paid: applying deferred plan change to ${pendingPlan}`);
            }
          }

          await must(service
            .from("profiles")
            .update(cycleUpdate)
            .eq("stripe_customer_id", customerId));

          console.log(`[stripe-webhook] invoice.paid (cycle): customer=${customerId}, usage reset`);
        }
        break;
      }

      case "invoice.payment_failed": {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = typeof invoice.customer === "string"
          ? invoice.customer
          : invoice.customer?.id;

        if (customerId) {
          const { data: profile } = await service
            .from("profiles")
            .select("email, name")
            .eq("stripe_customer_id", customerId)
            .single();
          if (profile?.email && !BILLING_PAUSED) {
            sendPaymentFailedEmail(profile.email, profile.name).catch((err) => {
              console.error("[stripe-webhook] payment failed email error:", err instanceof Error ? err.message : err);
            });
          }
          // Record the failure and the payment link so the owner can retry
          // the charge from the admin panel (best-effort: columns may be new).
          try {
            await service
              .from("profiles")
              .update({
                last_payment_failed_at: new Date().toISOString(),
                last_invoice_url: invoice.hosted_invoice_url || null,
              })
              .eq("stripe_customer_id", customerId);
          } catch { /* columns may predate migration */ }
        }

        console.warn(`[stripe-webhook] invoice.payment_failed: customer=${customerId}, invoice=${invoice.id}`);
        break;
      }

      default:
        console.log(`[stripe-webhook] Unhandled event: ${event.type}`);
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Handler error";
    console.error(`[stripe-webhook] Error processing ${event.type}: ${msg}`);
    // The event was recorded as seen before it was handled. Forget it, or the
    // retry Stripe sends after this 500 is taken for a duplicate and dropped.
    const { error: forgetError } = await service.from("stripe_webhook_events").delete().eq("event_id", event.id);
    if (forgetError) console.error(`[stripe-webhook] could not release ${event.id} for retry: ${forgetError.message}`);
    return NextResponse.json({ error: "Handler error" }, { status: 500 });
  }

  return NextResponse.json({ received: true });
}
