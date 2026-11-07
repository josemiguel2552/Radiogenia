#!/usr/bin/env node
/**
 * Start Radiogenia on this machine, offline.
 *
 * One command: checks the local model server is up, starts the app with
 * local mode on, and opens it. No Supabase, no account, no internet — the
 * reports and templates live in a JSON file next to the app.
 *
 *   node scripts/local.mjs
 *
 * It checks rather than assumes, and says exactly what to do when a piece
 * is missing: a launcher that fails with a stack trace is worse than no
 * launcher, because the person running it has no way to know which part
 * of someone else's architecture broke.
 */

import { spawn, spawnSync } from "child_process";
import { existsSync, writeFileSync } from "fs";

const OLLAMA = process.env.OLLAMA_URL || "http://localhost:11434";
const WHISPER = (process.env.RADIOGENAI_LOCAL_WHISPER_URL || "http://localhost:8178").replace(/\/+$/, "");
const MODEL = process.env.RADIOGENAI_LOCAL_MODEL || "qwen3:4b";
const PORT = process.env.PORT || "3000";

const b = (s) => `\u001b[1m${s}\u001b[0m`;
const red = (s) => `\u001b[31m${s}\u001b[0m`;
const green = (s) => `\u001b[32m${s}\u001b[0m`;
const dim = (s) => `\u001b[2m${s}\u001b[0m`;

function die(title, ...lines) {
  console.error(`\n${red("✕")} ${b(title)}\n`);
  for (const l of lines) console.error(`  ${l}`);
  console.error("");
  process.exit(1);
}

async function reachable(url, ms = 2500) {
  try {
    const c = new AbortController();
    const t = setTimeout(() => c.abort(), ms);
    const r = await fetch(url, { signal: c.signal });
    clearTimeout(t);
    return r.ok ? r : null;
  } catch { return null; }
}

console.log(`\n${b("Radiogenia — modo local")}\n`);

/* 1. The model server. */
const tags = await reachable(`${OLLAMA}/api/tags`);
if (!tags) {
  die(
    `No encuentro Ollama en ${OLLAMA}`,
    "Instálalo desde https://ollama.com y déjalo corriendo:",
    "",
    `    ${b("ollama serve")}`,
    "",
    "Si lo tienes en otro puerto o máquina:",
    `    ${dim("OLLAMA_URL=http://… node scripts/local.mjs")}`,
  );
}
const models = (await tags.json()).models?.map((m) => m.name) ?? [];
console.log(`${green("✓")} Ollama responde en ${OLLAMA}`);

if (!models.some((m) => m === MODEL || m.startsWith(`${MODEL.split(":")[0]}:`))) {
  die(
    `El modelo ${MODEL} no está descargado`,
    "Descárgalo (una vez, unos 2,5 GB):",
    "",
    `    ${b(`ollama pull ${MODEL}`)}`,
    "",
    models.length ? `Tienes: ${models.join(", ")}` : "No tienes ningún modelo todavía.",
    `Para usar otro:  ${dim("RADIOGENAI_LOCAL_MODEL=… node scripts/local.mjs")}`,
  );
}
console.log(`${green("✓")} Modelo ${MODEL} disponible`);

/* 1b. The voice server. Optional: the rest of the app works without it,
 *     so a missing whisper only costs you dictation, not the evening. */
const whisper = await reachable(`${WHISPER}/`, 1500) || await reachable(`${WHISPER}/health`, 1500);
if (whisper) {
  console.log(`${green("✓")} Transcripción local en ${WHISPER}`);
} else {
  console.log(`${dim("○")} ${dim(`Sin transcripción local en ${WHISPER} — el dictado por voz no estará disponible.`)}`);
  console.log(`${dim("  Para activarlo:  ./whisper-server -m ggml-small.bin --port 8178 --convert")}`);
}

/* 2. The build.
 *
 * It has to be a LOCAL build, not just a local launch. Next.js inlines
 * process.env into the edge middleware at compile time, so a build made
 * without RADIOGENAI_LOCAL has the flag baked in as absent and every page
 * still redirects to a login that cannot work offline. The marker file is
 * how we tell the two builds apart and rebuild when switching.
 *
 * It is also the better security story: a deployed Radiogenia is not a
 * build with the switch turned off, it is a build without the switch. */
const MARKER = ".next/.radiogenai-local";
if (!existsSync(".next") || !existsSync(MARKER)) {
  console.log(`\n${dim("Compilando el build local; esto tarda un par de minutos…")}\n`);
  const build = spawnSync("npm", ["run", "build"], {
    stdio: "inherit",
    shell: process.platform === "win32",
    env: { ...process.env, RADIOGENAI_LOCAL: "1" },
  });
  if (build.status !== 0) die("La compilación falló", "Revisa el error de arriba.");
  writeFileSync(MARKER, "1");
}
console.log(`${green("✓")} Aplicación compilada en modo local`);

/* 3. Up. */
const env = {
  ...process.env,
  RADIOGENAI_LOCAL: "1",
  RADIOGENAI_LOCAL_MODEL: MODEL,
  OLLAMA_URL: OLLAMA,
  RADIOGENAI_LOCAL_WHISPER_URL: WHISPER,
  PORT,
  // The app refuses to boot without these; in local mode nothing reads
  // them, because every Supabase call is intercepted before it is made.
  NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || "http://local.invalid",
  NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || "local",
  SUPABASE_SERVICE_KEY: process.env.SUPABASE_SERVICE_KEY || "local",
};

console.log(`\n${b(`Abriendo http://localhost:${PORT}`)}`);
console.log(dim(`Datos en ${process.env.RADIOGENAI_LOCAL_STORE || ".radiogenai-local.json"}`));
console.log(dim("Ctrl-C para parar.\n"));

const server = spawn("npx", ["next", "start", "-p", PORT], {
  stdio: "inherit", env, shell: process.platform === "win32",
});

setTimeout(() => {
  const open = process.platform === "darwin" ? "open" : process.platform === "win32" ? "start" : "xdg-open";
  spawn(open, [`http://localhost:${PORT}`], { stdio: "ignore", detached: true, shell: true }).unref();
}, 2500);

process.on("SIGINT", () => { server.kill(); process.exit(0); });
