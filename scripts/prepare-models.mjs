#!/usr/bin/env node
/**
 * Deja listos los dos modelos que descarga la aplicación instalada.
 *
 *   node scripts/prepare-models.mjs                    # los descarga
 *   node scripts/prepare-models.mjs --report a.gguf --voice b.bin
 *
 * Produce una carpeta `models/` con exactamente lo que hay que subir a
 * radiogen.ai/models:
 *
 *   radiogenia-report.gguf
 *   radiogenia-voice.bin
 *   models.json          ← los sha256, que la app comprueba al descargar
 *
 * Los nombres no son decorativos: son los que busca el lanzador. Y el
 * manifiesto es lo que distingue un fichero que llegó completo de uno
 * que llegó completo pero mal, que es el fallo que acaba en un servidor
 * de modelo que no arranca y un usuario sin forma de diagnosticarlo.
 *
 * ── Aviso sobre las URLs ──────────────────────────────────────────────
 * No he podido comprobarlas: el contenedor donde se escribió esto no
 * llega a huggingface.co. Si alguna responde 404 es que el fichero se ha
 * movido de sitio; descárgalo a mano del repositorio oficial y pasa la
 * ruta con --report / --voice, que es para lo que están.
 */

import { createHash } from "crypto";
import { createReadStream, createWriteStream, existsSync, mkdirSync, renameSync, statSync, writeFileSync } from "fs";
import { Readable } from "stream";
import { pipeline } from "stream/promises";
import { basename, resolve } from "path";

/** La combinación elegida para un equipo de oficina sin GPU. */
const SOURCES = {
  report: {
    name: "radiogenia-report.gguf",
    what: "Qwen3 4B Instruct · Q4_K_M",
    url: "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
  },
  voice: {
    name: "radiogenia-voice.bin",
    what: "Whisper large-v3-turbo · ggml",
    url: "https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-large-v3-turbo.bin",
  },
};

const args = process.argv.slice(2);
const flag = (n) => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null; };
const outDir = resolve(flag("--out") || "models");

const mb = (b) => `${(b / 1_000_000).toFixed(0)} MB`;

/** Descarga reanudable: un fichero de gigabytes se corta más de lo que parece. */
async function download(url, target) {
  const partial = `${target}.part`;
  const from = existsSync(partial) ? statSync(partial).size : 0;
  const res = await fetch(url, { headers: from ? { Range: `bytes=${from}-` } : {}, redirect: "follow" });

  if (res.status === 404) {
    throw new Error(
      `404 en ${url}\n` +
      "  El fichero se ha movido. Descárgalo a mano del repositorio oficial\n" +
      "  y vuelve a ejecutar esto con --report <ruta> o --voice <ruta>.",
    );
  }
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status} en ${url}`);

  const resuming = res.status === 206;
  const total = from + Number(res.headers.get("content-length") || 0);
  let got = from;
  let lastShown = 0;

  const body = Readable.fromWeb(res.body);
  body.on("data", (c) => {
    got += c.length;
    // Una línea por cada 5%: suficiente para ver que avanza, sin llenar
    // la terminal de miles de líneas.
    if (total && got - lastShown > total / 20) {
      lastShown = got;
      process.stdout.write(`    ${Math.round((got / total) * 100)}%  ${mb(got)} / ${mb(total)}\n`);
    }
  });
  await pipeline(body, createWriteStream(partial, { flags: resuming ? "a" : "w" }));
  renameSync(partial, target);
}

function sha256(path) {
  return new Promise((ok, fail) => {
    const h = createHash("sha256");
    createReadStream(path).on("data", (c) => h.update(c)).on("error", fail).on("end", () => ok(h.digest("hex")));
  });
}

async function main() {
  mkdirSync(outDir, { recursive: true });
  const manifest = {};

  for (const [key, spec] of Object.entries(SOURCES)) {
    const target = resolve(outDir, spec.name);
    const given = flag(`--${key}`);
    // Una URL distinta, por si el fichero se ha movido de sitio o lo
    // sirves desde un espejo propio.
    const url = flag(`--${key}-url`) || spec.url;

    if (given) {
      const src = resolve(given);
      if (!existsSync(src)) throw new Error(`No existe ${src}`);
      console.log(`\n  ${spec.name}  ←  ${basename(src)}`);
      // Copiado y no movido: si el usuario se equivoca de fichero, el
      // suyo sigue donde estaba.
      await pipeline(createReadStream(src), createWriteStream(target));
    } else if (existsSync(target)) {
      console.log(`\n  ${spec.name}  ya está (${mb(statSync(target).size)})`);
    } else {
      console.log(`\n  ${spec.name}  ←  ${spec.what}`);
      await download(url, target);
    }

    const digest = await sha256(target);
    manifest[spec.name] = { sha256: digest, bytes: statSync(target).size };
    console.log(`    ${mb(statSync(target).size)}  sha256 ${digest.slice(0, 16)}…`);
  }

  writeFileSync(resolve(outDir, "models.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  console.log(`
  Listo en ${outDir}

  Sube los tres ficheros a  https://radiogen.ai/models/  conservando los
  nombres. Dos condiciones para el servidor que los sirva:

   · Tiene que responder a peticiones Range. Es lo que permite reanudar
     una descarga de gigabytes que se corta a la mitad; sin eso, un fallo
     al 90 % vuelve a empezar de cero y la gente abandona.
   · Sin autenticación: la aplicación los pide recién instalada, cuando
     todavía no hay sesión de nada.

  Para comprobar que quedó bien servido:

     curl -I https://radiogen.ai/models/radiogenia-voice.bin
     curl -r 0-99 -o /dev/null -w '%{http_code}\\n' \\
       https://radiogen.ai/models/radiogenia-voice.bin     # debe dar 206
`);
}

main().catch((err) => {
  console.error(`\n  ${err.message}\n`);
  process.exit(1);
});
