/**
 * Sobre cifrado para mandar casos a un flujo y traer respuestas sin que el
 * texto pase nunca en claro por el repositorio (que es público).
 *   node scripts/sobre.mjs publica                      (SEMILLA → clave pública)
 *   node scripts/sobre.mjs cifrar <publica> <ent> <sal>
 *   node scripts/sobre.mjs descifrar <ent> <sal>        (SEMILLA)
 * X25519 efímera + HKDF-SHA256 + AES-256-GCM. La semilla del flujo sale del
 * secreto del repositorio con HKDF: publicar su clave pública no lo revela.
 */
import c from "node:crypto";
import fs from "node:fs";

const PRIV = Buffer.from("302e020100300506032b656e04220420", "hex"), PUB = Buffer.from("302a300506032b656e032100", "hex");
const hkdf = (ikm, info) => Buffer.from(c.hkdfSync("sha256", ikm, "radiogenia", info, 32));
const privada = () => {
  if (!/^[0-9a-f]{64}/i.test(process.env.SEMILLA || "")) throw new Error("falta SEMILLA");
  return c.createPrivateKey({ key: Buffer.concat([PRIV, hkdf(Buffer.from(process.env.SEMILLA, "hex"), "casos-x25519")]), format: "der", type: "pkcs8" });
};
const publica = (raw) => c.createPublicKey({ key: Buffer.concat([PUB, raw]), format: "der", type: "spki" });
const cruda = (k) => c.createPublicKey(k).export({ format: "der", type: "spki" }).subarray(-32);

const [orden, a, b, d] = process.argv.slice(2);
if (orden === "publica") console.log(cruda(privada()).toString("hex"));
else if (orden === "cifrar") {
  const { privateKey } = c.generateKeyPairSync("x25519"), iv = c.randomBytes(12);
  const k = hkdf(c.diffieHellman({ privateKey, publicKey: publica(Buffer.from(a, "hex")) }), "casos-aes");
  const ci = c.createCipheriv("aes-256-gcm", k, iv), t = Buffer.concat([ci.update(fs.readFileSync(b)), ci.final()]);
  fs.writeFileSync(d, Buffer.concat([cruda(privateKey), iv, ci.getAuthTag(), t]));
} else if (orden === "descifrar") {
  const x = fs.readFileSync(a), k = hkdf(c.diffieHellman({ privateKey: privada(), publicKey: publica(x.subarray(0, 32)) }), "casos-aes");
  const de = c.createDecipheriv("aes-256-gcm", k, x.subarray(32, 44)); de.setAuthTag(x.subarray(44, 60));
  fs.writeFileSync(b, Buffer.concat([de.update(x.subarray(60)), de.final()]));
} else throw new Error("orden desconocida");
