// Datos del ajuste 3. Uso:
//   node ajuste3-datos.mjs inspeccionar train.jsonl        → estructura enmascarada (sin texto clínico)
//   node ajuste3-datos.mjs generar train.jsonl salida.jsonl copias
import fs from "fs";
const [modo, ent, sal, copias] = process.argv.slice(2);
const L = fs.readFileSync(ent, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
const mascara = (t) => t.replace(/[a-záéíóúñüàèìòùçâêôãõ]/g, "x").replace(/\d{3,}/g, "N");
if (modo === "inspeccionar") {
  const tipos = {};
  for (const x of L) {
    const sys = x.messages.find((m) => m.role === "system")?.content || "";
    const k = sys.slice(0, 60);
    (tipos[k] ||= []).push(x);
  }
  for (const [k, xs] of Object.entries(tipos)) {
    console.log("\n==== TIPO (", xs.length, "ejemplos) sistema:", mascara(k));
    for (const x of xs.slice(0, 2)) for (const m of x.messages) if (m.role !== "system") console.log(`--- ${m.role}:\n${mascara(m.content).slice(0, 900)}`);
  }
  process.exit(0);
}
console.error("generar: se hace con src/lib/__tests__/ajuste3-datos.test.ts"); process.exit(1);
