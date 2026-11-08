#!/usr/bin/env node
/**
 * Trae las tipografías de informe al repositorio. Se ejecuta a mano.
 *
 *   node scripts/vendor-fonts.mjs
 *
 * Escribe los .woff2 en public/fonts/ y genera src/app/fonts.css con las
 * reglas @font-face apuntando a ellos. Ambas cosas se commitean.
 *
 * ── Por qué, y no `next/font/google` ─────────────────────────────────
 *
 * next/font descarga las tipografías AL COMPILAR. Eso convierte cada
 * build en una llamada a Google que puede fallar, y falló: el runner de
 * macOS se cayó con "module not found" en los CSS de las fuentes y se
 * llevó por delante el instalador. En un producto cuyo argumento es que
 * funciona sin red, que el build dependa de la red es doblemente
 * absurdo.
 *
 * Con los ficheros dentro, compilar no habla con nadie y el resultado
 * es idéntico byte a byte entre máquinas.
 *
 * Se conservan los bloques por rango unicode tal y como los sirve
 * Google: cada navegador baja solo el trozo que necesita, que es la
 * razón de que estén partidos así.
 */

import { mkdirSync, writeFileSync, existsSync } from "fs";
import { join, resolve } from "path";

// Un navegador moderno, o Google devuelve ttf en vez de woff2.
const UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

/** Familias y pesos: los mismos que ofrece el selector de tipografía. */
const FAMILIES = [
  { css: "Inter", weights: [300, 400, 500, 600, 700] },
  { css: "Roboto", weights: [300, 400, 500, 700] },
  { css: "Poppins", weights: [300, 400, 500, 600, 700] },
  { css: "Lato", weights: [300, 400, 700] },
  { css: "Open Sans", weights: [300, 400, 500, 600, 700] },
  { css: "EB Garamond", weights: [400, 500, 600, 700] },
  { css: "Source Sans 3", weights: [300, 400, 500, 600, 700] },
];

/** Solo latín: es lo que necesitan español, inglés y portugués. */
const KEEP = new Set(["latin", "latin-ext"]);

const outDir = resolve("public/fonts");
const cssOut = resolve("src/app/fonts.css");

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

async function main() {
  mkdirSync(outDir, { recursive: true });
  const blocks = [];
  let downloaded = 0;
  let reused = 0;

  for (const fam of FAMILIES) {
    const url = `https://fonts.googleapis.com/css2?family=${encodeURIComponent(fam.css)}:wght@${fam.weights.join(";")}&display=swap`;
    const res = await fetch(url, { headers: { "User-Agent": UA } });
    if (!res.ok) throw new Error(`${fam.css}: HTTP ${res.status}`);
    const css = await res.text();

    // El CSS viene como: /* subset */ seguido de su @font-face.
    const re = /\/\*\s*([a-z0-9-]+)\s*\*\/\s*@font-face\s*\{([^}]+)\}/g;
    let m;
    let kept = 0;
    while ((m = re.exec(css))) {
      const [, subset, body] = m;
      if (!KEEP.has(subset)) continue;

      const weight = /font-weight:\s*(\d+)/.exec(body)?.[1];
      const src = /url\((https:\/\/[^)]+\.woff2)\)/.exec(body)?.[1];
      const range = /unicode-range:\s*([^;]+);/.exec(body)?.[1]?.trim();
      if (!weight || !src) continue;

      const name = `${slug(fam.css)}-${weight}-${subset}.woff2`;
      const target = join(outDir, name);
      if (existsSync(target)) {
        reused++;
      } else {
        const font = await fetch(src, { headers: { "User-Agent": UA } });
        if (!font.ok) throw new Error(`${name}: HTTP ${font.status}`);
        writeFileSync(target, Buffer.from(await font.arrayBuffer()));
        downloaded++;
      }

      blocks.push(
        `@font-face {\n` +
        `  font-family: '${fam.css}';\n` +
        `  font-style: normal;\n` +
        `  font-weight: ${weight};\n` +
        `  font-display: swap;\n` +
        `  src: url('/fonts/${name}') format('woff2');\n` +
        (range ? `  unicode-range: ${range};\n` : "") +
        `}`,
      );
      kept++;
    }
    console.log(`  ${fam.css.padEnd(16)} ${kept} ficheros`);
  }

  writeFileSync(cssOut, [
    "/* Generado por scripts/vendor-fonts.mjs — no editar a mano.",
    " *",
    " * Las tipografías del selector de informes, servidas por la propia",
    " * aplicación. Están aquí y no en next/font/google porque aquello",
    " * descarga al compilar, y un build que llama a Google es un build que",
    " * puede fallar por la red: tumbó el instalador de macOS una vez.",
    " *",
    " * Partidas por rango unicode como las sirve Google, para que cada",
    " * navegador baje solo el trozo que necesita.",
    " */",
    "",
    ...blocks,
    "",
  ].join("\n"), "utf8");

  console.log(`\n  ${downloaded} descargadas, ${reused} ya estaban.`);
  console.log(`  ${cssOut}`);
}

main().catch((e) => { console.error(`\n  ${e.message}\n`); process.exit(1); });
