import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "fs";
import { join } from "path";

/**
 * Los finales de línea, comprobados.
 *
 * Veintiún tests de esta carpeta leen el código fuente como texto y
 * buscan literales de varias líneas. Con CRLF un `"}\n"` no encuentra un
 * `"}\r\n"`, así que la suite entera se cae — y se cayó: en el runner de
 * Windows, tumbando con ella el instalador, que no fallaba al empaquetar
 * sino antes de llegar a empaquetar.
 *
 * `.gitattributes` lo evita en las copias nuevas. Esto lo comprueba, que
 * es distinto: si alguien quita esa línea o trae un fichero con CRLF de
 * otro sitio, falla aquí, en cualquier sistema, y no dentro de un fallo
 * desconcertante de otro test tres pantallas más abajo.
 */

const ROOT = join(__dirname, "../../..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry.startsWith("dist-")) continue;
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) sourceFiles(full, out);
    else if (/\.(ts|tsx|css|mjs|json|md|ya?ml)$/.test(entry)) out.push(full);
  }
  return out;
}

describe("el código fuente usa LF", () => {
  it("ningún fichero de texto tiene CRLF", () => {
    const offenders = sourceFiles(join(ROOT, "src"))
      .concat(sourceFiles(join(ROOT, "scripts")))
      .filter((f) => readFileSync(f, "utf8").includes("\r\n"))
      .map((f) => f.slice(ROOT.length + 1));
    expect(offenders).toEqual([]);
  });

  it("y .gitattributes lo impone en el checkout, que es donde importa", () => {
    // Sin esto, un `git clone` en Windows convierte todo a CRLF y la
    // comprobación de arriba falla en masa sin que nadie haya tocado un
    // fichero.
    expect(readFileSync(join(ROOT, ".gitattributes"), "utf8")).toContain("* text=auto eol=lf");
  });
});
