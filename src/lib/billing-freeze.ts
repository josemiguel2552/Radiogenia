import type Stripe from "stripe";
import { NextResponse } from "next/server";
import { BILLING_PAUSED } from "./billing-paused";

/**
 * Stopping every charge.
 *
 * Refusing new payments is half of it: a subscription renews inside Stripe
 * without this application taking part, so each one has to be told to stop
 * collecting. `pause_collection` with "void" does that and nothing else —
 * the subscription stays active, so nobody loses access, and each invoice
 * is voided as it is created, so no debt builds up for the day it resumes.
 */

/** The answer of every route that would take money. */
export function billingPausedResponse(): NextResponse | null {
  if (!BILLING_PAUSED) return null;
  return NextResponse.json({ error: "Billing is paused", code: "BILLING_PAUSED" }, { status: 503 });
}

/** What tells our subscriptions apart from anything else in the account. */
export interface Ours {
  customers: Set<string>;
  prices: Set<string>;
}

export function ourPrices(): Set<string> {
  return new Set(
    Object.entries(process.env)
      .filter(([k, v]) => k.startsWith("STRIPE_PRICE_ID_") && v)
      .map(([, v]) => v as string),
  );
}

const idOf = (x: string | { id: string } | null | undefined) => (typeof x === "string" ? x : x?.id ?? "");
const hasOurMetadata = (m: Stripe.Metadata | null | undefined) => !!(m?.supabase_user_id || m?.seat_order_id);

export function isOurs(sub: Stripe.Subscription, ours: Ours): boolean {
  return ours.customers.has(idOf(sub.customer))
    || hasOurMetadata(sub.metadata)
    || sub.items.data.some((i) => ours.prices.has(i.price?.id));
}

/** Paused with no end date. One that resumes by itself is not paused enough. */
export function isFrozen(sub: Pick<Stripe.Subscription, "pause_collection">): boolean {
  return !!sub.pause_collection && !sub.pause_collection.resumes_at;
}

export async function freezeSubscription(stripe: Stripe, sub: Stripe.Subscription): Promise<"paused" | "already"> {
  if (isFrozen(sub)) return "already";
  const updated = await stripe.subscriptions.update(sub.id, {
    pause_collection: { behavior: "void" },
    // So that resuming one day touches only what was paused here.
    metadata: { radiogen_billing_paused: "1" },
  });
  if (!isFrozen(updated)) throw new Error(`Stripe did not pause ${sub.id}`);
  return "paused";
}

/** Stops automatic attempts on an invoice that already exists. The invoice itself is kept. */
export async function stopInvoice(stripe: Stripe, invoice: Stripe.Invoice): Promise<boolean> {
  if (!invoice.id || invoice.auto_advance === false) return false;
  await stripe.invoices.update(invoice.id, { auto_advance: false });
  return true;
}

export interface FreezeResult {
  paused: number;
  already: number;
  invoicesStopped: number;
  sessionsExpired: number;
  /** In the Stripe account but not recognisable as ours: reported, never touched. */
  unrecognised: string[];
  errors: string[];
}

/** Idempotent: a second run only finishes what the first could not. */
export async function freezeAllBilling(stripe: Stripe, ours: Ours): Promise<FreezeResult> {
  const r: FreezeResult = { paused: 0, already: 0, invoicesStopped: 0, sessionsExpired: 0, unrecognised: [], errors: [] };
  const fail = (id: string, e: unknown) => r.errors.push(`${id}: ${e instanceof Error ? e.message : String(e)}`);
  const customers = new Set(ours.customers);

  // Checkouts first: one completed while the rest is being paused would
  // open a subscription nobody is looking at any more.
  try {
    for await (const s of stripe.checkout.sessions.list({ status: "open", limit: 100 })) {
      if (!hasOurMetadata(s.metadata) && !customers.has(idOf(s.customer))) continue;
      try { await stripe.checkout.sessions.expire(s.id); r.sessionsExpired++; } catch (e) { fail(s.id, e); }
    }
  } catch (e) { fail("checkout", e); }

  // Without a status filter Stripe returns every subscription not cancelled.
  try {
    for await (const sub of stripe.subscriptions.list({ limit: 100 })) {
      if (!isOurs(sub, ours)) {
        if (!isFrozen(sub)) r.unrecognised.push(sub.id);
        continue;
      }
      customers.add(idOf(sub.customer));
      try { r[await freezeSubscription(stripe, sub)]++; } catch (e) { fail(sub.id, e); }
    }
  } catch (e) { fail("subscriptions", e); }

  // Pausing covers future invoices only. One already issued keeps being
  // retried against the card for weeks.
  for (const status of ["draft", "open"] as const) {
    try {
      for await (const inv of stripe.invoices.list({ status, limit: 100 })) {
        if (!customers.has(idOf(inv.customer))) continue;
        try { if (await stopInvoice(stripe, inv)) r.invoicesStopped++; } catch (e) { fail(inv.id ?? status, e); }
      }
    } catch (e) { fail(`invoices ${status}`, e); }
  }
  return r;
}
