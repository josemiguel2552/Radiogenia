import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, rmSync, existsSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { isLocalMode, LOCAL_USER } from "@/lib/local-mode";
import { createLocalClient, _resetLocalStore } from "@/lib/supabase/local-store";
import { PLANS } from "@/lib/types";

/**
 * Local mode bypasses authentication, which makes it the most dangerous
 * switch in this codebase: with it on, every API route treats the caller as
 * a signed-in user. These tests exist for one reason — to make it
 * impossible for that switch to be on anywhere it should not be.
 */

const ROOT = join(__dirname, "../../..");
const read = (rel: string) => readFileSync(join(ROOT, rel), "utf8");
const STORE = join(tmpdir(), `rg-local-test-${process.pid}.json`);

beforeEach(() => {
  _resetLocalStore();
  if (existsSync(STORE)) rmSync(STORE);
  vi.stubEnv("RADIOGENAI_LOCAL_STORE", STORE);
  vi.stubEnv("ENCRYPTION_KEY", "0".repeat(64));
});
afterEach(() => {
  vi.unstubAllEnvs();
  if (existsSync(STORE)) rmSync(STORE);
});

describe("the switch is off unless deliberately turned on", () => {
  it("is off with no variable set", () => {
    vi.stubEnv("RADIOGENAI_LOCAL", "");
    expect(isLocalMode()).toBe(false);
  });

  it("is off for any value other than exactly 1", () => {
    // "true", "yes" and "0" must not enable it. A sloppy match here is how
    // a stray value in someone's shell turns authentication off.
    for (const v of ["true", "TRUE", "yes", "on", "0", "2", " 1"]) {
      vi.stubEnv("RADIOGENAI_LOCAL", v);
      expect(`${v}: ${isLocalMode()}`).toBe(`${v}: false`);
    }
  });

  it("is on only for exactly 1", () => {
    vi.stubEnv("RADIOGENAI_LOCAL", "1");
    expect(isLocalMode()).toBe(true);
  });
});

describe("it cannot be turned on in a deployment, by anyone", () => {
  it("is ignored on every managed host, even with the variable set", () => {
    // Not merely absent from Vercel: IGNORED there. A pasted .env, a copied
    // config or a mistyped dashboard variable must not be able to disable
    // authentication on the hosted product.
    for (const host of ["VERCEL", "VERCEL_ENV", "NETLIFY", "AWS_LAMBDA_FUNCTION_NAME", "K_SERVICE"]) {
      vi.stubEnv("RADIOGENAI_LOCAL", "1");
      vi.stubEnv(host, "1");
      expect(`${host}: ${isLocalMode()}`).toBe(`${host}: false`);
      vi.stubEnv(host, "");
    }
  });

  it("is never exposed to the browser", () => {
    // A NEXT_PUBLIC_ name would ship the switch to the client, where the
    // browser could claim to be local. It must stay server-side.
    const src = read("src/lib/local-mode.ts");
    expect(src).not.toContain("NEXT_PUBLIC_RADIOGENAI_LOCAL");
    expect(src).toContain("process.env.RADIOGENAI_LOCAL");
  });

  it("guards both Supabase clients and the middleware", () => {
    // Any one of the three left unguarded breaks the offline build: the
    // page would redirect to a login that cannot work without a network.
    for (const f of ["src/lib/supabase/server.ts", "src/lib/supabase/service.ts", "src/lib/supabase/middleware.ts"]) {
      expect(`${f}: ${read(f).includes("isLocalMode()")}`).toBe(`${f}: true`);
    }
  });
});

describe("the local store behaves enough like Supabase", () => {
  it("answers who the user is without a network", async () => {
    const c = createLocalClient();
    const { data } = await c.auth.getUser();
    expect(data.user.id).toBe(LOCAL_USER.id);
  });

  it("seeds a profile that clears the gates a single machine has no answer for", async () => {
    const c = createLocalClient();
    const { data } = await c.from("profiles").select().eq("id", LOCAL_USER.id).maybeSingle();
    expect(data?.approved).toBe(true);        // nobody to approve you
    expect(data?.email_verified).toBe(true);  // no mail server
    expect(data?.subscription_plan).not.toBe("free");
  });

  it("seeds a plan that actually exists", async () => {
    await createLocalClient().from("profiles").select().maybeSingle();  // force the seed
    // An invented plan name clears the paywall and then crashes the report
    // routes, which look the plan up in PLANS for the monthly quota. That
    // is exactly what "local" did before this test existed.
    const store = JSON.parse(readFileSync(STORE, "utf8"));
    const plan = store.profiles[0].subscription_plan as keyof typeof PLANS;
    expect(Object.keys(PLANS)).toContain(plan);
    expect(PLANS[plan].reports).toBeGreaterThan(0);
  });

  it("refresca el puerto del motor en cada arranque", async () => {
    // El lanzador pide un puerto libre al sistema cada vez que abre, así
    // que el que quedó guardado la primera vez apunta a donde ya no hay
    // nadie. El síntoma era "fetch failed" al generar con los dos
    // motores correctamente en pie: la causa estaba en el fichero, no
    // en los motores.
    vi.stubEnv("OLLAMA_URL", "http://127.0.0.1:11111");
    await createLocalClient().from("global_model_config").select().maybeSingle();

    _resetLocalStore();
    vi.stubEnv("OLLAMA_URL", "http://127.0.0.1:22222");
    const { data } = await createLocalClient()
      .from("global_model_config").select().maybeSingle();
    expect(data?.custom_base_url).toBe("http://127.0.0.1:22222");
  });

  it("points the AI at the machine it is running on", async () => {
    const c = createLocalClient();
    const { data } = await c.from("global_model_config").select().maybeSingle();
    expect(data?.provider).toBe("custom");
    expect(String(data?.custom_base_url)).toContain("localhost");
    expect(data?.api_key_encrypted).toBeTruthy();
  });

  it("round-trips a row through the file", async () => {
    const c = createLocalClient();
    await c.from("user_templates").insert({ user_id: LOCAL_USER.id, name: "TC abdomen" });
    _resetLocalStore();                       // force a re-read from disk
    const { data } = await createLocalClient()
      .from("user_templates").select().eq("user_id", LOCAL_USER.id);
    expect(data).toHaveLength(1);
    expect(data[0].name).toBe("TC abdomen");
  });

  it("updates in place on upsert rather than duplicating", async () => {
    const c = createLocalClient();
    await c.from("user_model_config").upsert({ user_id: LOCAL_USER.id, output_language: "es" }, { onConflict: "user_id" });
    await c.from("user_model_config").upsert({ user_id: LOCAL_USER.id, output_language: "en" }, { onConflict: "user_id" });
    const { data } = await c.from("user_model_config").select().eq("user_id", LOCAL_USER.id);
    expect(data).toHaveLength(1);
    expect(data[0].output_language).toBe("en");
  });

  it("reports a missing row the way PostgREST does", async () => {
    // `.single()` on nothing is an error, not a null. Routes branch on
    // `error` to decide whether to create a default row.
    const { data, error } = await createLocalClient()
      .from("user_templates").select().eq("id", "nope").single();
    expect(data).toBeNull();
    expect(error).not.toBeNull();
  });

  it("orders and limits", async () => {
    const c = createLocalClient();
    for (const n of [3, 1, 2]) await c.from("reports").insert({ user_id: LOCAL_USER.id, n });
    const { data } = await c.from("reports").select().order("n", { ascending: false }).limit(2);
    expect(data.map((r) => r.n)).toEqual([3, 2]);
  });
});
