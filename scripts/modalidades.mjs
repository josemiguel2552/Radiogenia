// Cuenta informes por modalidad (TC, RM, radiografía, ecografía...) en un JSONL de chat.
// Solo imprime cifras. Uso: node modalidades.mjs fichero.jsonl [limite_lineas]
import fs from "fs";
const [f, lim] = process.argv.slice(2);
let ls = fs.readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
if (lim) ls = ls.slice(0, Number(lim));
const R = [
  ["PET-TC", /\bPET\b/i],
  ["TC", /\b(TC|TAC|CT|tomograf[ií]a|computed tomography|angio-?TC|CTA|tomografia)\b/i],
  ["RM", /\b(RM|RMN|MRI|MR|resonancia|magnetic resonance|resson[aâ]ncia|T1|T2|FLAIR|difusi[oó]n|diffusion)\b/i],
  ["Mamografía", /\b(mamograf|mammogra|BI-?RADS|tomos[ií]ntesis)/i],
  ["Ecografía", /\b(ecograf|ultrasound|ultrasonido|ecogr|sonograph|doppler|ecogénic|hipoecog|hyperechoic|hypoechoic)/i],
  ["Radiografía", /\b(radiograf|x-?ray|rx\b|chest film|PA and lateral|proyecci[oó]n|AP view|lateral view|portable)/i],
];
const vistos = new Set(), n = {}; let total = 0;
for (const x of ls) {
  const u = x.messages.find((m) => m.role === "user")?.content || "";
  const clave = (u.split("HALLAZGOS:\n")[1] || u).slice(0, 400);
  if (vistos.has(clave)) continue;
  vistos.add(clave); total++;
  const t = x.messages.map((m) => m.role === "system" ? "" : m.content).join("\n");
  const k = (R.find(([, r]) => r.test(t)) || ["No determinable"])[0];
  n[k] = (n[k] || 0) + 1;
}
console.log(JSON.stringify({ lineas: ls.length, informes_unicos: total, por_modalidad: n }));
