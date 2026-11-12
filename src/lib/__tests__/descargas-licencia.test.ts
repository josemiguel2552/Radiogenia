import { describe, expect, it } from "vitest";
import { checkLicense, generateLicenseKeys, issueLicense } from "../license";
import { caducidadEnlace, enlaceValido } from "../descargas";

const { publicKey, privateKey } = generateLicenseKeys();
const DIA = 86400;
const hoy = 1_800_000_000;

describe("licencia inicial del instalador (dias desde el primer uso)", () => {
  const token = issueLicense({ email: "x", plan: "instalador", issued: hoy, expires: hoy + 365 * DIA, dias: 180 }, privateKey);

  it("vale 180 días desde el primer uso", () => {
    const inicio = hoy + 10 * DIA;
    expect(checkLicense(token, publicKey, inicio + 179 * DIA, inicio).valid).toBe(true);
    const c = checkLicense(token, publicKey, inicio + 181 * DIA, inicio);
    expect(c.valid).toBe(false);
    expect(c.reason).toBe("expired");
  });

  it("nunca pasa de la fecha tope aunque se instale tarde", () => {
    const inicio = hoy + 300 * DIA;
    expect(checkLicense(token, publicKey, hoy + 366 * DIA, inicio).valid).toBe(false);
  });

  it("un código de reactivación caduca en su fecha fija", () => {
    const cod = issueLicense({ email: "y", plan: "reactivacion", issued: hoy, expires: hoy + 365 * DIA }, privateKey);
    expect(checkLicense(cod, publicKey, hoy + 364 * DIA, hoy - 999 * DIA).valid).toBe(true);
    expect(checkLicense(cod, publicKey, hoy + 366 * DIA).valid).toBe(false);
  });
});

describe("enlaces de descarga", () => {
  it("valen 30 días desde la primera descarga", () => {
    const sinUsar = { primera_descarga: null, dias: 30, revocado: false };
    expect(enlaceValido(sinUsar)).toBe(true);
    expect(caducidadEnlace(sinUsar)).toBeNull();
    const usado = { primera_descarga: "2026-01-01T00:00:00Z", dias: 30, revocado: false };
    expect(enlaceValido(usado, new Date("2026-01-30T00:00:00Z"))).toBe(true);
    expect(enlaceValido(usado, new Date("2026-02-01T00:00:00Z"))).toBe(false);
  });
  it("un enlace anulado no vale", () => {
    expect(enlaceValido({ primera_descarga: null, dias: 30, revocado: true })).toBe(false);
  });
});
