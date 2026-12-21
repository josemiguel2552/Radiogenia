import { describe, it, expect, beforeEach, vi } from "vitest";
import { NextRequest } from "next/server";
import { readCredential, microphoneErrorKey } from "../dictation-session";
import { sameOriginRedirect } from "../safe-redirect";
import { escapeHtml } from "../escape-html";
import { canSectionChiefManage } from "../org-access";

/** A tiny in-memory stand-in for the database client: enough to filter and write. */
type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let failNextUpdateOf: string | null = null;

function from(table: string) {
  const filters: [string, unknown][] = [];
  let op: "select" | "update" | "delete" | "insert" = "select";
  let payload: Row = {};
  const rows = () => (db[table] ||= []);
  const match = (r: Row) => filters.every(([k, v]) => r[k] === v);
  const run = () => {
    if (op === "insert") {
      if (table === "stripe_webhook_events" && rows().some((r) => r.event_id === payload.event_id)) {
        return { data: null, error: { code: "23505", message: "duplicate key" } };
      }
      rows().push({ ...payload });
      return { data: payload, error: null };
    }
    const hit = rows().filter(match);
    if (op === "update") {
      if (failNextUpdateOf === table) { failNextUpdateOf = null; return { data: null, error: { message: "database is down" } }; }
      hit.forEach((r) => Object.assign(r, payload));
    }
    if (op === "delete") db[table] = rows().filter((r) => !match(r));
    return { data: hit, error: null };
  };
  const one = () => { const r = run(); return { ...r, data: Array.isArray(r.data) ? r.data[0] ?? null : r.data }; };
  const q = {
    select: () => q, order: () => q, limit: () => q, not: () => q, is: () => q,
    eq: (k: string, v: unknown) => { filters.push([k, v]); return q; },
    update: (p: Row) => { op = "update"; payload = p; return q; },
    insert: (p: Row) => { op = "insert"; payload = p; return q; },
    delete: () => { op = "delete"; return q; },
    single: async () => one(), maybeSingle: async () => one(),
    then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(run()).then(ok, ko),
  };
  return q;
}

let currentUser: { id: string } | null = null;
const deleteUser = vi.fn(async () => ({ error: null }));
const cancelSubscription = vi.fn();
let stripeEvent: unknown;

vi.mock("@/lib/supabase/service", () => ({ createServiceClient: () => ({ from, auth: { admin: { deleteUser } } }) }));
vi.mock("@/lib/supabase/server", () => ({ createClient: async () => ({ from, auth: { getUser: async () => ({ data: { user: currentUser } }) } }) }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/lib/email", () => ({ sendPaymentFailedEmail: async () => {}, sendPlanChangeEmail: async () => {}, sendHospitalSeatWelcome: async () => {} }));
vi.mock("stripe", () => ({
  default: class { subscriptions = { cancel: cancelSubscription }; webhooks = { constructEvent: () => stripeEvent }; },
}));

const json = (url: string, method: string, body?: unknown) =>
  new NextRequest(`https://radiogen.ai${url}`, { method, ...(body ? { body: JSON.stringify(body) } : {}) });

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  failNextUpdateOf = null;
  db.org_sections = [{ id: "secA", org_id: "A", name: "Tórax" }, { id: "secA2", org_id: "A", name: "Neuro" }, { id: "secB", org_id: "B", name: "Abdomen" }];
  db.org_templates = [{ id: "tplA", org_id: "A", section_id: "secA", name: "a" }, { id: "tplB", org_id: "B", section_id: "secB", name: "b" }];
  db.org_members = [
    { id: "m1", user_id: "chiefA", org_id: "A", section_id: null, is_org_chief: true, section_role: "radiologist", is_active: true },
    { id: "m2", user_id: "secChief", org_id: "A", section_id: "secA", is_org_chief: false, section_role: "section_chief", is_active: true },
    { id: "m3", user_id: "rad1", org_id: "A", section_id: "secA", is_org_chief: false, section_role: "radiologist", is_active: true },
    { id: "m4", user_id: "rad2", org_id: "A", section_id: "secA2", is_org_chief: false, section_role: "radiologist", is_active: true },
  ];
});

describe("a hospital's content belongs to that hospital", () => {
  it("another hospital's chief cannot rename or delete its sections", async () => {
    currentUser = { id: "chiefA" };
    const { PUT, DELETE } = await import("@/app/api/org/sections/route");
    await PUT(json("/api/org/sections", "PUT", { id: "secB", name: "pwned" }));
    await DELETE(json("/api/org/sections?id=secB", "DELETE"));
    expect(db.org_sections.find((s) => s.id === "secB")).toMatchObject({ name: "Abdomen" });
    await PUT(json("/api/org/sections", "PUT", { id: "secA", name: "Tórax y mama" }));
    expect(db.org_sections.find((s) => s.id === "secA")).toMatchObject({ name: "Tórax y mama" });
  });

  it("nor edit or delete its templates, while its own still work", async () => {
    currentUser = { id: "chiefA" };
    const { PUT, DELETE } = await import("@/app/api/org/templates/route");
    expect((await PUT(json("/api/org/templates", "PUT", { id: "tplB", name: "pwned" }))).status).toBe(403);
    expect((await DELETE(json("/api/org/templates?id=tplB", "DELETE"))).status).toBe(403);
    expect(db.org_templates.find((t) => t.id === "tplB")).toMatchObject({ name: "b" });
    expect((await PUT(json("/api/org/templates", "PUT", { id: "tplA", name: "nuevo" }))).status).toBe(200);
    expect(db.org_templates.find((t) => t.id === "tplA")).toMatchObject({ name: "nuevo" });
  });

  it("a section chief cannot touch the head of department or other sections", async () => {
    currentUser = { id: "secChief" };
    const { PUT } = await import("@/app/api/org/members/route");
    for (const id of ["m1", "m4"]) {
      expect((await PUT(json("/api/org/members", "PUT", { id, is_active: false }))).status).toBe(403);
      expect(db.org_members.find((m) => m.id === id)).toMatchObject({ is_active: true });
    }
    expect((await PUT(json("/api/org/members", "PUT", { id: "m3", is_active: false }))).status).toBe(200);
    expect(canSectionChiefManage({ section_id: "secA", section_role: "section_chief", is_org_chief: false }, "secA")).toBe(false);
    expect(canSectionChiefManage({ section_id: null, section_role: "radiologist", is_org_chief: false }, null)).toBe(false);
  });
});

it("metrics never overwrite another user's row", async () => {
  currentUser = { id: "rad1" };
  db.report_metrics = [{ id: "x", report_id: "r1", user_id: "someone-else", edit_distance: 7 }];
  const { POST } = await import("@/app/api/metrics/route");
  await POST(json("/api/metrics", "POST", { report_id: "r1", edit_distance: 999 }));
  expect(db.report_metrics.find((r) => r.id === "x")).toMatchObject({ user_id: "someone-else", edit_distance: 7 });
});

describe("dictation credentials", () => {
  const quotaProfile = { id: "rad1", role: "admin", approved: true };
  it("never hands the browser the account key", async () => {
    process.env.DEEPGRAM_API_KEY = "MASTER";
    currentUser = { id: "rad1" };
    db.profiles = [quotaProfile];
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 403 })));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { POST } = await import("@/app/api/transcribe/token/route");
    const res = await POST(json("/api/transcribe/token", "POST"));
    expect(res.status).toBe(503);
    expect(await res.text()).not.toContain("MASTER");
  });
  it("falls back to a short-lived grant when keys cannot be created", async () => {
    process.env.DEEPGRAM_API_KEY = "MASTER";
    currentUser = { id: "rad1" };
    db.profiles = [quotaProfile];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => String(url).endsWith("/auth/grant")
      ? Response.json({ access_token: "short", expires_in: 120 }) : new Response("{}", { status: 403 })));
    const { POST } = await import("@/app/api/transcribe/token/route");
    expect(await (await POST(json("/api/transcribe/token", "POST"))).json()).toMatchObject({ key: "short", scheme: "bearer", expiresInSeconds: 120 });
  });
  it("the browser stops using one before the server lets it lapse", () => {
    const c = readCredential({ key: "k", expiresInSeconds: 120 }, 0)!;
    expect(c.usableUntil).toBe(100_000);
    expect(c.scheme).toBe("token");
    expect(readCredential({})).toBeNull();
  });
  it("pairing tokens are not signed with anything public", async () => {
    const saved = process.env.SUPABASE_SERVICE_KEY;
    delete process.env.SUPABASE_SERVICE_KEY; delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "public";
    const { createRemoteDictationToken } = await import("../remote-dictation");
    expect(() => createRemoteDictationToken("u")).toThrow();
    if (saved) process.env.SUPABASE_SERVICE_KEY = saved;
  });
  it("says what is wrong with the microphone", () => {
    expect(microphoneErrorKey({ name: "NotAllowedError" })).toBe("dictation.mic_denied");
    expect(microphoneErrorKey(new Error("?"))).toBe("dictation.mic_failed");
  });
});

describe("payments", () => {
  beforeEach(() => { process.env.STRIPE_SECRET_KEY = "sk"; process.env.STRIPE_WEBHOOK_SECRET = "wh"; });
  const deliver = async () => {
    const { POST } = await import("@/app/api/webhooks/stripe/route");
    return POST(new NextRequest("https://radiogen.ai/api/webhooks/stripe", { method: "POST", body: "{}", headers: { "stripe-signature": "s" } }));
  };
  it("an event that failed is handled when it is delivered again", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {}); vi.spyOn(console, "log").mockImplementation(() => {});
    db.profiles = [{ id: "u", stripe_customer_id: "cus", stripe_subscription_id: "sub", subscription_plan: "starter" }];
    stripeEvent = { id: "evt1", type: "customer.subscription.deleted", data: { object: { id: "sub", customer: "cus" } } };
    failNextUpdateOf = "profiles";
    expect((await deliver()).status).toBe(500);
    expect(db.profiles[0].subscription_plan).toBe("starter");
    expect((await deliver()).status).toBe(200);
    expect(db.profiles[0].subscription_plan).toBe("free");
  });
  it("an account is kept while its subscription could not be cancelled", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    currentUser = { id: "u" };
    db.profiles = [{ id: "u", stripe_subscription_id: "sub" }];
    const { DELETE } = await import("@/app/api/account/delete/route");
    cancelSubscription.mockRejectedValueOnce(Object.assign(new Error("down"), { code: "api_error" }));
    expect((await DELETE()).status).toBe(502);
    expect(deleteUser).not.toHaveBeenCalled();
    cancelSubscription.mockRejectedValueOnce(Object.assign(new Error("gone"), { code: "resource_missing" }));
    expect((await DELETE()).status).toBe(200);
    expect(deleteUser).toHaveBeenCalledOnce();
  });
});

describe("requests without a session", () => {
  const go = async (path: string) => (await import("../supabase/middleware")).updateSession(new NextRequest(`https://radiogen.ai${path}`));
  it("get a 401 from the API and the login screen from a page", async () => {
    expect((await go("/api/reports")).status).toBe(401);
    const page = await go("/dashboard");
    expect(page.status).toBe(307);
    expect(page.headers.get("location")).toContain("/auth/login");
  });
  it("can read what search engines and browsers ask for", async () => {
    for (const p of ["/robots.txt", "/sitemap.xml", "/icon", "/apple-icon", "/"]) expect((await go(p)).status, p).toBe(200);
  });
});

it("recovery links only ever return to this site", () => {
  const o = "https://radiogen.ai";
  expect(sameOriginRedirect("/auth/callback?type=recovery", o)).toBe(`${o}/auth/callback?type=recovery`);
  for (const bad of ["https://radiogen.ai.evil.com/x", "//evil.com", "https://radiogen.ai@evil.com", "", null]) expect(sameOriginRedirect(bad, o)).toBeNull();
});

it("text typed in a form cannot become markup in an e-mail", () => {
  expect(escapeHtml(`<a href="x">O'Neil & co</a>`)).toBe("&lt;a href=&quot;x&quot;&gt;O&#39;Neil &amp; co&lt;/a&gt;");
});
