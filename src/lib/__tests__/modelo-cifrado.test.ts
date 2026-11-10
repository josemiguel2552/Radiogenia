import { describe, it, expect } from "vitest";
import { createCipheriv, randomBytes } from "crypto";
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from "fs";
import { tmpdir } from "os";
import path from "path";
import { descifrarModelo } from "../local-models";

/** Igual que el paso "Cifrar y publicar" del flujo de GitHub. */
function cifrar(datos: Buffer, claveHex: string): Buffer {
  const iv = randomBytes(12);
  const ci = createCipheriv("aes-256-gcm", Buffer.from(claveHex, "hex"), iv);
  const c = Buffer.concat([ci.update(datos), ci.final()]);
  return Buffer.concat([Buffer.from("RGAJ1", "latin1"), iv, ci.getAuthTag(), c]);
}

describe("modelo ajustado cifrado", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "rgaj-"));
  const clave = randomBytes(32).toString("hex");
  const original = randomBytes(300_000);
  const enc = path.join(dir, "a.enc");
  writeFileSync(enc, cifrar(original, clave));

  it("se descifra con la clave de la licencia", async () => {
    const out = path.join(dir, "ok.gguf");
    await descifrarModelo(enc, out, clave);
    expect(readFileSync(out).equals(original)).toBe(true);
  });

  it("con otra clave falla y no deja ningún fichero", async () => {
    const out = path.join(dir, "mal.gguf");
    await expect(descifrarModelo(enc, out, randomBytes(32).toString("hex"))).rejects.toThrow(/no se pudo descifrar/i);
    expect(existsSync(out)).toBe(false);
    expect(existsSync(`${out}.descifrando`)).toBe(false);
  });

  it("un fichero manipulado se rechaza", async () => {
    const b = readFileSync(enc); b[b.length - 10] ^= 0xff;
    const mal = path.join(dir, "manip.enc"); writeFileSync(mal, b);
    await expect(descifrarModelo(mal, path.join(dir, "m.gguf"), clave)).rejects.toThrow();
  });
});
