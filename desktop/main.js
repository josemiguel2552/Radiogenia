/**
 * The desktop wrapper.
 *
 * Radiogenia local is the same web application, served by its own Next
 * server on this machine, in a window with no address bar. Nothing is
 * rewritten for the desktop: the report flow, the templates, the prompts
 * and the dictation are the code that already exists and is already
 * tested, which is the only reason a single person can maintain both
 * versions.
 *
 * This file's whole job is therefore plumbing, and it is the plumbing that
 * decides whether the product works on someone else's computer:
 *
 *   - where the radiologist's data lives (userData, never beside the .exe,
 *     which on Windows is under Program Files and not writable),
 *   - the encryption key, which must be the SAME on every launch or every
 *     saved template becomes unreadable,
 *   - a free port, because 3000 and 11434 are often taken,
 *   - and the two local models, started as child processes and stopped
 *     when the window closes, so closing the app does not leave 3 GB of
 *     resident memory behind.
 */

const { app, BrowserWindow, shell, dialog } = require("electron");
const { spawn } = require("child_process");
const { createServer } = require("net");
const { randomBytes } = require("crypto");
const fs = require("fs");
const path = require("path");

const isDev = !app.isPackaged;

/** Everything the user owns lives here, and nowhere else. */
const dataDir = app.getPath("userData");

let serverProcess = null;
const sidecars = [];
let win = null;

/* ── El registro ─────────────────────────────────────────────────────
 *
 * Sin esto, un fallo en el ordenador de otra persona es una adivinanza:
 * "Internal server error" y nada más. Pasó exactamente eso, y costó dos
 * rondas de preguntas que no llevaron a ningún sitio.
 *
 * Un solo fichero, en la carpeta de datos del usuario, que se puede
 * abrir con el Bloc de notas y enviar. Se trunca al abrir para que no
 * crezca sin fin y para que lo que haya dentro sea de esta sesión.
 */
const logFile = path.join(dataDir, "radiogenia.log");

function log(...parts) {
  const line = `${new Date().toISOString()}  ${parts.join(" ")}\n`;
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.appendFileSync(logFile, line);
  } catch { /* si no se puede escribir, al menos que no tumbe la app */ }
  process.stderr.write(line);
}

function startLog() {
  try {
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(logFile, "");
  } catch { /* ignorar */ }
  log("=== Radiogenia", app.getVersion(), process.platform, process.arch);
  log("datos:", dataDir);
  log("recursos:", resourcePath(""));
}

/** Lo que escriba un proceso hijo, etiquetado, al mismo fichero. */
function pipeToLog(child, tag) {
  const keep = (buf) => {
    for (const l of String(buf).split(/\r?\n/)) if (l.trim()) log(`[${tag}]`, l.trim());
  };
  child.stdout?.on("data", keep);
  child.stderr?.on("data", keep);
}

/* ── The bits the server needs before it can start ───────────────────── */

/**
 * A port nothing else is using.
 *
 * Asking the OS for port 0 and reading back what it gave us, rather than
 * probing a fixed port: on a radiologist's workstation 3000 is routinely
 * taken by something else, and a fixed port means the app simply fails to
 * open with no explanation.
 */
function freePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
  });
}

/**
 * This installation's encryption key, created once and kept.
 *
 * The store encrypts the model configuration with it. If it changed
 * between launches — a fresh random key each time, say — the app would
 * come up empty and the user would conclude it had lost their work.
 */
function encryptionKey() {
  const file = path.join(dataDir, "machine.key");
  try {
    const existing = fs.readFileSync(file, "utf8").trim();
    if (existing.length === 64) return existing;
  } catch { /* first run */ }
  const key = randomBytes(32).toString("hex");
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(file, key, { encoding: "utf8", mode: 0o600 });
  return key;
}

/**
 * Where the packaged Next server and the model binaries were put.
 *
 * Unpackaged, it looks in the build directory the desktop build writes, so
 * running `npm run desktop` after `npm run desktop:build` exercises the
 * SAME code path the installer will — the alternative, a separate dev
 * branch, is a path that only ever gets tested by customers.
 */
function resourcePath(...parts) {
  return isDev
    ? path.join(__dirname, "..", "dist-desktop", ...parts)
    : path.join(process.resourcesPath, "app", "dist-desktop", ...parts);
}

/* ── The Next server ─────────────────────────────────────────────────── */

/**
 * Starts the application server as a child process.
 *
 * ELECTRON_RUN_AS_NODE makes Electron's own binary behave as Node, so the
 * installer does not have to ship a second Node runtime, and the customer
 * does not have to have one installed.
 */
function startServer(port, env) {
  const entry = resourcePath("server", "server.js");
  if (!fs.existsSync(entry)) {
    // In a packaged app this means the installer was built wrong. Say so,
    // rather than falling through to a developer fallback that cannot
    // work on a customer's machine and leaves an empty window.
    if (!isDev) throw new Error(`El servidor no está en la instalación: ${entry}`);
    // Unpackaged, before `npm run desktop:build` has run.
    return spawn("npx", ["next", "start", "-p", String(port)], {
      cwd: path.join(__dirname, ".."),
      env,
      stdio: ["ignore", "pipe", "pipe"],
    });
  }
  return spawn(process.execPath, [entry], {
    cwd: resourcePath("server"),
    env: { ...env, ELECTRON_RUN_AS_NODE: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
}

/**
 * Starts a model server if its binary and model were installed.
 *
 * Deliberately optional. The models are a multi-gigabyte download that
 * happens after installation, so the app has to be able to open without
 * them and say what is missing — an installer that refuses to launch until
 * 5 GB has arrived is an installer people give up on.
 */
/**
 * Cada motor en su carpeta, nunca en una común.
 *
 * llama.cpp y whisper.cpp publican cada uno sus propias ggml.dll,
 * ggml-base.dll y ggml-cpu-*.dll, con el mismo nombre y distinta
 * versión. Al descomprimir los dos en el mismo sitio, unas pisaron a
 * las otras y llama-server.exe murió al instante con 0xC0000139
 * (ENTRYPOINT_NOT_FOUND): cargaba la DLL del otro proyecto.
 *
 * El síntoma en la aplicación era "Internal server error" inmediato al
 * generar, sin más pista. Windows busca las DLL primero junto al
 * ejecutable, así que separarlos basta.
 */
function sidecarPath(folder, name) {
  const exe = process.platform === "win32" ? `${name}.exe` : name;
  for (const candidate of [resourcePath("bin", folder, exe), resourcePath("bin", exe)]) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

function startSidecar(folder, name, args) {
  const exe = sidecarPath(folder, name);
  if (!exe) {
    // Antes esto devolvía null en silencio. Si el binario no venía en el
    // instalador, la aplicación abría igual y el único síntoma era un
    // "Internal server error" al generar, sin pista de por qué.
    log(`FALTA el binario ${name} en`, resourcePath("bin", folder));
    return null;
  }
  log(`lanzando ${name}:`, exe, args.join(" "));
  // cwd junto al ejecutable: refuerza que las DLL que cargue sean las
  // suyas y no las del otro motor.
  // DLL de CUDA compartidas entre llama y whisper (ver desktop-release.yml).
  const comun = path.join(path.dirname(path.dirname(exe)), "cuda-comun");
  const env = { ...process.env };
  if (fs.existsSync(comun)) {
    const k = Object.keys(env).find((x) => x.toUpperCase() === "PATH") || "PATH";
    env[k] = comun + path.delimiter + (env[k] || "");
  }
  const child = spawn(exe, args, { cwd: path.dirname(exe), env, stdio: ["ignore", "pipe", "pipe"] });
  pipeToLog(child, name);
  child.on("error", (err) => log(`ERROR al lanzar ${name}:`, String(err)));
  child.on("exit", (code, signal) => {
    log(`${name} terminó`, `código=${code}`, `señal=${signal}`);
    // Fuera de la lista: al cerrar se matan por número de proceso, y el de uno
    // ya terminado puede ser ahora de otro programa.
    const i = sidecars.indexOf(child);
    if (i >= 0) sidecars.splice(i, 1);
  });
  sidecars.push(child);
  return child;
}

function modelFile(file) {
  const p = path.join(dataDir, "models", file);
  return fs.existsSync(p) ? p : null;
}

/**
 * Lanza los motores que tengan su modelo ya descargado.
 *
 * Devuelve true cuando ya no queda nada por lanzar. Se llama al arrancar
 * y luego cada pocos segundos, porque los modelos se descargan DESPUÉS
 * de abrir la aplicación: mirarlo solo una vez al principio significaba
 * que en la primera sesión no se lanzaba ningún motor, y el usuario se
 * encontraba el panel entero sin nada detrás.
 */

/* ── Cómo se arranca el motor de texto ───────────────────────────────
 *
 * Cuatro decisiones, y las cuatro salen de lo que pasó en el ordenador
 * del primer usuario: los hallazgos tardaban 4-5 minutos y la conclusión
 * no llegaba nunca.
 *
 * 1. Sin razonamiento. Qwen3 "piensa" en voz alta antes de contestar, y
 *    en llama.cpp eso viene activado y sin límite. En la nube son
 *    segundos; en la CPU de un portátil son cientos de tokens antes de
 *    la primera palabra útil, en cada llamada. Para redactar un informe
 *    a partir de hallazgos ya dictados no aporta nada.
 *
 * 2. Hilos de generación ≈ 8, no todos. Generar es un problema de ancho
 *    de banda de memoria, no de cálculo: pasado cierto número de hilos
 *    no va más rápido, y en los Intel con núcleos de eficiencia va MÁS
 *    LENTO, porque el trabajo se reparte a partes iguales y los núcleos
 *    lentos marcan el ritmo. Se usaban 30.
 *
 * 3. Hilos de lote aparte (-tb). Leer el prompt sí es cálculo puro y sí
 *    aprovecha más núcleos. llama.cpp permite separar las dos cosas.
 *
 * 4. Una petición cada vez (-np 1). Por defecto abría 4 huecos y
 *    repartía la CPU entre peticiones simultáneas: cuatro informes
 *    lentos en vez de uno rápido. Un radiólogo genera de uno en uno.
 *
 * Solo se pasa lo que el binario anuncia en su --help. Una opción que
 * una versión no conozca haría que el motor no arrancase, y eso es
 * exactamente el fallo que hay que evitar a toda costa.
 */
function llamaOptionalArgs(exe) {
  const logical = require("os").cpus().length || 4;
  const genThreads = Math.min(8, Math.max(2, Math.floor(logical / 2)));
  const batchThreads = Math.min(16, Math.max(2, Math.floor(logical / 2)));

  let help = "";
  try {
    const r = require("child_process").spawnSync(exe, ["--help"], {
      cwd: path.dirname(exe), encoding: "utf8", timeout: 15000, windowsHide: true,
    });
    help = `${r.stdout || ""}\n${r.stderr || ""}`;
  } catch { /* sin ayuda: solo lo imprescindible */ }
  const has = (flag) => help.includes(flag);

  const args = ["-t", String(genThreads)];
  if (has("--threads-batch")) args.push("-tb", String(batchThreads));
  if (has("--parallel")) args.push("-np", "1");
  if (has("--cache-reuse")) args.push("--cache-reuse", "256");
  if (has("--reasoning-budget")) args.push("--reasoning-budget", "0");
  // --reasoning on|off es la forma actual; en versiones anteriores no
  // existe y basta con el presupuesto a cero.
  //
  // Se reconoce por la pista de valor y no por la abreviatura: llama.cpp
  // rellena la abreviatura con espacios hasta 7 caracteres, así que la
  // línea real es "-rea,  --reasoning [on|off|auto]", con DOS espacios.
  // Buscar el texto con uno no lo encontraría nunca.
  if (/--reasoning \[on\|off/.test(help)) args.push("--reasoning", "off");

  log("motor de texto:", `${logical} hilos lógicos →`, args.join(" "),
    help ? "" : "(no se pudo leer --help: opciones mínimas)");
  return args;
}

const started = new Set();

/**
 * Memoria de la gráfica NVIDIA en MiB (0 si no hay o no se puede leer).
 * nvidia-smi viene con el controlador.
 */
function memoriaGrafica() {
  if (process.platform !== "win32") return 0;
  const cands = [
    path.join(process.env.SystemRoot || "C:\\Windows", "System32", "nvidia-smi.exe"),
    path.join(process.env.ProgramFiles || "C:\\Program Files", "NVIDIA Corporation", "NVSMI", "nvidia-smi.exe"),
  ];
  for (const exe of cands) {
    if (!fs.existsSync(exe)) continue;
    try {
      const r = require("child_process").spawnSync(exe, ["--query-gpu=memory.total", "--format=csv,noheader,nounits"], { encoding: "utf8", timeout: 8000, windowsHide: true });
      const mib = Math.max(0, ...String(r.stdout || "").split(/\r?\n/).map((x) => parseInt(x, 10)).filter(Number.isFinite));
      if (mib > 0) return mib;
    } catch { /* sin nvidia-smi: se trata como sin gráfica grande */ }
  }
  return 0;
}

/**
 * Nivel del equipo: con ≥14 GB de gráfica, el modelo de 27B; si no, el
 * de 9B. RADIOGENAI_NIVEL=9b|27b en el entorno lo fuerza (para probar).
 * Debe coincidir con FICHEROS_NIVEL de model-sources.ts.
 */
const NIVEL = (() => {
  if (process.env.RADIOGENAI_NIVEL === "9b" || process.env.RADIOGENAI_NIVEL === "27b") return process.env.RADIOGENAI_NIVEL;
  // Evaluado: el 27B ajustado apenas mejora al 9B ajustado, es 3–4 veces más
  // lento y pesa 14,8 GB. Todos los equipos usan el 9B ajustado. El 27B
  // sigue disponible forzándolo con RADIOGENAI_NIVEL=27b.
  log(`memoria de gráfica: ${memoriaGrafica()} MiB`);
  return "9b";
})();
const REPORT_MODEL = NIVEL === "27b" ? "radiogenia-report-27b.gguf" : "radiogenia-report-9b.gguf";
/**
 * El ajuste fino con casos reales: un adaptador LoRA sobre el modelo base.
 * No se descarga de ningún sitio: quien lo tenga lo copia en la carpeta de
 * modelos (se entrenó con casos clínicos y no se publica). Si está, el
 * motor lo carga y la app le pregunta con el prompt con el que se entrenó.
 */
const ADAPTADOR = NIVEL === "27b" ? "radiogenia-ajuste-27b.gguf" : "radiogenia-ajuste-4.gguf";
// El de la versión anterior sirve hasta que se descarga el nuevo.
const ADAPTADOR_ANTERIOR = "radiogenia-ajuste-2.gguf";
function adaptadorPresente() { return modelFile(ADAPTADOR) || (NIVEL === "9b" ? modelFile(ADAPTADOR_ANTERIOR) : null); }

/**
 * ¿Hay una gráfica NVIDIA utilizable? El controlador instala nvcuda.dll
 * en System32; sin él, los binarios CUDA no pueden ni arrancar.
 */
function hayNvidia() {
  if (process.platform !== "win32") return false;
  const sys = process.env.SystemRoot || "C:\\Windows";
  return fs.existsSync(path.join(sys, "System32", "nvcuda.dll"));
}

/**
 * Lanza un motor en la gráfica si se puede y, si muere al arrancar
 * (controlador viejo, poca memoria de vídeo), lo relanza en la CPU. El
 * instalador lleva las dos versiones: la de CPU es la red de seguridad
 * para los ordenadores sin NVIDIA o con una que no da.
 */
function startConGpu(name, carpetaGpu, carpetaCpu, argsGpuFn, argsCpuFn, alCambiar = () => {}) {
  // Funciones y no listas: construir los argumentos lee el --help del
  // binario, y no tiene sentido leerlo (ni dejar en el registro que no se
  // pudo) para la versión que no se va a lanzar.
  const argsCpu = () => argsCpuFn();
  const enCpu = () => vigilar(name, () => startSidecar(carpetaCpu, name, argsCpu()), alCambiar);
  if (!hayNvidia() || !sidecarPath(carpetaGpu, name)) {
    log(`${name}: en CPU`, hayNvidia() ? "(no hay versión CUDA en el instalador)" : "(no hay gráfica NVIDIA)");
    enCpu();
    return;
  }
  vigilar(name, () => startSidecar(carpetaGpu, name, argsGpuFn()), alCambiar, (code) => {
    log(`${name}: la versión de gráfica terminó al arrancar (código ${code}); paso a CPU`);
    enCpu();
  });
}

/**
 * Mantiene vivo un motor. Si muere a mitad de la jornada (la gráfica se queda
 * sin memoria, el equipo vuelve de suspensión) se vuelve a lanzar: antes
 * todos los botones fallaban hasta cerrar y abrir la aplicación. Con un
 * tope, para no quedarse en un bucle con un motor que no puede funcionar.
 */
function vigilar(name, lanzar, alCambiar, alFallarElArranque) {
  let caidas = 0;
  const arrancar = () => {
    const t0 = Date.now();
    const child = lanzar();
    alCambiar(child);
    child?.on("exit", (code) => {
      if (parando || child.reinicioVoluntario) return;
      const vivio = Date.now() - t0;
      if (vivio < 90_000 && alFallarElArranque) { alFallarElArranque(code); return; }
      caidas = vivio > 10 * 60_000 ? 1 : caidas + 1;
      if (caidas > 3) { log(`${name}: se ha caído ${caidas} veces seguidas; no lo relanzo`); return; }
      log(`${name}: se ha caído (código ${code}); lo relanzo`);
      setTimeout(() => { if (!parando) arrancar(); }, 2000 * caidas);
    });
  };
  arrancar();
}

/**
 * Transcribe una grabación de prueba (11 s, «…ask what you can do for your
 * country») y devuelve los milisegundos, o null si no la entiende.
 */
async function probarVoz(port, plazoMs) {
  const url = `http://127.0.0.1:${port}`;
  const pedir = async () => {
    const f = new FormData();
    f.append("file", new Blob([fs.readFileSync(path.join(__dirname, "resources", "prueba-voz.wav"))], { type: "audio/wav" }), "prueba.wav");
    f.append("response_format", "text");
    f.append("temperature", "0");
    f.append("language", "en");
    const t0 = Date.now();
    const r = await fetch(`${url}/inference`, { method: "POST", body: f, signal: AbortSignal.timeout(plazoMs) });
    const texto = await r.text();
    if (!r.ok || !/country/i.test(texto)) { log(`whisper-server: prueba fallida (HTTP ${r.status}):`, texto.trim().slice(0, 120)); return null; }
    return Date.now() - t0;
  };
  try {
    const fin = Date.now() + 120_000;
    for (;;) {
      if (await fetch(`${url}/health`, { signal: AbortSignal.timeout(2000) }).then((r) => r.ok, () => false)) break;
      if (parando || Date.now() > fin) { log("whisper-server: no llegó a estar listo"); return null; }
      await new Promise((r) => setTimeout(r, 1000));
    }
    return await pedir();
  } catch (err) { log("whisper-server: prueba fallida:", String(err)); return null; }
}

/**
 * El motor de voz, en la gráfica solo si allí transcribe de verdad. Que
 * arranque no basta: con algunas tarjetas responde vacío, con signos sueltos
 * o no responde, y desde fuera era un dictado que no hacía nada. Ante
 * cualquier fallo, a la CPU.
 */
function arrancarVoz(port, args) {
  let enCpu = false;
  const cpu = () => {
    if (enCpu || parando) return;
    enCpu = true;
    vigilar("whisper-server", () => startSidecar("whisper", "whisper-server", args), () => {});
    void probarVoz(port, 180_000).then((ms) => log(ms === null ? "voz: NO transcribe en el procesador" : `voz lista en procesador: ${ms} ms`));
  };
  // Con el 27B la gráfica queda llena.
  const gpu = NIVEL !== "27b" && hayNvidia() && sidecarPath("whisper-cuda", "whisper-server")
    ? startSidecar("whisper-cuda", "whisper-server", args) : null;
  if (!gpu) { log("whisper-server: en CPU"); cpu(); return; }
  let vivo = true;
  const alTerminar = () => {
    if (!vivo) return;
    vivo = false;
    if (!parando) { log("whisper-server: la versión de gráfica ya no está; paso a CPU"); cpu(); }
  };
  gpu.on("exit", alTerminar);
  gpu.on("error", alTerminar);
  void probarVoz(port, 30_000).then((ms) => {
    if (!vivo || parando) return;
    if (ms === null) { log("whisper-server: en la gráfica no transcribe; lo cierro"); gpu.kill(); }
    else log(`voz lista en gráfica: ${ms} ms`);
  });
}

function startModels(llmPort, whisperPort) {
  const llm = started.has("llm") ? null : modelFile(REPORT_MODEL);
  if (llm) {
    started.add("llm");
    // Los modelos de versiones anteriores (4B y 8B) ya no se usan.
    // El 27B ya no se usa por defecto: si quedó de la versión anterior, se
    // liberan sus 15 GB (salvo que se haya forzado con RADIOGENAI_NIVEL).
    const viejos27 = NIVEL === "9b" && !process.env.RADIOGENAI_NIVEL ? ["radiogenia-report-27b.gguf", "radiogenia-ajuste-27b.gguf"] : [];
    for (const nombre of ["radiogenia-report.gguf", "radiogenia-report-8b.gguf", "radiogenia-ajuste.gguf", "radiogenia-voice.bin", ...(NIVEL === "9b" && modelFile(ADAPTADOR) ? [ADAPTADOR_ANTERIOR] : []), ...viejos27]) {
      try {
        const viejo = path.join(path.dirname(llm), nombre);
        if (fs.existsSync(viejo)) { fs.unlinkSync(viejo); log("borrado el modelo anterior:", viejo); }
      } catch (err) { log("no se pudo borrar el modelo anterior:", String(err)); }
    }
    log(`nivel del equipo: ${NIVEL} (modelo ${REPORT_MODEL})`);
    const lora = adaptadorPresente();
    log(lora ? `modelo ajustado: ${lora}` : "sin modelo ajustado (se usa el base)");
    const base = ["-m", llm, "--port", String(llmPort), "--host", "127.0.0.1", ...(lora ? ["--lora", lora] : [])];
    // En CPU, 16.384 de contexto: el peor prompt de las 200 plantillas
    // necesita ≈ 9.800 tokens. En la gráfica, 8.192 y todas las capas
    // dentro (-ngl 99): un modelo de 9B ocupa ≈ 6,2 GB y su caché a 16.384
    // otros ≈ 2 GB, que en una tarjeta de 8 GB no caben con lo que ya
    // usa Windows. Los prompts de la versión local son cortos (la
    // colocación y la conclusión piden solo números), así que 8.192 sobra.
    llmAjuste = lora || null;
    startConGpu("llama-server", "llama-cuda", "llama",
      // El 27B (≈13 GB) llena casi una gráfica de 16 GB: contexto 4.096,
      // que sobra para los prompts de la versión local.
      () => {
        // El 27B (14,8 GB) no cabe entero con holgura en una gráfica de 16 GB.
        // Si el motor sabe ajustarse solo a la memoria (--fit), que lo haga;
        // si no, casi todas las capas a la gráfica y el resto a la CPU.
        const exe = sidecarPath("llama-cuda", "llama-server");
        if (NIVEL !== "27b") return [...base, "-c", "8192", "-ngl", "99", ...llamaOptionalArgs(exe)];
        const ayuda = (() => { try { return require("child_process").spawnSync(exe, ["--help"], { encoding: "utf8", timeout: 10000, windowsHide: true }).stdout || ""; } catch { return ""; } })();
        return [...base, "-c", "4096", ...(/--fit\b/.test(ayuda) ? ["--fit", "on"] : ["-ngl", "56"]), ...llamaOptionalArgs(exe)];
      },
      () => [...base, "-c", "16384", ...llamaOptionalArgs(sidecarPath("llama", "llama-server"))],
      (proceso) => { llmProceso = proceso; });
  }
  const whisper = started.has("voz") ? null : modelFile("radiogenia-voice-q5.bin");
  if (whisper) {
    started.add("voz");
    // Por defecto usa 4 hilos aunque haya más núcleos.
    const hilos = Math.min(8, Math.max(4, Math.floor(require("os").cpus().length / 2)));
    const args = ["-m", whisper, "--port", String(whisperPort), "--host", "127.0.0.1", "-l", "auto", "-t", String(hilos)];
    arrancarVoz(whisperPort, args);
  }
  return started.has("llm") && started.has("voz");
}

let llmProceso = null;
/** El adaptador con el que arrancó el motor de texto (null: el base). */
let llmAjuste = null;

function watchForModels(llmPort, whisperPort) {
  if (!startModels(llmPort, whisperPort)) {
    const timer = setInterval(() => {
      if (startModels(llmPort, whisperPort)) clearInterval(timer);
    }, 4000);
    timer.unref?.();
  }
  // El ajuste puede llegar después (se descarga en segundo plano en una
  // instalación que ya tenía los modelos). El motor solo carga el
  // adaptador al arrancar: cuando aparece, se reinicia el de texto.
  const vigilaAjuste = setInterval(() => {
    const nuevo = adaptadorPresente();
    if (!started.has("llm") || !nuevo || nuevo === llmAjuste) return;
    log("ha llegado el modelo ajustado: reinicio el motor de texto para cargarlo");
    // Reinicio voluntario: no es un fallo de la gráfica ni una caída.
    if (llmProceso) llmProceso.reinicioVoluntario = true;
    try { llmProceso?.kill(); } catch { /* ya no estaba */ }
    const i = sidecars.indexOf(llmProceso);
    if (i >= 0) sidecars.splice(i, 1);
    started.delete("llm");
    setTimeout(() => startModels(llmPort, whisperPort), 1500);
  }, 15000);
  vigilaAjuste.unref?.();
}

/* ── Waiting ─────────────────────────────────────────────────────────── */

/** Polls until the server answers, so the window never shows a dead page. */
async function waitForServer(url, timeoutMs = 60_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.status > 0) return true;
    } catch { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

/* ── The splash ──────────────────────────────────────────────────────── */

let splash = null;

/**
 * Shown immediately, before anything else exists.
 *
 * Between the double click and the first pixel of the application there
 * are several seconds — on a cold start with the models loading, closer
 * to half a minute. Half a minute of nothing after clicking an icon is,
 * to the person in front of it, an application that did not start.
 *
 * Frameless, not resizable and always on top, because it is a status
 * message and not a window anybody wants to manage.
 */
function openSplash() {
  splash = new BrowserWindow({
    width: 340, height: 260,
    frame: false, resizable: false, movable: true,
    alwaysOnTop: true, skipTaskbar: false, show: false,
    backgroundColor: "#121619",
    title: "splash",
    icon: path.join(__dirname, "resources", "icon.png"),
    webPreferences: { nodeIntegration: false, contextIsolation: true },
  });
  splash.loadFile(path.join(__dirname, "splash.html"));
  splash.once("ready-to-show", () => splash?.show());
  splash.on("closed", () => { splash = null; });
}

/**
 * The one line of status the splash shows.
 *
 * Written straight into the element. The first attempt went through the
 * window title, which looked tidy and does nothing: setTitle changes
 * the title the operating system draws, not document.title inside the
 * page, so the observer never fired and the message would have read
 * "Iniciando…" for the whole startup.
 */
function splashSays(text) {
  const js = `(() => { const e = document.getElementById("status");
    if (e) e.textContent = ${JSON.stringify(text)}; })()`;
  splash?.webContents.executeJavaScript(js).catch(() => { /* already closed */ });
}

function closeSplash() {
  try { splash?.destroy(); } catch { /* already gone */ }
  splash = null;
}

/* ── The window ──────────────────────────────────────────────────────── */

/**
 * Nada sale de la ventana que no vaya a esta máquina.
 *
 * El guardián del servidor sustituye fetch en Node, pero eso no cubre
 * lo que pide el NAVEGADOR: una petición o un WebSocket desde la página
 * se lo salta entero. Y ahí estaba el fallo que más vergüenza da de
 * todo esto — el botón del micrófono abría un WebSocket a un servicio
 * externo y mandaba fuera la voz del radiólogo.
 *
 * Esto lo impide en la capa de red de Electron, que no depende de que
 * ningún programador se acuerde de poner una condición: cubre fetch,
 * XHR, WebSocket, imágenes y cualquier cosa que la página intente.
 *
 * La descarga de los modelos del primer arranque la hace el servidor,
 * no la ventana, así que no necesita excepción aquí.
 */
function blindarRed(session) {
  const permitido = (url) => {
    try {
      const u = new URL(url);
      if (u.protocol === "devtools:" || u.protocol === "blob:" || u.protocol === "data:") return true;
      if (u.protocol === "file:") return true;
      return u.hostname === "127.0.0.1" || u.hostname === "localhost"
        || u.hostname === "::1" || /^127\./.test(u.hostname);
    } catch {
      return true;   // una URL que no se puede leer no va a ninguna parte
    }
  };
  session.webRequest.onBeforeRequest((detalles, cb) => {
    if (permitido(detalles.url)) return cb({});
    log("BLOQUEADA petición de la ventana a", detalles.url.slice(0, 120));
    cb({ cancel: true });
  });
}

function createWindow(url) {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1024,
    backgroundColor: "#121619",
    title: "Radiogenia",
    icon: path.join(__dirname, "resources", "icon.png"),
    show: false,
    webPreferences: {
      // The window only ever loads this machine's own server, and the page
      // needs no privileged API from the shell: dictation is the browser's
      // own microphone, everything else is an HTTP call to localhost.
      nodeIntegration: false,
      contextIsolation: true,
    },
  });

  blindarRed(win.webContents.session);

  win.once("ready-to-show", () => {
    win.show();
    // Only now: closing it when the window is merely created would show
    // a blank frame for the time it takes to paint, which is the gap
    // the splash exists to cover.
    closeSplash();
  });
  win.loadURL(url);

  // Anything that is not this app opens in the real browser, not in a
  // window with no address bar where the user cannot see where they are.
  win.webContents.setWindowOpenHandler(({ url: target }) => {
    shell.openExternal(target);
    return { action: "deny" };
  });
  win.on("closed", () => { win = null; });
}

/* ── Lifecycle ───────────────────────────────────────────────────────── */

async function boot() {
  startLog();
  openSplash();
  const port = await freePort();
  const llmPort = await freePort();
  const whisperPort = await freePort();

  const env = {
    ...process.env,
    NODE_ENV: "production",
    // The switch itself. The build in CI also sets it, because Next inlines
    // process.env into the middleware bundle when it builds.
    RADIOGENAI_LOCAL: "1",
    PORT: String(port),
    HOSTNAME: "127.0.0.1",
    ENCRYPTION_KEY: encryptionKey(),
    RADIOGENAI_LOCAL_STORE: path.join(dataDir, "radiogenia.json"),
    RADIOGENAI_LOCAL_LICENSE: path.join(dataDir, "license"),
    // La licencia que trae el instalador (6 meses desde el primer uso).
    RADIOGENAI_LICENCIA_INICIAL: resourcePath("server", "licencia-inicial.txt"),
    // The same folder the launcher looks in for the model files, so the
    // setup screen downloads them where they will actually be found.
    RADIOGENAI_MODELS_DIR: path.join(dataDir, "models"),
    // Para que la pantalla de diagnóstico pueda enseñar el registro y
    // decir dónde buscó los binarios.
    RADIOGENAI_LOG: logFile,
    RADIOGENAI_BIN_DIR: resourcePath("bin"),
    OLLAMA_URL: `http://127.0.0.1:${llmPort}`,
    RADIOGENAI_LOCAL_WHISPER_URL: `http://127.0.0.1:${whisperPort}`,
    // El modelo ajustado con casos reales se entrenó con el prompt compacto
    // de conclusión: hay que preguntarle igual.
    RADIOGENAI_MODELO_AJUSTADO: adaptadorPresente() ? "1" : "0",
    RADIOGENAI_NIVEL: NIVEL,
  };

  splashSays("Arrancando los modelos…");
  watchForModels(llmPort, whisperPort);

  splashSays("Preparando el espacio de trabajo…");
  serverProcess = startServer(port, env);
  let serverLog = "";
  const keep = (chunk) => { serverLog = (serverLog + chunk).slice(-4000); };
  serverProcess.stdout?.on("data", keep);
  serverProcess.stderr?.on("data", keep);
  pipeToLog(serverProcess, "servidor");
  serverProcess.on("exit", (code) => log("servidor terminó código=", String(code)));
  log("puertos: app", port, "· texto", llmPort, "· voz", whisperPort);

  // Straight to the workspace, not to the landing page. On this machine
  // there is nothing to sign up for and nobody to log in as, and a window
  // offering "Iniciar sesión" to someone who already paid and installed
  // the thing is simply wrong. The server sends them to the activation
  // screen instead if the licence is missing.
  const url = `http://127.0.0.1:${port}`;
  if (!(await waitForServer(url))) {
    closeSplash();
    dialog.showErrorBox(
      "Radiogenia no pudo iniciarse",
      `El servidor local no respondió.\n\n${serverLog.slice(-1500)}`,
    );
    app.quit();
    return;
  }
  splashSays("Casi listo…");
  createWindow(`${url}/dashboard`);
  // Lo que falte y no bloquee (el modelo ajustado, si la licencia trae su
  // clave), en segundo plano. Si ya está todo, no hace nada.
  fetch(`${url}/api/local/models`, { method: "POST" }).catch(() => {});
}

/**
 * Stops the server and the two model servers when the window closes.
 *
 * On Windows `child.kill()` kills only the process we spawned, not what
 * it spawned in turn — and the model server is exactly that, a launcher
 * holding gigabytes of weights. Closing the application would leave 3 GB
 * resident with no window to close, until the machine is restarted.
 * `taskkill /T` takes the whole tree, which is the only thing that
 * actually frees the memory there.
 */
let parando = false;
function stopChildren() {
  parando = true;
  const children = [serverProcess, ...sidecars];
  for (const child of children) {
    if (!child?.pid) continue;
    try {
      if (process.platform === "win32") {
        // /T the tree, /F because a model server busy with a request
        // does not stop politely. Detached and ignored: this runs during
        // shutdown, when there is nobody left to read its output.
        spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], {
          stdio: "ignore",
          detached: true,
          windowsHide: true,
        }).unref();
      } else {
        child.kill();
      }
    } catch { /* already gone */ }
  }
  serverProcess = null;
  sidecars.length = 0;
}

// One instance only: two copies would fight over the same JSON store and
// the second would overwrite the first's writes.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (win) { win.show(); win.focus(); }
  });
  // The .catch matters: an unhandled rejection in boot() leaves a running
  // process with no window and no message, which is the worst possible
  // failure for someone who just double-clicked an icon.
  app.whenReady().then(boot).catch((err) => {
    closeSplash();
    dialog.showErrorBox("Radiogenia no pudo iniciarse", String(err?.stack || err));
    app.quit();
  });
  app.on("window-all-closed", () => app.quit());
  // Both, because quitting can happen without the window closing first,
  // and a leaked llama-server holds gigabytes of memory.
  app.on("before-quit", stopChildren);
  process.on("exit", stopChildren);
}
