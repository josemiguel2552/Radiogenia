// Genera informes sintéticos para el ajuste 4. Uso:
//   node ajuste4-generar.mjs encargos.jsonl salida.jsonl PARTE PARTES
// Necesita TOGETHER_API_KEY y AJUSTE4_MODELO. Solo imprime cifras.
import fs from "fs";

const [ent, sal, parte = "0", partes = "1"] = process.argv.slice(2);
const P = Number(parte), NP = Number(partes);
const MODELO = process.env.AJUSTE4_MODELO;
const CONC = Number(process.env.AJUSTE4_CONCURRENCIA || 12);
const encargos = fs.readFileSync(ent, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)).filter((e) => e.id % NP === P);
const hechos = new Set(fs.existsSync(sal) ? fs.readFileSync(sal, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l).id) : []);

const SISTEMA = `Eres un radiólogo experto que escribe informes SINTÉTICOS (inventados, sin datos de pacientes) para entrenar a un modelo que redacta conclusiones.
Devuelves SOLO un objeto JSON válido, sin texto alrededor, con esta forma:
{"hallazgos":[{"seccion":"<una de las secciones dadas, copiada exactamente>","texto":"<una frase de hallazgo>"}],
 "conclusion":[{"grupo":[<índices 0-based de los hallazgos que resume>],"texto":"<punto de la conclusión>"}]}
Reglas de los hallazgos:
- Cada hallazgo es UNA frase completa y realista, como las dicta un radiólogo, con localización precisa y, cuando proceda, medidas en mm y comparación con el estudio previo.
- Incluye algunas frases de normalidad ("Sin alteraciones en ...") si es natural, pero la mayoría deben ser hallazgos patológicos.
- Varía estilos: frases breves y largas, abreviaturas habituales, distintos grados de certeza.
Reglas de la conclusión (son las que debe aprender el modelo):
- Empieza por lo más grave o urgente. Ningún hallazgo grave (masa, metástasis, adenopatías patológicas, embolia, disección, hemorragia, fractura, obstrucción, perforación, absceso, isquemia, neumotórax...) puede faltar.
- Agrupa en un punto lo que es un mismo proceso o de la misma naturaleza; lo independiente va aparte.
- Omite lo incidental sin consecuencia clínica salvo que no haya nada más. Nunca incluyas frases de normalidad.
- De 1 a 4 puntos breves (5 como máximo en informes muy largos).
- Usa SOLO la información de los hallazgos del grupo: ninguna negativa, diagnóstico, causa, probabilidad, recomendación ni escala que no esté escrita. Conserva exactamente medidas, lados y órganos. No mezcles hallazgos de órganos o lados distintos en una misma frase si eso cambia su significado.
- Cada número de "grupo" se refiere a la posición del hallazgo en la lista (0 = el primero).`;

function usuario(e) {
  const lengua = e.idioma === "es" ? "español" : "inglés";
  return `Plantilla: ${e.plantilla} (${e.tecnica}, ${e.region}).
Secciones disponibles (usa exactamente estos nombres): ${e.secciones.map((s) => `"${s}"`).join(", ")}.
Idioma del informe: ${lengua}.
Número de hallazgos: ${e.hallazgos}.
Foco de este caso: ${e.focoTexto}
Escribe el JSON.`;
}

let mostrado = 0;
async function pedir(e, intento = 0) {
  try {
    const r = await fetch("https://api.together.xyz/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.TOGETHER_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({ model: MODELO, temperature: 0.9, max_tokens: 3000, response_format: { type: "json_object" },
        messages: [{ role: "system", content: SISTEMA }, { role: "user", content: usuario(e) }] }),
    });
    if (r.status === 429 || r.status >= 500) throw new Error("reintentar " + r.status);
    const j = await r.json();
    if (!r.ok || j.error) throw new Error("HTTP " + r.status + " " + JSON.stringify(j.error || j).slice(0, 300));
    const t = (j.choices?.[0]?.message?.content || "").replace(/<think>[\s\S]*?<\/think>/g, "").replace(/^```(json)?|```$/gm, "").trim();
    const caso = JSON.parse(t.slice(t.indexOf("{"), t.lastIndexOf("}") + 1));
    return { caso, tokens: j.usage?.total_tokens || 0 };
  } catch (err) {
    if (!mostrado++) console.log("primer error:", String(err.message || err).slice(0, 400));
    if (intento < 4) { await new Promise((ok) => setTimeout(ok, 2000 * 2 ** intento)); return pedir(e, intento + 1); }
    return null;
  }
}

const pendientes = encargos.filter((e) => !hechos.has(e.id));
let ok = 0, fallos = 0, tokens = 0, i = 0;
async function trabajador() {
  while (i < pendientes.length) {
    const e = pendientes[i++];
    const r = await pedir(e);
    if (!r) { fallos++; continue; }
    tokens += r.tokens; ok++;
    fs.appendFileSync(sal, JSON.stringify({ id: e.id, foco: e.foco, idioma: e.idioma, secciones: e.secciones, caso: { plantilla: e.plantilla, ...r.caso } }) + "\n");
    if (ok % 100 === 0) console.log(`parte ${P}: ${ok}/${pendientes.length} · fallos ${fallos} · tokens ${tokens}`);
  }
}
await Promise.all(Array.from({ length: CONC }, trabajador));
console.log(`parte ${P} terminada: ${ok} casos · fallos ${fallos} · tokens ${tokens}`);
