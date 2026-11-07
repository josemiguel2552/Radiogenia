/**
 * Which local model can write your conclusion?
 *
 * Run this BEFORE building any desktop app. It answers the one question the
 * whole offline plan rests on — how much worse is a small local model at the
 * conclusion — with a number instead of an argument, and it does so with
 * code this repository already has:
 *
 *   · buildConclusionPrompt  the exact prompt production sends, not a copy
 *   · detectDiagnoses        the shipped detector for invented diagnoses,
 *                            inferences and recommendations
 *   · checkFindingsCoherence the shipped coherence check
 *
 * A model is scored the way the product scores itself. That matters: a
 * generic benchmark would tell you which model writes nicer Spanish, which
 * is not the question. The question is which model breaks the rules least.
 *
 * ── Running it ───────────────────────────────────────────────────────────
 *
 *   ollama serve                       # in another terminal
 *   ollama pull qwen3:4b               # and whichever else you want to try
 *
 *   npx tsx scripts/local-model-eval.ts \
 *     --cases cases.json \
 *     --models qwen3:4b,llama3.1:8b,gemma3:4b
 *
 * `cases.json` is an array of { findings, clinicalInfo, reference? } — the
 * reference being the conclusion the radiologist actually signed, if you
 * have it. Export it from your own corrections; 30 cases is enough to see
 * the shape, 100 to trust it.
 *
 * Add --cloud to include your current provider as the baseline, so the
 * table says "worse than today by this much" rather than just a raw score.
 */

import { readFileSync } from "fs";
import { buildConclusionPrompt } from "../src/lib/prompts";
import { detectDiagnoses } from "../src/lib/diagnosis-detect";
import { checkFindingsCoherence } from "../src/lib/findings-coherence";
import { generateAI } from "../src/lib/ai-provider";
import type { ConclusionStyle, OutputLanguage } from "../src/lib/types";

interface Case {
  findings: string;
  clinicalInfo?: string;
  /** What the radiologist signed, if you have it. */
  reference?: string;
}

interface Score {
  model: string;
  cases: number;
  /** Conclusions with at least one rule broken. The headline number. */
  dirty: number;
  diagnoses: number;
  interpretations: number;
  recommendations: number;
  coherence: number;
  /** Seconds per conclusion, and tokens per second if the length is known. */
  meanSeconds: number;
  meanChars: number;
  failures: number;
}

function arg(name: string, fallback = ""): string {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
}

const CASES_PATH = arg("cases", "cases.json");
const MODELS = arg("models", "qwen3:4b").split(",").map((m) => m.trim()).filter(Boolean);
const BASE_URL = arg("ollama", "http://localhost:11434");
const LANG = (arg("lang", "es") as OutputLanguage);
const STYLE = (arg("style", "detailed") as ConclusionStyle);
const LIMIT = Number(arg("limit", "0")) || Infinity;

async function runModel(model: string, cases: Case[]): Promise<Score> {
  const s: Score = {
    model, cases: cases.length, dirty: 0, diagnoses: 0, interpretations: 0,
    recommendations: 0, coherence: 0, meanSeconds: 0, meanChars: 0, failures: 0,
  };
  let totalMs = 0;
  let totalChars = 0;

  for (const [i, c] of cases.entries()) {
    const { system, user } = buildConclusionPrompt({
      findingsText: c.findings,
      clinicalInfo: c.clinicalInfo || "",
      outputLanguage: LANG,
      conclusionStyle: STYLE,
    });

    const started = Date.now();
    let text = "";
    try {
      text = await generateAI({
        provider: "custom",
        modelName: model,
        apiKey: "local",
        customBaseUrl: BASE_URL,
        system,
        user,
        maxTokens: 1024,
      });
    } catch {
      s.failures += 1;
      process.stdout.write("!");
      continue;
    }
    totalMs += Date.now() - started;
    totalChars += text.length;

    // Scored by the product's own rules, not by a generic benchmark.
    const hits = detectDiagnoses(text, c.findings);
    const coherence = checkFindingsCoherence(text, LANG);
    const d = hits.filter((h) => h.type === "diagnosis").length;
    const n = hits.filter((h) => h.type === "interpretation").length;
    const r = hits.filter((h) => h.type === "recommendation").length;
    s.diagnoses += d;
    s.interpretations += n;
    s.recommendations += r;
    s.coherence += coherence.length;
    if (d + n + r + coherence.length > 0) s.dirty += 1;

    process.stdout.write(d + n + r + coherence.length > 0 ? "x" : ".");
    if ((i + 1) % 50 === 0) process.stdout.write("\n");
  }

  const done = cases.length - s.failures;
  s.meanSeconds = done ? totalMs / done / 1000 : 0;
  s.meanChars = done ? totalChars / done : 0;
  return s;
}

async function main() {
  let cases: Case[];
  try {
    cases = JSON.parse(readFileSync(CASES_PATH, "utf8"));
  } catch {
    console.error(`No pude leer ${CASES_PATH}. Formato esperado:
  [ { "findings": "...", "clinicalInfo": "...", "reference": "..." }, ... ]`);
    process.exit(1);
  }
  if (!Array.isArray(cases) || cases.length === 0) {
    console.error("El fichero de casos está vacío.");
    process.exit(1);
  }
  cases = cases.slice(0, LIMIT);

  const { system } = buildConclusionPrompt({
    findingsText: "x", clinicalInfo: "y", outputLanguage: LANG, conclusionStyle: STYLE,
  });
  console.log(`Casos: ${cases.length}  ·  idioma: ${LANG}  ·  estilo: ${STYLE}`);
  console.log(`Prompt de sistema: ${system.length} caracteres ≈ ${Math.round(system.length / 3.6)} tokens`);
  console.log(`Ollama: ${BASE_URL}\n`);

  const scores: Score[] = [];
  for (const model of MODELS) {
    process.stdout.write(`${model.padEnd(22)} `);
    scores.push(await runModel(model, cases));
    process.stdout.write("\n");
  }

  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : "—");
  console.log("\n" + "".padEnd(96, "─"));
  console.log(
    "modelo".padEnd(22) + "limpias".padStart(9) + "diagnóst".padStart(10) +
    "inferen".padStart(9) + "recomend".padStart(10) + "incoher".padStart(9) +
    "seg/concl".padStart(11) + "car".padStart(7) + "fallos".padStart(8),
  );
  console.log("".padEnd(96, "─"));
  for (const s of scores) {
    const clean = s.cases - s.failures - s.dirty;
    console.log(
      s.model.padEnd(22) +
      `${clean}/${s.cases - s.failures} ${pct(clean, s.cases - s.failures)}`.padStart(9) +
      String(s.diagnoses).padStart(10) +
      String(s.interpretations).padStart(9) +
      String(s.recommendations).padStart(10) +
      String(s.coherence).padStart(9) +
      s.meanSeconds.toFixed(1).padStart(11) +
      String(Math.round(s.meanChars)).padStart(7) +
      String(s.failures).padStart(8),
    );
  }
  console.log("".padEnd(96, "─"));
  console.log(`
"limpias" es la cifra que importa: conclusiones sin ninguna regla rota.
Las columnas de en medio cuentan violaciones TOTALES, así que una sola
conclusión desastrosa puede inflarlas — mira siempre las dos cosas.

Un modelo con 90% de limpias y 8 s por conclusión es candidato. Uno con
60% no lo es, por rápido que sea: en esta tarea una inferencia inventada
no es un error de estilo.`);
}

main().catch((e) => { console.error(e); process.exit(1); });
