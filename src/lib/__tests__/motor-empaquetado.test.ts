/**
 * El motor que va en el instalador, con el modelo base y el ajuste
 * publicado, redactando de verdad. Solo corre en desktop-release.yml
 * (MOTOR_DIR). Los dictados son inventados: se pueden ver en el registro.
 */
import { spawn, type ChildProcess } from "child_process";
import { existsSync } from "fs";
import path from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { deshacerOrden, leerConclusion, montarConclusion, ordenCanonico, promptConclusion } from "../informe-ia-local";
import { hallazgosConclusion } from "../informe-local";
import { descifrarModelo } from "../local-models";

const DIR = process.env.MOTOR_DIR, MODELOS = process.env.MOTOR_MODELOS || "";
const URL_MOTOR = "http://127.0.0.1:8097";

// La máquina Mac de GitHub no tiene memoria para usar el modelo: tardó 30
// min en una conclusión (correcta) y otra vez se apagó. Ahí se comprueba
// que el motor arranca con el modelo y el ajuste cargados, que es lo que
// falla cuando la versión del motor no corresponde.
const SOLO_CARGA = process.platform === "darwin";

const CASOS = [
  { lang: "es" as const, principal: /tromboembolismo|defectos? de repleci[oó]n/i, dictado: "Defectos de repleción en ambas arterias pulmonares principales compatibles con tromboembolismo agudo.\nDilatación del ventrículo derecho.\nPequeño derrame pleural derecho.\nQuiste renal simple izquierdo de 20 mm." },
  { lang: "en" as const, principal: /aneurysm/i, dictado: "Infrarenal abdominal aortic aneurysm measuring 72 mm with a large adjacent retroperitoneal haematoma.\nSmall focus of active contrast extravasation.\nSimple left renal cyst of 25 mm." },
];

describe.skipIf(!DIR)("motor del instalador con el ajuste", () => {
  let motor: ChildProcess, registro = "";
  beforeAll(async () => {
    const lora = path.resolve(MODELOS, "ajuste.gguf");
    await descifrarModelo(path.resolve(MODELOS, "radiogenia-ajuste-4.enc"), lora, process.env.MOTOR_CLAVE || "");
    const dir = path.resolve(DIR!), exe = path.join(dir, process.platform === "win32" ? "llama-server.exe" : "llama-server");
    expect(existsSync(exe)).toBe(true);
    motor = spawn(exe, ["-m", path.resolve(MODELOS, "base.gguf"), "--lora", lora, "--port", "8097", "--host", "127.0.0.1", "-c", "4096", "-np", "1", "-ngl", "0", "--reasoning-budget", "0", ...(SOLO_CARGA ? ["--no-warmup"] : [])],
      { cwd: dir, env: { ...process.env, MOTOR_CLAVE: "", LD_LIBRARY_PATH: dir, DYLD_LIBRARY_PATH: dir } });
    motor.stdout?.on("data", (d) => { registro += d; });
    motor.stderr?.on("data", (d) => { registro += d; });
    for (let i = 0; i < 400; i++) {
      if (motor.exitCode !== null) throw new Error(`el motor no arranca (${motor.exitCode}):\n${registro.slice(-3000)}`);
      if (await fetch(`${URL_MOTOR}/health`).then((r) => r.ok, () => false)) return;
      await new Promise((r) => setTimeout(r, 2000));
    }
    throw new Error(`el motor no responde:\n${registro.slice(-3000)}`);
  });
  afterAll(() => { motor?.kill(); });

  it("carga el modelo y el ajuste", async () => {
    const loras = await (await fetch(`${URL_MOTOR}/lora-adapters`)).json() as { path: string; scale: number }[];
    console.log(process.platform, "·", loras.map((l) => `${path.basename(l.path)} ×${l.scale}`).join(", "));
    expect(loras).toHaveLength(1);
    expect(loras[0].scale).toBe(1);
  });

  it.skipIf(SOLO_CARGA).each(CASOS)("redacta una conclusión ($lang)", async ({ lang, principal, dictado }) => {
    const frases = hallazgosConclusion(dictado).map((h) => h.texto), orden = ordenCanonico(frases);
    const { system, user } = promptConclusion(orden.map((i) => frases[i]), false, true, true);
    const t = Date.now();
    const res = await fetch(`${URL_MOTOR}/v1/chat/completions`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ role: "system", content: system }, { role: "user", content: user }], temperature: 0, max_tokens: 200, stream: true, chat_template_kwargs: { enable_thinking: false } }),
    });
    const cruda = (await res.text()).split("\n").filter((l) => l.startsWith("data: {")).map((l) => JSON.parse(l.slice(6)).choices?.[0]?.delta?.content || "").join("");
    const final = montarConclusion(dictado, deshacerOrden(leerConclusion(cruda, frases.length), orden), lang);
    console.log(`${process.platform} · ${Math.round((Date.now() - t) / 1000)} s\n${cruda}\n→\n${final}`);
    // El formato con números es lo que enseña el ajuste.
    expect(cruda).toMatch(/^\[[\d,\s]+\]/);
    expect(final!.split("\n")[0]).toMatch(principal);
    expect(final).not.toMatch(/quiste|cyst/i);
  });
});
