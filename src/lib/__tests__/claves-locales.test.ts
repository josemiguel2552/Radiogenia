import { readFileSync, readdirSync } from "fs";
import { join } from "path";
import { describe, expect, it } from "vitest";
import "../i18n-local";
import "../i18n-dashboard";
import { translate } from "../i18n";

// Las claves "local.*" solo existen si el componente carga i18n-local. Sin
// ese import, el botón "Corregir errores" enseñaba "local.dict.ai".
const ficheros = readdirSync("src", { recursive: true, encoding: "utf8" })
  .filter((f) => /\.tsx?$/.test(f) && !f.includes("__tests__") && !f.endsWith("i18n-local.ts"))
  .map((f) => ({ f, s: readFileSync(join("src", f), "utf8") }))
  .filter(({ s }) => /"local\.[a-z_]+[a-z_.]*"/.test(s) && /\buseT\(/.test(s));

describe("textos de la versión local", () => {
  it.each(ficheros.map((x) => [x.f, x.s]))("%s carga sus textos y existen en los tres idiomas", (_f, s) => {
    expect(s).toContain('import "@/lib/i18n-local"');
    for (const [, k] of s.matchAll(/"(local\.[a-z_.]+)"/g)) for (const l of ["es", "en", "pt"] as const) expect(translate(l, k), `${l} ${k}`).not.toBe(k);
  });
});
