import { describe, it, expect, vi } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";
import type Stripe from "stripe";
import { freezeAllBilling, isFrozen } from "../billing-freeze";
import { BILLING_PAUSED } from "../billing-paused";

type Any = Record<string, unknown>;
async function* each(xs: Any[]) { yield* xs; }

function fakeStripe(subs: Any[], invoices: Any[] = [], sessions: Any[] = [], broken = "") {
  const update = vi.fn(async (id: string, p: Any) => {
    if (id === broken) throw new Error("stripe down");
    const s = subs.find((x) => x.id === id)!;
    s.pause_collection = { ...(p.pause_collection as Any), resumes_at: null };
    return s;
  });
  const invoiceUpdate = vi.fn(async (id: string, p: Any) => Object.assign(invoices.find((x) => x.id === id)!, p));
  const expire = vi.fn(async () => ({}));
  const stripe = {
    subscriptions: { list: () => each(subs), update },
    invoices: { list: ({ status }: Any) => each(invoices.filter((i) => i.status === status)), update: invoiceUpdate },
    checkout: { sessions: { list: () => each(sessions), expire } },
  } as unknown as Stripe;
  return { stripe, update, invoiceUpdate, expire };
}
const sub = (id: string, customer: string, extra: Any = {}) =>
  ({ id, customer, status: "active", metadata: {}, items: { data: [{ price: { id: "other" } }] }, pause_collection: null, ...extra });
const ours = () => ({ customers: new Set(["cusA"]), prices: new Set(["price_seat"]) });

describe("pausing what already exists in Stripe", () => {
  it("pauses every subscription of ours, voiding future invoices and with no end date", async () => {
    const subs = [
      sub("known", "cusA"),
      sub("trial", "cusX", { status: "trialing", metadata: { supabase_user_id: "u" } }),
      sub("hospital", "cusH", { items: { data: [{ price: { id: "price_seat" } }] } }),
    ];
    const { stripe, update } = fakeStripe(subs);
    const r = await freezeAllBilling(stripe, ours());
    expect(r).toMatchObject({ paused: 3, already: 0, errors: [], unrecognised: [] });
    for (const [, p] of update.mock.calls) expect(p.pause_collection).toEqual({ behavior: "void" });
    expect(await freezeAllBilling(stripe, ours())).toMatchObject({ paused: 0, already: 3 });
  });

  it("reports what is not ours and leaves it alone", async () => {
    const { stripe, update } = fakeStripe([sub("foreign", "cusZ")]);
    expect((await freezeAllBilling(stripe, ours())).unrecognised).toEqual(["foreign"]);
    expect(update).not.toHaveBeenCalled();
  });

  it("does not accept a pause that ends by itself", () => {
    expect(isFrozen({ pause_collection: { behavior: "void", resumes_at: 1 } })).toBe(false);
    expect(isFrozen({ pause_collection: { behavior: "void", resumes_at: null } })).toBe(true);
  });

  it("stops retrying issued invoices and closes open checkouts", async () => {
    const invoices = [
      { id: "in1", status: "open", customer: "cusA", auto_advance: true },
      { id: "in2", status: "draft", customer: "cusA", auto_advance: true },
      { id: "in3", status: "open", customer: "cusZ", auto_advance: true },
    ];
    const { stripe, expire } = fakeStripe([], invoices, [{ id: "cs1", metadata: { seat_order_id: "o" } }, { id: "cs2", metadata: {}, customer: "cusZ" }]);
    expect(await freezeAllBilling(stripe, ours())).toMatchObject({ invoicesStopped: 2, sessionsExpired: 1 });
    expect(invoices.map((i) => i.auto_advance)).toEqual([false, false, true]);
    expect(expire).toHaveBeenCalledTimes(1);
  });

  it("one failure is reported and does not stop the rest", async () => {
    const { stripe } = fakeStripe([sub("bad", "cusA"), sub("good", "cusA")], [], [], "bad");
    const r = await freezeAllBilling(stripe, ours());
    expect(r.paused).toBe(1);
    expect(r.errors).toEqual(["bad: stripe down"]);
  });
});

describe("nothing in the application can start a charge", () => {
  const root = join(__dirname, "../..");
  const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    return statSync(p).isDirectory() ? (f === "__tests__" ? [] : files(p)) : /\.tsx?$/.test(p) ? [p] : [];
  });

  it("is switched on", () => expect(BILLING_PAUSED).toBe(true));

  it("every call that can take money sits behind the switch", () => {
    const CHARGES = /checkout\.sessions\.create|billingPortal\.sessions\.create|invoices\.(pay|finalizeInvoice|sendInvoice|create\()|subscriptions\.(create|resume)|paymentIntents|charges\.create|paymentLinks|cancel_at_period_end: false|billing_cycle_anchor|trial_end: "now"/;
    const charging = files(root).filter((f) => CHARGES.test(readFileSync(f, "utf8")));
    expect(charging.length).toBeGreaterThanOrEqual(5);
    for (const f of charging) {
      const src = readFileSync(f, "utf8");
      const guard = src.search(/billingPausedResponse\(\)|if \(BILLING_PAUSED\) return/);
      expect(guard, `${f} can charge and is not guarded`).toBeGreaterThan(-1);
      expect(guard, `${f}: the guard comes after the charge`).toBeLessThan(src.search(CHARGES));
    }
  });
});
