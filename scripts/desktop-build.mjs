#!/usr/bin/env node
/**
 * Builds the downloadable version.
 *
 * Three steps, and the order matters:
 *
 *  1. Build Next in standalone mode WITH RADIOGENAI_LOCAL=1 set. The flag
 *     has to be present at build time, not only at run time: Next inlines
 *     process.env into the edge middleware bundle when it compiles it, so
 *     a build made without it ships a middleware that redirects every page
 *     to a login server the customer's machine cannot reach. This cost a
 *     full debugging cycle to find and is the single most important line
 *     in this file.
 *
 *  2. Assemble the server. `standalone` leaves out the static assets and
 *     the public folder on purpose, because on a normal deployment a CDN
 *     serves them. Here there is no CDN, so they have to be copied in or
 *     the app opens with no styles.
 *
 *  3. Hand the result to electron-builder, which makes the installer for
 *     whichever platform it is running on. That is why this runs in CI on
 *     three runners: a Windows .exe cannot be produced on Linux.
 */

import { execFileSync } from "child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "fs";
import { join } from "path";

const root = process.cwd();
const out = join(root, "dist-desktop");
const server = join(out, "server");

function run(cmd, args, env = {}) {
  console.log(`\n$ ${cmd} ${args.join(" ")}`);
  execFileSync(cmd, args, {
    stdio: "inherit",
    cwd: root,
    env: { ...process.env, ...env },
    // En Windows `npx` es npx.cmd, y execFileSync no sabe ejecutar un
    // .cmd sin shell: falla con ENOENT. Este script nunca había llegado
    // a correr en Windows porque la suite de tests se caía antes, así
    // que el fallo estaba esperando ahí detrás.
    shell: process.platform === "win32",
  });
}

/* 1. The application server. */
//
// The output directories go FIRST, before the build and not after it.
// Next's standalone output traces the project directory, so a previous
// dist-desktop sitting there gets copied inside the new one: the second
// build nests the first, the third nests the second, and the installer
// grows geometrically. It reached 5.6 GB of nested copies before anyone
// looked at the number — the build reports success either way.
rmSync(out, { recursive: true, force: true });
rmSync(join(root, "dist-installers"), { recursive: true, force: true });
rmSync(join(root, ".next"), { recursive: true, force: true });
run("npx", ["next", "build"], {
  RADIOGENAI_DESKTOP: "1",
  RADIOGENAI_LOCAL: "1",
  // Cosmetic only, and therefore safe to expose to the browser: it hides
  // the cookie banner and the analytics, which have nothing to do in a
  // build with no network. The authentication switch stays server-side.
  NEXT_PUBLIC_RADIOGENAI_DESKTOP: "1",
  // A placeholder only. The real key is written by the launcher into the
  // user's own data directory on first run; this exists so the build does
  // not fail on a missing variable.
  ENCRYPTION_KEY: "0".repeat(64),
  // The public half of the licence key pair, compiled in. The private half
  // stays on radiogen.ai and must never reach this build.
  LICENSE_PUBLIC_KEY: process.env.LICENSE_PUBLIC_KEY || "",
});

if (!process.env.LICENSE_PUBLIC_KEY) {
  console.warn(
    "\n! LICENSE_PUBLIC_KEY was not set: this build cannot verify licences\n" +
    "  and will tell the user the installation is incomplete.\n",
  );
}

/* 2. Everything the server needs, in one directory. */
mkdirSync(server, { recursive: true });
cpSync(join(root, ".next", "standalone"), server, { recursive: true });
cpSync(join(root, ".next", "static"), join(server, ".next", "static"), { recursive: true });
if (existsSync(join(root, "public"))) {
  cpSync(join(root, "public"), join(server, "public"), { recursive: true });
}

// Belt and braces against the tracer: anything that is build output or
// source has no business inside a shipped server, and each one is tens
// of megabytes in an installer that customers download.
for (const junk of ["dist-desktop", "dist-installers", "src", "scripts", "tsconfig.tsbuildinfo", ".next/cache"]) {
  rmSync(join(server, junk), { recursive: true, force: true });
}

// The public key as a file as well as an inlined value: the server process
// reads it at run time, and inlining alone does not cover the server
// bundle's dynamic reads.
writeFileSync(join(server, ".env.production"), [
  "RADIOGENAI_LOCAL=1",
  `LICENSE_PUBLIC_KEY="${(process.env.LICENSE_PUBLIC_KEY || "").replace(/\n/g, "\\n")}"`,
  "",
].join("\n"), "utf8");

// La licencia inicial del instalador que se reparte por enlace (secreto
// RADIOGENIA_LICENCIA_INICIAL, emitido en Administración → Versión local).
// Sin ella, la app pide un código de activación al abrirse.
if (process.env.RADIOGENIA_LICENCIA_INICIAL) {
  writeFileSync(join(server, "licencia-inicial.txt"), process.env.RADIOGENIA_LICENCIA_INICIAL.trim() + "\n", "utf8");
  console.log("Licencia inicial incluida en el instalador.");
} else {
  console.warn("\n! RADIOGENIA_LICENCIA_INICIAL no está: el instalador pedirá activación.\n");
}

/* Los servidores de modelo, si alguien los ha dejado preparados.
 *
 * Llegan en model-servers/ y no directamente en dist-desktop/bin porque
 * este script borra dist-desktop ENTERO antes de compilar — y lo borraba
 * también cuando CI acababa de dejar ahí los binarios. El instalador
 * salía exactamente igual de grande que sin ellos, que fue la única
 * pista: el paso de descarga decía que los tenía y el paquete no los
 * llevaba.
 */
const binDir = join(out, "bin");
mkdirSync(binDir, { recursive: true });
const staged = join(root, "model-servers");
// Contar, no solo comprobar que el directorio existe: `mkdir -p` lo crea
// vacío siempre, así que existsSync decía que sí y el mensaje anunciaba
// unos binarios que no estaban. Una vuelta entera creyendo que se
// copiaban cuando no se copiaba nada.
const stagedFiles = existsSync(staged) ? readdirSync(staged) : [];
if (stagedFiles.length > 0) {
  cpSync(staged, binDir, { recursive: true });
  console.log(`\n${stagedFiles.length} servidores de modelo copiados desde ${staged}`);
} else {
  console.log("\nSIN servidores de modelo: la app abrirá y avisará de que faltan.");
}

console.log(`\nServer assembled in ${server}`);

const { escribirAvisos } = await import("./third-party-notices.mjs");
console.log(`Avisos de licencia: ${escribirAvisos(join(server, "node_modules"), join(out, "THIRD_PARTY_NOTICES.txt"))} paquetes`);

/* 3. The installer for this platform. */
if (process.argv.includes("--no-package")) {
  console.log("Stopping before packaging (--no-package).");
  process.exit(0);
}
run("npx", ["electron-builder", "--publish", "never"]);
