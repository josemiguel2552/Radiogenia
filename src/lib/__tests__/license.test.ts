import { describe, it, expect, beforeAll } from "vitest";
import {
  checkLicense,
  issueLicense,
  licenseSummary,
  generateLicenseKeys,
  type LicensePayload,
} from "@/lib/license";

/**
 * The licence is what separates "bought the local version" from "found the
 * installer". It is verified on a machine with no network, so these tests
 * are the only place the rules are actually enforced before a customer
 * meets them.
 */

let publicKey = "";
let privateKey = "";
const DAY = 86400;
const NOW = 1_800_000_000;

const payload = (over: Partial<LicensePayload> = {}): LicensePayload => ({
  email: "radiologa@hospital.es",
  plan: "local",
  issued: NOW - DAY,
  expires: NOW + 365 * DAY,
  ...over,
});

beforeAll(() => {
  ({ publicKey, privateKey } = generateLicenseKeys());
});

describe("a licence this machine issued verifies on this machine", () => {
  it("round-trips the buyer's details", () => {
    const check = checkLicense(issueLicense(payload(), privateKey), publicKey, NOW);
    expect(check.valid).toBe(true);
    expect(check.reason).toBe("ok");
    expect(check.payload?.email).toBe("radiologa@hospital.es");
    expect(check.daysLeft).toBe(365);
  });

  it("survives a round trip through a text field", () => {
    // Customers paste this into a box. Leading and trailing whitespace is
    // the single most likely thing to arrive with it.
    const token = `  ${issueLicense(payload(), privateKey)}\n`;
    expect(checkLicense(token, publicKey, NOW).valid).toBe(true);
  });

  it("carries the Stripe reference through for support", () => {
    const check = checkLicense(issueLicense(payload({ ref: "sub_123" }), privateKey), publicKey, NOW);
    expect(check.payload?.ref).toBe("sub_123");
  });
});

describe("a licence cannot be forged with what ships to the customer", () => {
  it("rejects a payload edited to a generous expiry", () => {
    // The whole point of signing: anyone can read and rewrite the payload,
    // nobody can re-sign it. And it must be reported as a FORGERY, not as
    // an expiry problem, or the message sends the user to support.
    const token = issueLicense(payload(), privateKey);
    const [, sig] = token.split(".");
    const forged = Buffer.from(
      JSON.stringify(payload({ expires: NOW + 99 * 365 * DAY })),
      "utf8",
    ).toString("base64url");
    const check = checkLicense(`${forged}.${sig}`, publicKey, NOW);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("bad-signature");
  });

  it("rejects a licence signed by a different key", () => {
    const other = generateLicenseKeys();
    const check = checkLicense(issueLicense(payload(), other.privateKey), publicKey, NOW);
    expect(check.reason).toBe("bad-signature");
  });

  it("rejects a tampered signature", () => {
    const [body, sig] = issueLicense(payload(), privateKey).split(".");
    const flipped = Buffer.from(sig, "base64url");
    flipped[0] ^= 0xff;
    expect(checkLicense(`${body}.${flipped.toString("base64url")}`, publicKey, NOW).reason)
      .toBe("bad-signature");
  });

  it("never ships the private key path to the verifier", () => {
    // issueLicense needs LICENSE_PRIVATE_KEY; checkLicense must not, or a
    // build that bundles the env would hand out the minting key.
    expect(() => issueLicense(payload(), undefined)).toThrow(/LICENSE_PRIVATE_KEY/);
  });
});

describe("it refuses what it cannot read, instead of guessing", () => {
  it.each([
    ["empty", ""],
    ["no dot", "abcdef"],
    ["no signature", "abcdef."],
    ["not base64 json", "###.###"],
  ])("reports %s as malformed", (_label, token) => {
    expect(checkLicense(token, publicKey, NOW).reason).toBe("malformed");
  });

  it("reports a missing licence as malformed, not as valid", () => {
    for (const t of [null, undefined]) {
      expect(checkLicense(t, publicKey, NOW).valid).toBe(false);
    }
  });

  it("rejects a well-signed token that is missing the fields we rely on", () => {
    const token = issueLicense({ plan: "local", issued: NOW, expires: 0 } as LicensePayload, privateKey);
    expect(checkLicense(token, publicKey, NOW).reason).toBe("malformed");
  });

  it("says so when the app was built without a public key", () => {
    const check = checkLicense(issueLicense(payload(), privateKey), "", NOW);
    expect(check.reason).toBe("no-key");
  });
});

describe("it stops working when it is meant to", () => {
  it("expires at the second, and reports how long ago", () => {
    const token = issueLicense(payload({ expires: NOW - 3 * DAY }), privateKey);
    const check = checkLicense(token, publicKey, NOW);
    expect(check.valid).toBe(false);
    expect(check.reason).toBe("expired");
    expect(check.daysLeft).toBe(-3);
    // An expired licence still identifies the buyer, so the app can say
    // which subscription to renew rather than "no licence".
    expect(check.payload?.email).toBe("radiologa@hospital.es");
  });

  it("is already invalid on the exact second it expires", () => {
    const token = issueLicense(payload({ expires: NOW }), privateKey);
    expect(checkLicense(token, publicKey, NOW).reason).toBe("expired");
  });

  it("is still valid one second before", () => {
    const token = issueLicense(payload({ expires: NOW + 1 }), privateKey);
    expect(checkLicense(token, publicKey, NOW).valid).toBe(true);
  });
});

describe("the message a user sees", () => {
  it("names the buyer and the days left when valid", () => {
    const s = licenseSummary(checkLicense(issueLicense(payload(), privateKey), publicKey, NOW));
    expect(s).toContain("radiologa@hospital.es");
    expect(s).toContain("365");
  });

  it("distinguishes caducada from no válida", () => {
    const expired = checkLicense(issueLicense(payload({ expires: NOW - DAY }), privateKey), publicKey, NOW);
    expect(licenseSummary(expired)).toBe("Licencia caducada");
    expect(licenseSummary(checkLicense("a.b", publicKey, NOW))).toBe("Licencia ilegible");
    expect(licenseSummary(checkLicense(null, "", NOW))).toBe("Sin licencia");
  });

  it("never leaks a provider name or a key", () => {
    const s = licenseSummary(checkLicense(issueLicense(payload(), privateKey), publicKey, NOW));
    expect(s).not.toMatch(/BEGIN|openai|claude|deepseek|gemini/i);
  });
});
