import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync, existsSync, rmSync, writeFileSync } from "fs";
import { join } from "path";
import { tmpdir } from "os";
import { generateLicenseKeys, issueLicense } from "@/lib/license";
import { localLicenseGate, readLocalLicense, writeLocalLicense } from "@/lib/local-license";

/**
 * The gate the paid download rests on. Two things must hold, and neither is
 * obvious from reading the code: a local install without a licence must be
 * refused, and the hosted product must be completely unaffected — the gate
 * runs in the dashboard layout that every customer passes through.
 */

const FILE = join(tmpdir(), `rg-license-test-${process.pid}`);
const { publicKey, privateKey } = generateLicenseKeys();
const DAY = 86400;

const token = (expiresInDays: number) =>
  issueLicense(
    {
      email: "radiologa@hospital.es",
      plan: "professional",
      issued: Math.floor(Date.now() / 1000),
      expires: Math.floor(Date.now() / 1000) + expiresInDays * DAY,
    },
    privateKey,
  );

beforeEach(() => {
  if (existsSync(FILE)) rmSync(FILE);
  vi.stubEnv("RADIOGENAI_LOCAL_LICENSE", FILE);
  vi.stubEnv("LICENSE_PUBLIC_KEY", publicKey);
  vi.stubEnv("RADIOGENAI_LICENSE", "");
});
afterEach(() => {
  vi.unstubAllEnvs();
  if (existsSync(FILE)) rmSync(FILE);
});

describe("the hosted product is not gated by this", () => {
  it("lets everyone through when local mode is off", async () => {
    vi.stubEnv("RADIOGENAI_LOCAL", "");
    // No licence file anywhere, and it must still allow through: this gate
    // sits in the dashboard layout, so a false here locks out every
    // paying customer on radiogen.ai.
    const gate = localLicenseGate();
    expect(gate.allowed).toBe(true);
    expect(gate.check).toBeNull();
  });

  it("lets everyone through on a managed host even with the local flag set", async () => {
    vi.stubEnv("RADIOGENAI_LOCAL", "1");
    vi.stubEnv("VERCEL", "1");
    expect((localLicenseGate()).allowed).toBe(true);
  });
});

describe("the downloadable build needs a licence", () => {
  beforeEach(() => vi.stubEnv("RADIOGENAI_LOCAL", "1"));

  it("refuses a fresh install with no licence", async () => {
    const gate = localLicenseGate();
    expect(gate.allowed).toBe(false);
    expect(gate.check?.reason).toBe("malformed");
  });

  it("allows an activated install", async () => {
    writeLocalLicense(token(45));
    expect((localLicenseGate()).allowed).toBe(true);
  });

  it("refuses an expired licence and says so", async () => {
    writeLocalLicense(token(-1));
    expect((localLicenseGate()).check?.reason).toBe("expired");
  });

  it("refuses a licence someone else signed", async () => {
    const other = generateLicenseKeys();
    writeLocalLicense(issueLicense(
      { email: "a@b.c", plan: "professional", issued: 0, expires: 2_000_000_000 },
      other.privateKey,
    ));
    expect((localLicenseGate()).check?.reason).toBe("bad-signature");
  });
});

describe("the licence file itself", () => {
  beforeEach(() => vi.stubEnv("RADIOGENAI_LOCAL", "1"));

  it("survives the trailing newline it is written with", async () => {
    const t = token(45);
    writeLocalLicense(t);
    expect(readFileSync(FILE, "utf8")).toBe(`${t}\n`);
    expect(readLocalLicense()).toBe(t);
  });

  it("treats an empty file as no licence rather than as a bad one", async () => {
    writeFileSync(FILE, "   \n", "utf8");
    expect(readLocalLicense()).toBeNull();
  });

  it("lets a packaged build supply the licence without a file", async () => {
    vi.stubEnv("RADIOGENAI_LICENSE", `  ${token(45)}  `);
    expect(existsSync(FILE)).toBe(false);
    expect((localLicenseGate()).allowed).toBe(true);
  });
});
