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
// Segundo nivel: signos propios de cada técnica cuando el texto no la nombra.
const R2 = [
  ["RM", /(hiperinten|hipointen|hyperinten|hypointen|hiperintens|hipointens|restricci[oó]n|restricted diffusion|secuencia|sequence|gadolin|susceptibilidad|susceptibility|realce tras contraste paramagn)/i],
  ["TC", /(hipodens|hiperdens|hypodens|hyperdens|isodens|unidades hounsfield|\bUH\b|\bHU\b|attenuation|atenuaci[oó]n|ventana [oó]sea|contraste yodado|fase portal|portal venous phase|arterial phase|fase arterial)/i],
  ["Ecografía", /(ecog[eé]nic|anecoic|anec[oó]ic|echogenic|anechoic|sombra ac[uú]stica|acoustic shadow|vascularizaci[oó]n doppler)/i],
  ["Radiografía", /(campos pulmonares|lung fields|silueta card|cardiac silhouette|senos costofr|costophrenic|opacidad|opacity|radiolucen|radiopac|cardiothoracic|cardiotor[aá]cic)/i],
];
const etiquetas = {};
const vistos = new Set(), n = {}; let total = 0;
for (const x of ls) {
  const u = x.messages.find((m) => m.role === "user")?.content || "";
  const clave = (u.split("HALLAZGOS:\n")[1] || u).slice(0, 400);
  if (vistos.has(clave)) continue;
  vistos.add(clave); total++;
  const t = x.messages.map((m) => m.role === "system" ? "" : m.content).join("\n");
  let k = (R.find(([, r]) => r.test(t)) || [null])[0], nivel = "explícita";
  if (!k) { k = (R2.find(([, r]) => r.test(t)) || ["No determinable"])[0]; nivel = "inferida"; }
  etiquetas[nivel] = (etiquetas[nivel] || 0) + 1;
  n[k] = (n[k] || 0) + 1;
}
console.log(JSON.stringify({ lineas: ls.length, informes_unicos: total, por_modalidad: n, segun: etiquetas }));
