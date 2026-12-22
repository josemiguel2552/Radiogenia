import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextRequest } from "next/server";

/** The routes themselves, with Stripe and the database replaced. */
const calls: string[] = [];
let sub: Record<string, unknown>;
let event: unknown;
const org = { id: "o", name: "H", is_active: true, billing_mode: "paid" };

vi.mock("stripe", () => {
  const rec = (name: string, out: () => unknown = () => ({})) => vi.fn(async (...a: unknown[]) => { calls.push(`${name}:${JSON.stringify(a)}`); return out(); });
  return { default: class {
    subscriptions = {
      retrieve: async () => sub,
      update: vi.fn(async (_id: string, p: Record<string, unknown>) => { calls.push(`sub.update:${JSON.stringify(p)}`); Object.assign(sub, p); return sub; }),
      list: async () => ({ data: [sub] }),
    };
    invoices = { retrieve: async () => ({ id: "in", status: "draft", auto_advance: true }), update: rec("inv.update"), pay: rec("pay"), list: async () => ({ data: [{ id: "in" }] }) };
    checkout = { sessions: { create: rec("checkout") } };
    billingPortal = { sessions: { create: rec("portal") } };
    customers = { create: rec("customer") };
    webhooks = { constructEvent: () => event };
  } };
});
const profile = { id: "u", stripe_customer_id: "cus", stripe_subscription_id: "sub", subscription_plan: "starter", role: "admin", email: "a@b.c" };
function from(table: string) {
  const row = table === "organizations" ? org : profile;
  const q: Record<string, unknown> = {};
  for (const m of ["select", "eq", "neq", "not", "is", "in", "order", "limit", "delete", "upsert"]) q[m] = () => q;
  for (const m of ["insert", "update"]) q[m] = () => { calls.push(`${m} ${table}`); return q; };
  q.single = q.maybeSingle = async () => ({ data: row, error: null });
  q.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: [row], error: null }).then(ok);
  return q;
}
vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ from }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, auth: { getUser: async () => ({ data: { user: { id: "u" } } }) } }) }));
const mail = vi.fn(async () => {});
vi.mock("@/lib/email", () => new Proxy({}, { get: (_t, k) => (k === "then" ? undefined : mail), has: () => true }));

const req = (body: unknown, method = "POST") => new NextRequest("https://radiogen.ai/x", { method, body: JSON.stringify(body), headers: { "stripe-signature": "s" } });
const money = () => calls.filter((c) => /^(pay|checkout|portal)/.test(c));

beforeEach(() => {
  calls.length = 0; mail.mockClear();
  process.env.STRIPE_SECRET_KEY = "sk_live_x"; process.env.STRIPE_WEBHOOK_SECRET = "wh";
  sub = { id: "sub", status: "active", customer: "cus", metadata: {}, items: { data: [{ id: "si", price: { id: "p" } }] }, pause_collection: null };
  vi.spyOn(console, "log").mockImplementation(() => {});
});

describe("with billing paused", () => {
  it("checkout, portal, retry, upgrade and reactivation are refused", async () => {
    const r = [
      await (await import("@/app/api/checkout/route")).POST(req({ plan: "starter" })),
      await (await import("@/app/api/billing/portal/route")).POST(),
      await (await import("@/app/api/admin/retry-payment/route")).POST(req({ userId: "u" })),
      await (await import("@/app/api/subscription/route")).PUT(req({ plan: "professional" }, "PUT")),
      await (await import("@/app/api/subscription/route")).PUT(req({ cancelPending: true }, "PUT")),
    ];
    expect(r.map((x) => x.status)).toEqual([503, 503, 503, 503, 503]);
    expect(money()).toEqual([]);
    expect(calls.filter((c) => c.startsWith("sub.update"))).toEqual([]);
  });

  it("a hospital gets neither a card form nor the bank details, and no order is left behind", async () => {
    const { POST } = await import("@/app/api/hospital-onboarding/submit/route");
    for (const paymentMethod of ["card", "transfer"]) {
      const res = await POST(req({ token: "t", seats: 2, emails: ["a@b.c", "d@e.f"], paymentMethod, contactName: "N", contactEmail: "n@h.es", acceptedTerms: true }));
      expect(res.status).toBe(503);
    }
    expect(money()).toEqual([]);
    expect(calls.some((c) => c === "insert org_seat_orders")).toBe(false);
    expect(mail).not.toHaveBeenCalled();
  });

  it("cancelling still works", async () => {
    const { PUT } = await import("@/app/api/subscription/route");
    expect((await PUT(req({ plan: "free" }, "PUT"))).status).toBe(200);
    expect(calls.some((c) => c.includes('"cancel_at_period_end":true'))).toBe(true);
  });

  it("a renewal about to be charged is stopped when Stripe announces it", async () => {
    event = { id: "e", type: "invoice.created", data: { object: { id: "in", customer: "cus", parent: { subscription_details: { subscription: "sub" } } } } };
    const { POST } = await import("@/app/api/webhooks/stripe/route");
    expect((await POST(req({}))).status).toBe(200);
    expect(calls.some((c) => c.includes('"pause_collection":{"behavior":"void"}'))).toBe(true);
    expect(calls.some((c) => c.startsWith("inv.update") && c.includes('"auto_advance":false'))).toBe(true);
  });

  it("our own pause coming back as an event does nothing more", async () => {
    sub.pause_collection = { behavior: "void", resumes_at: null };
    event = { id: "e2", type: "customer.subscription.updated", data: { object: { ...sub } } };
    const { POST } = await import("@/app/api/webhooks/stripe/route");
    expect((await POST(req({}))).status).toBe(200);
    expect(calls.filter((c) => c.startsWith("sub.update"))).toEqual([]);
  });
});
